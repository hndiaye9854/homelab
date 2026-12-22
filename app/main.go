// Friday Deploy : sert le jeu et son classement.
package main

import (
	"context"
	"embed"
	"encoding/json"
	"errors"
	"io/fs"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"sync/atomic"
	"syscall"
	"time"
	"unicode"

	"github.com/prometheus/client_golang/prometheus/promhttp"
)

//go:embed web
var webFS embed.FS

// version est remplacée à la compilation (voir le Dockerfile).
var version = "dev"

type server struct {
	store    Store
	instance string
	ready    atomic.Bool
	metrics  *metrics
}

func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func (s *server) routes() http.Handler {
	static, err := fs.Sub(webFS, "web")
	if err != nil {
		panic(err) // impossible : le dossier est inclus à la compilation
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) { w.Write([]byte("ok\n")) })
	mux.HandleFunc("GET /readyz", s.readyz)
	mux.HandleFunc("GET /api/info", s.info)
	mux.HandleFunc("GET /api/scores", s.listScores)
	mux.HandleFunc("POST /api/scores", s.addScore)
	mux.Handle("GET /", http.FileServerFS(static))
	return securityHeaders(s.metrics.wrap(mux))
}

// readyz ne dépend pas de Redis : sans classement, le jeu reste jouable.
// Il échoue à l'arrêt, pour que Kubernetes cesse d'envoyer du trafic.
func (s *server) readyz(w http.ResponseWriter, _ *http.Request) {
	if !s.ready.Load() {
		http.Error(w, "shutting down", http.StatusServiceUnavailable)
		return
	}
	w.Write([]byte("ok\n"))
}

func (s *server) info(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"version": version, "instance": s.instance})
}

func (s *server) listScores(w http.ResponseWriter, r *http.Request) {
	scores, err := s.store.Top(r.Context(), 10)
	if err != nil {
		slog.Error("lecture du classement", "err", err)
		http.Error(w, "leaderboard unavailable", http.StatusServiceUnavailable)
		return
	}
	writeJSON(w, http.StatusOK, scores)
}

func (s *server) addScore(w http.ResponseWriter, r *http.Request) {
	var in Score
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024)).Decode(&in); err != nil {
		http.Error(w, "invalid JSON", http.StatusBadRequest)
		return
	}
	if err := in.validate(); err != nil {
		http.Error(w, err.Error(), http.StatusUnprocessableEntity)
		return
	}
	in.ID = newID()
	if err := s.store.Add(r.Context(), in); err != nil {
		slog.Error("écriture du score", "err", err)
		http.Error(w, "leaderboard unavailable", http.StatusServiceUnavailable)
		return
	}
	s.metrics.scores.Inc()
	writeJSON(w, http.StatusCreated, in)
}

// validate écarte les valeurs impossibles. Le score vient du navigateur :
// ce contrôle freine la triche, il ne l'empêche pas.
func (s *Score) validate() error {
	s.Name = strings.TrimSpace(strings.Map(func(r rune) rune {
		if !unicode.IsPrint(r) {
			return -1
		}
		return r
	}, s.Name))
	switch n := len([]rune(s.Name)); {
	case n == 0 || n > 16:
		return errors.New("name must be 1 to 16 characters")
	case s.Seconds < 0 || s.Seconds > 3600 || s.Kills < 0 || s.Kills > s.Seconds*40:
		return errors.New("implausible game")
	case s.Score < 0 || s.Score > 20000+s.Kills*130:
		return errors.New("implausible score")
	case s.Won && s.Seconds < 300:
		return errors.New("implausible victory")
	}
	return nil
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(code)
	if err := json.NewEncoder(w).Encode(v); err != nil {
		slog.Warn("écriture de la réponse", "err", err)
	}
}

func securityHeaders(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("Content-Security-Policy", "default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Cache-Control", "no-cache")
		next.ServeHTTP(w, r)
	})
}

func newServer(h http.Handler, addr string) *http.Server {
	return &http.Server{Addr: addr, Handler: h, ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout: 10 * time.Second, WriteTimeout: 15 * time.Second, IdleTimeout: 60 * time.Second}
}

func main() {
	slog.SetDefault(slog.New(slog.NewJSONHandler(os.Stdout, nil)))
	if err := run(); err != nil {
		slog.Error("arrêt sur erreur", "err", err)
		os.Exit(1)
	}
}

func run() error {
	drain, err := time.ParseDuration(env("SHUTDOWN_DELAY", "5s"))
	if err != nil {
		return err
	}
	var store Store = &memoryStore{}
	kind := "memory"
	if addr := os.Getenv("REDIS_ADDR"); addr != "" {
		rs := newRedisStore(addr, os.Getenv("REDIS_PASSWORD"))
		defer rs.Close()
		store, kind = rs, "redis"
	}
	host, _ := os.Hostname()
	s := &server{store: store, instance: host, metrics: newMetrics()}
	s.ready.Store(true)

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	app := newServer(s.routes(), env("ADDR", ":8080"))
	// Les métriques ont leur propre port : l'Ingress ne les expose pas.
	admin := http.NewServeMux()
	admin.Handle("GET /metrics", promhttp.HandlerFor(s.metrics.registry, promhttp.HandlerOpts{}))
	metricsSrv := newServer(admin, env("METRICS_ADDR", ":9090"))

	errs := make(chan error, 2)
	for _, srv := range []*http.Server{app, metricsSrv} {
		go func() { errs <- srv.ListenAndServe() }()
	}
	slog.Info("démarré", "version", version, "addr", app.Addr, "metrics", metricsSrv.Addr, "store", kind)

	select {
	case err := <-errs:
		return err
	case <-ctx.Done():
	}
	stop() // un second signal arrête immédiatement
	s.ready.Store(false)
	slog.Info("arrêt demandé", "delay", drain.String())
	time.Sleep(drain) // laisse à Kubernetes le temps de retirer le pod du Service
	end, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return errors.Join(app.Shutdown(end), metricsSrv.Shutdown(end))
}
