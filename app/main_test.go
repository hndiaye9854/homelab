package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func newTestServer() (*server, http.Handler) {
	s := &server{store: &memoryStore{}, instance: "test", metrics: newMetrics()}
	s.ready.Store(true)
	return s, s.routes()
}

func do(h http.Handler, method, path, body string) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	h.ServeHTTP(w, httptest.NewRequest(method, path, strings.NewReader(body)))
	return w
}

func TestStaticAndHealth(t *testing.T) {
	_, h := newTestServer()
	for _, path := range []string{"/", "/js/main.js", "/style.css", "/healthz", "/readyz", "/api/info"} {
		if w := do(h, "GET", path, ""); w.Code != 200 {
			t.Errorf("GET %s = %d", path, w.Code)
		}
	}
	if w := do(h, "GET", "/absent", ""); w.Code != 404 {
		t.Errorf("GET /absent = %d", w.Code)
	}
	if do(h, "GET", "/", "").Header().Get("Content-Security-Policy") == "" {
		t.Error("CSP absente")
	}
}

func TestReadyzFailsDuringShutdown(t *testing.T) {
	s, h := newTestServer()
	s.ready.Store(false)
	if w := do(h, "GET", "/readyz", ""); w.Code != 503 {
		t.Errorf("readyz = %d", w.Code)
	}
	if w := do(h, "GET", "/healthz", ""); w.Code != 200 {
		t.Errorf("healthz = %d", w.Code)
	}
}

func TestAddScoreValidation(t *testing.T) {
	_, h := newTestServer()
	cases := map[string]struct {
		body string
		code int
	}{
		"valide":            {`{"name":"Ada","score":900,"seconds":60,"kills":50}`, 201},
		"json invalide":     {`{`, 400},
		"trop gros":         {`{"name":"` + strings.Repeat("a", 2000) + `"}`, 400},
		"sans nom":          {`{"name":"  ","score":1}`, 422},
		"nom trop long":     {`{"name":"` + strings.Repeat("é", 17) + `"}`, 422},
		"score impossible":  {`{"name":"x","score":99999999,"seconds":10,"kills":1}`, 422},
		"victoire trop tôt": {`{"name":"x","score":10,"seconds":10,"kills":1,"won":true}`, 422},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			if w := do(h, "POST", "/api/scores", c.body); w.Code != c.code {
				t.Errorf("code = %d, attendu %d (%s)", w.Code, c.code, w.Body)
			}
		})
	}
}

func TestLeaderboardOrder(t *testing.T) {
	_, h := newTestServer()
	if got := strings.TrimSpace(do(h, "GET", "/api/scores", "").Body.String()); got != "[]" {
		t.Errorf("classement vide = %s", got)
	}
	for _, body := range []string{`{"name":"B","score":20}`, `{"name":"A","score":300}`, `{"name":"C","score":1}`} {
		do(h, "POST", "/api/scores", body)
	}
	var got []Score
	if err := json.Unmarshal(do(h, "GET", "/api/scores", "").Body.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	if len(got) != 3 || got[0].Name != "A" || got[2].Name != "C" {
		t.Errorf("ordre incorrect : %+v", got)
	}
}

// Lancé seulement si TEST_REDIS_ADDR est défini.
func TestRedisStore(t *testing.T) {
	addr := os.Getenv("TEST_REDIS_ADDR")
	if addr == "" {
		t.Skip("TEST_REDIS_ADDR non défini")
	}
	ctx := context.Background()
	r := newRedisStore(addr, "")
	defer r.Close()
	r.c.Del(ctx, redisKey)
	defer r.c.Del(ctx, redisKey)
	for i := range keepScores + 20 {
		if err := r.Add(ctx, Score{ID: newID(), Name: "x", Score: i}); err != nil {
			t.Fatal(err)
		}
	}
	top, err := r.Top(ctx, 10)
	if err != nil || len(top) != 10 || top[0].Score != keepScores+19 {
		t.Fatalf("top = %+v, err = %v", top, err)
	}
	if n := r.c.ZCard(ctx, redisKey).Val(); n != keepScores {
		t.Errorf("%d scores gardés, attendu %d", n, keepScores)
	}
}
