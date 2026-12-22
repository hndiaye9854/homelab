package main

import (
	"cmp"
	"context"
	"crypto/rand"
	"encoding/json"
	"slices"
	"sync"
	"time"

	"github.com/redis/go-redis/v9"
)

const keepScores = 100

type Score struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Score   int    `json:"score"`
	Seconds int    `json:"seconds"`
	Kills   int    `json:"kills"`
	Won     bool   `json:"won"`
}

func newID() string { return rand.Text() }

// Store garde les meilleurs scores.
type Store interface {
	Add(ctx context.Context, s Score) error
	Top(ctx context.Context, n int) ([]Score, error)
}

// memoryStore est propre à chaque processus : avec plusieurs replicas,
// chacun a son classement. Il faut alors Redis.
type memoryStore struct {
	mu     sync.Mutex
	scores []Score
}

func (m *memoryStore) Add(_ context.Context, s Score) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.scores = append(m.scores, s)
	slices.SortStableFunc(m.scores, func(a, b Score) int { return cmp.Compare(b.Score, a.Score) })
	m.scores = m.scores[:min(len(m.scores), keepScores)]
	return nil
}

func (m *memoryStore) Top(_ context.Context, n int) ([]Score, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return append([]Score{}, m.scores[:min(len(m.scores), n)]...), nil
}

// redisStore partage le classement entre tous les replicas (ensemble trié).
type redisStore struct{ c *redis.Client }

const redisKey = "friday-deploy:scores"

func newRedisStore(addr, password string) *redisStore {
	return &redisStore{redis.NewClient(&redis.Options{Addr: addr, Password: password,
		DialTimeout: 2 * time.Second, ReadTimeout: 2 * time.Second, WriteTimeout: 2 * time.Second})}
}

func (r *redisStore) Close() error { return r.c.Close() }

func (r *redisStore) Add(ctx context.Context, s Score) error {
	raw, err := json.Marshal(s)
	if err != nil {
		return err
	}
	pipe := r.c.TxPipeline()
	pipe.ZAdd(ctx, redisKey, redis.Z{Score: float64(s.Score), Member: raw})
	pipe.ZRemRangeByRank(ctx, redisKey, 0, -keepScores-1)
	_, err = pipe.Exec(ctx)
	return err
}

func (r *redisStore) Top(ctx context.Context, n int) ([]Score, error) {
	rows, err := r.c.ZRevRange(ctx, redisKey, 0, int64(n-1)).Result()
	if err != nil {
		return nil, err
	}
	out := make([]Score, 0, len(rows))
	for _, row := range rows {
		var s Score
		if err := json.Unmarshal([]byte(row), &s); err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, nil
}
