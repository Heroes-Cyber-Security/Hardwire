# Hardwire

Hardware reverse engineering infrastructure for CTF challenges.

## Run Hardwire

```sh
docker compose up --build
```

Open [Hardwire](http://localhost:8090) in your browser. Set `HARDWIRE_PORT` to change
the published port or `SYNELIA_URL` to use a different Synelia instance.

For local development, run `go run ./cmd/hardwire` from `backend/`. From
`frontend/`, run `npm ci` and `npm run dev`. Vite proxies API requests to the Go
server.
