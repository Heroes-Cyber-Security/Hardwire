package hardwire

import (
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"io"
	"log"
	"mime"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/Heroes-Cyber-Security/Hardwire/backend/internal/synelia"
)

const (
	cookieName      = "hardwire_session"
	maxSourceSize   = 64 << 10
	maxWorkDuration = 55 * time.Second
	unsolvedMessage = "Challenge is not solved yet."
)

type player struct {
	account *synelia.Account
	probe   string
	busy    atomic.Bool
	solved  atomic.Bool
}

type Server struct {
	challenge    *Challenge
	synelia      *synelia.Client
	secureCookie bool
	mu           sync.RWMutex
	players      map[string]*player
	work         chan struct{}
}

type sessionView struct {
	ExpiresAt time.Time `json:"expiresAt"`
	Footprint Footprint `json:"footprint"`
	Solved    bool      `json:"solved"`
	Flag      string    `json:"flag,omitempty"`
}

func NewServer(challenge *Challenge, client *synelia.Client, secureCookie bool) http.Handler {
	s := &Server{
		challenge: challenge, synelia: client, secureCookie: secureCookie,
		players: make(map[string]*player), work: make(chan struct{}, 8),
	}
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})
	mux.HandleFunc("GET /api/challenge", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, s.challenge.Metadata)
	})
	mux.HandleFunc("GET /api/session", s.session)
	mux.HandleFunc("POST /api/launch", s.launch)
	mux.HandleFunc("POST /api/probe", s.probe)
	mux.HandleFunc("POST /api/submit", s.submit)
	return mux
}

func (s *Server) current(r *http.Request) *player {
	cookie, err := r.Cookie(cookieName)
	if err != nil {
		return nil
	}
	s.mu.RLock()
	p := s.players[cookie.Value]
	s.mu.RUnlock()
	if p == nil || !p.account.ExpiresAt.After(time.Now()) {
		return nil
	}
	return p
}

func (s *Server) view(p *player) sessionView {
	view := sessionView{ExpiresAt: p.account.ExpiresAt, Footprint: s.challenge.Footprint, Solved: p.solved.Load()}
	if view.Solved {
		view.Flag = s.challenge.flag
	}
	return view
}

func (s *Server) session(w http.ResponseWriter, r *http.Request) {
	if p := s.current(r); p != nil {
		writeJSON(w, http.StatusOK, s.view(p))
		return
	}
	problem(w, http.StatusUnauthorized, "Launch a workspace to continue.")
}

func (s *Server) acquire() bool {
	select {
	case s.work <- struct{}{}:
		return true
	default:
		return false
	}
}

func (s *Server) launch(w http.ResponseWriter, r *http.Request) {
	if !wantsJSON(w, r) {
		return
	}
	if p := s.current(r); p != nil {
		writeJSON(w, http.StatusOK, s.view(p))
		return
	}
	if !s.acquire() {
		problem(w, http.StatusServiceUnavailable, "The lab is busy. Try again shortly.")
		return
	}
	defer func() { <-s.work }()

	ctx, cancel := context.WithTimeout(r.Context(), 35*time.Second)
	defer cancel()
	account, err := s.synelia.Temporary(ctx, s.challenge.lifetime)
	if err != nil {
		s.upstreamError(w, "launch", err)
		return
	}
	ctx, cancelSession := context.WithDeadline(ctx, account.ExpiresAt)
	defer cancelSession()
	slug, err := account.Project(ctx, "Hardwire Probe", s.challenge.Metadata.Top)
	if err == nil {
		err = account.Write(ctx, slug, s.challenge.design)
	}
	if err != nil {
		s.upstreamError(w, "launch", err)
		return
	}
	p := &player{account: account, probe: slug}
	token := rand.Text()
	s.mu.Lock()
	s.players[token] = p
	s.mu.Unlock()
	time.AfterFunc(time.Until(account.ExpiresAt), func() {
		s.mu.Lock()
		delete(s.players, token)
		s.mu.Unlock()
	})
	http.SetCookie(w, &http.Cookie{
		Name: cookieName, Value: token, Path: "/api", Expires: account.ExpiresAt,
		HttpOnly: true, Secure: s.secureCookie || r.TLS != nil, SameSite: http.SameSiteStrictMode,
	})
	writeJSON(w, http.StatusCreated, s.view(p))
}

func (s *Server) probe(w http.ResponseWriter, r *http.Request) {
	s.withSubmission(w, r, true, func(ctx context.Context, p *player, source string) {
		err := p.account.Write(ctx, p.probe, []synelia.Source{{Path: "solve_tb.v", Content: source}})
		if err != nil {
			s.upstreamError(w, "probe write", err)
			return
		}
		result, err := p.account.Simulate(ctx, p.probe, probeTop, false)
		if err != nil {
			s.upstreamError(w, "probe run", err)
			return
		}
		if !result.OK {
			problem(w, http.StatusUnprocessableEntity, "Simulation failed. Check solve_tb.v and make sure the bench finishes.")
			return
		}
		wave := publicWaveform(result.Waveform)
		if wave == nil || len(wave.Signals) == 0 {
			problem(w, http.StatusUnprocessableEntity, "No waveform was recorded. Add $dumpfile and $dumpvars for solve_tb.")
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"waveform": wave})
	})
}

