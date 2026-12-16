package main

import (
	"context"
	"errors"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"github.com/Heroes-Cyber-Security/Hardwire/backend/internal/hardwire"
	"github.com/Heroes-Cyber-Security/Hardwire/backend/internal/synelia"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	challenge, err := hardwire.LoadChallenge(env("HARDWIRE_CHALLENGE_DIR", "../challenges/example"), os.Getenv("HARDWIRE_FLAG"))
	if err != nil {
		log.Fatalf("Load challenge: %v", err)
	}
	client, err := synelia.New(env("SYNELIA_URL", "https://synelia.hanz.dev"))
	if err != nil {
		log.Fatal(err)
	}
	log.Printf("Compiling challenge %s", challenge.Metadata.ID)
	build, cancel := context.WithTimeout(ctx, 4*time.Minute)
	err = challenge.Compile(build, client)
	cancel()
	if err != nil {
		log.Fatalf("Compile challenge: %v", err)
	}

	address := env("HARDWIRE_ADDR", ":8080")
	secureCookie, _ := strconv.ParseBool(os.Getenv("HARDWIRE_SECURE_COOKIE"))
	server := &http.Server{
		Addr:              address,
		Handler:           hardwire.NewServer(challenge, client, secureCookie),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      75 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = server.Shutdown(shutdown)
	}()

	log.Printf("Hardwire listening on %s", address)
	if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		log.Fatal(err)
	}
}

func env(name, fallback string) string {
	if value := os.Getenv(name); value != "" {
		return value
	}
	return fallback
}
