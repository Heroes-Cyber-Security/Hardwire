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

## Configure a challenge

The included [author guide](challenges/README.md) describes the HDL and grading
contract. Set `HARDWIRE_CHALLENGE_DIR` to mount a different challenge directory.
Set `HARDWIRE_FLAG` to supply an event flag independently of the source files and
`HARDWIRE_SECURE_COOKIE=true` when serving over HTTPS behind a reverse proxy.

Hardwire synthesizes the chip and checks the author bench when the backend starts.
It keeps the pinout in memory and builds each player's simulation in a private
temporary Synelia account. A backend restart ends current Hardwire sessions.
Synelia limits temporary account creation per source address, so all players
using one backend share its upstream launch quota.

| Method | Path | Response |
| --- | --- | --- |
| GET | `/api/challenge` | Public challenge metadata |
| POST | `/api/launch` | Session cookie, expiry, pinout, and KiCad footprint |
| GET | `/api/session` | Current session and solve status |
| POST | `/api/probe` | Waveform for the player testbench |
| POST | `/api/submit` | Generic unsolved verdict or the flag |

Use `application/json` for POST requests. Send an empty object to launch, and
`{"source":"…"}` for a probe or submission. Send the session cookie for either
operation. Player testbenches use the top `solve_tb` and record their local signals
with `$dumpfile("probe.vcd")` and `$dumpvars(1, solve_tb)`. Submissions define the
chip's public top module. Use standalone Verilog and named port connections.
Player source can reference public pins and local signals and has no file input
or preprocessor imports.