func publicWaveform(wave *synelia.Waveform) *synelia.Waveform {
	if wave == nil {
		return nil
	}
	clean := *wave
	clean.Signals = nil
	clean.Traces = nil
	traceIndex := make(map[int]int)
	budget := 20000
	for _, signal := range wave.Signals {
		if signal.Scope != probeTop || signal.Trace < 0 || signal.Trace >= len(wave.Traces) {
			continue
		}
		if len(clean.Signals) == 64 {
			clean.Truncated = true
			break
		}
		index, exists := traceIndex[signal.Trace]
		if !exists {
			index = len(clean.Traces)
			traceIndex[signal.Trace] = index
			changes := wave.Traces[signal.Trace]
			if len(changes) > budget {
				clean.Truncated = true
				changes = changes[:budget]
			}
			if len(changes) == 0 {
				changes = []synelia.Change{}
			}
			budget -= len(changes)
			clean.Traces = append(clean.Traces, changes)
		}
		signal.Trace = index
		clean.Signals = append(clean.Signals, signal)
	}
	return &clean
}

func (s *Server) submit(w http.ResponseWriter, r *http.Request) {
	s.withSubmission(w, r, false, func(ctx context.Context, p *player, source string) {
		passed, err := s.grade(ctx, p, source)
		if err != nil {
			s.upstreamError(w, "judge", err)
			return
		}
		if !passed {
			unsolved(w)
			return
		}
		p.solved.Store(true)
		writeJSON(w, http.StatusOK, map[string]any{"solved": true, "flag": s.challenge.flag})
	})
}

func (s *Server) grade(ctx context.Context, p *player, source string) (bool, error) {
	top := s.challenge.Metadata.Top
	slug, err := p.account.Project(ctx, "judge-"+strings.ToLower(rand.Text()), top)
	if err != nil {
		return false, err
	}
	defer deleteProject(p.account, slug)

	strict := "`default_nettype none\n" + source + "\n`default_nettype wire\n"
	if err := p.account.Write(ctx, slug, []synelia.Source{{Path: "reversed.v", Content: strict}}); err != nil {
		return false, err
	}
	// Compile the candidate by itself so it cannot depend on names declared by the judge.
	standalone, err := p.account.Simulate(ctx, slug, top, true)
	if err != nil || !standalone.OK {
		return false, err
	}
	if err := p.account.Write(ctx, slug, []synelia.Source{s.challenge.bench}); err != nil {
		return false, err
	}
	verdict, err := p.account.Simulate(ctx, slug, judgeTop, false)
	if err != nil {
		return false, err
	}
	return accepted(verdict), nil
}

func (s *Server) withSubmission(w http.ResponseWriter, r *http.Request, probe bool, run func(context.Context, *player, string)) {
	p := s.current(r)
	if p == nil {
		problem(w, http.StatusUnauthorized, "Your workspace has expired. Launch a new session.")
		return
	}
	if !wantsJSON(w, r) {
		return
	}
	var body struct {
		Source string `json:"source"`
	}
	reader := http.MaxBytesReader(w, r.Body, 6*maxSourceSize+1024)
	decoder := json.NewDecoder(reader)
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&body); err != nil || decoder.Decode(new(any)) != io.EOF {
		problem(w, http.StatusBadRequest, "Send one JSON object with a source string.")
		return
	}
	if len(body.Source) > maxSourceSize || strings.TrimSpace(body.Source) == "" {
		problem(w, http.StatusBadRequest, "Provide a Verilog file up to 64 KiB.")
		return
	}
	if err := validateSource(body.Source, probe); err != nil {
		if probe {
			problem(w, http.StatusUnprocessableEntity, err.Error())
		} else {
			unsolved(w)
		}
		return
	}
	if !p.busy.CompareAndSwap(false, true) {
		problem(w, http.StatusConflict, "A simulation is already running in this workspace.")
		return
	}
	defer p.busy.Store(false)
	if !s.acquire() {
		problem(w, http.StatusServiceUnavailable, "The lab is busy. Try again shortly.")
		return
	}
	defer func() { <-s.work }()

	deadline := time.Now().Add(maxWorkDuration)
	if p.account.ExpiresAt.Before(deadline) {
		deadline = p.account.ExpiresAt
	}
	ctx, cancel := context.WithDeadline(r.Context(), deadline)
	defer cancel()
	run(ctx, p, body.Source)
}

func (s *Server) upstreamError(w http.ResponseWriter, operation string, err error) {
	var status *synelia.HTTPError
	if errors.As(err, &status) && status.Status == http.StatusTooManyRequests {
		w.Header().Set("Retry-After", "60")
		problem(w, http.StatusTooManyRequests, "Synelia is limiting new requests. Try again in a minute.")
		return
	}
	log.Printf("Synelia %s: %v", operation, err)
	problem(w, http.StatusBadGateway, "Synelia could not complete the request. Try again shortly.")
}

func wantsJSON(w http.ResponseWriter, r *http.Request) bool {
	if origin := r.Header.Get("Sec-Fetch-Site"); origin == "cross-site" {
		problem(w, http.StatusForbidden, "Use the Hardwire workspace to send this request.")
		return false
	}
	media, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if media == "application/json" {
		return true
	}
	problem(w, http.StatusUnsupportedMediaType, "Send the request as application/json.")
	return false
}

func unsolved(w http.ResponseWriter) {
	writeJSON(w, http.StatusOK, map[string]any{"solved": false, "message": unsolvedMessage})
}

func problem(w http.ResponseWriter, status int, message string) {
	writeJSON(w, status, map[string]string{"message": message})
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}
