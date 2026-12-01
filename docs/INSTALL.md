# Installing anchor-mcp

`anchor-mcp` is a small, read-only MCP sidecar for a self-hosted [Anchor Notes](https://github.com/ZhFahim/anchor) instance. It exposes five tools (list/search/get notes, list tags, list attachment metadata) over Streamable HTTP at `POST /mcp`. It does not expose Anchor's database or accept write/delete operations.

This document covers installing the fork from `jeshuwah/anchor-mcp`. There is no published container image; build it from the repository.

## Prerequisites

- Docker with Compose v2 (`docker compose version`).
- A running Anchor instance that this container can reach over the Docker network (or another reachable URL).
- Node.js 22+ only if you want to run it locally without Docker.
- A client that can make outbound MCP calls (for example a tunnel client in the same Compose stack). The sidecar is not intended to be published on the internet.

## 1. Get the code

```bash
git clone https://github.com/jeshuwah/anchor-mcp.git
cd anchor-mcp
```

## 2. Get an Anchor API token

Log into the Anchor web app, open **Settings → API token**, and generate/copy the token. The sidecar sends this token as `Authorization: Bearer <ANCHOR_TOKEN>` to Anchor, so it acts with the permissions of that Anchor user. Treat it as a password; rotating it in Anchor invalidates the sidecar until you update the environment.

## 3. Configure secrets

Create a `.env` file in the directory that holds your Compose file (it is gitignored by this repo). You need two values:

```dotenv
# From Anchor's Settings → API token page.
ANCHOR_TOKEN=replace-with-anchor-api-token

# A separate secret for callers of this MCP server. Generate with: openssl rand -hex 32
ANCHOR_MCP_TOKEN=replace-with-long-random-value
```

`ANCHOR_MCP_TOKEN` is **required**: the process exits at startup if it is missing or empty. Callers of `/mcp` must send `Authorization: Bearer <ANCHOR_MCP_TOKEN>`. Do not reuse the Anchor token here.

Optional settings and defaults:

| Variable | Default | Description |
| --- | --- | --- |
| `ANCHOR_BASE_URL` | `http://anchor:3000` | Origin of the Anchor server, reachable from this container. |
| `HOST` | `0.0.0.0` | Bind address. Keep the default inside Docker. |
| `PORT` | `8000` | Listen port. Keep the default unless you also change the Dockerfile healthcheck. |

## 4. Add the service to your Compose stack

Add `anchor-mcp` to the same Compose file and Docker network as Anchor. Adjust the `build` path to point at the cloned repository:

```yaml
services:
  anchor:
    # Your existing Anchor service.
    image: ghcr.io/zhfahim/anchor:latest
    # ...existing configuration...

  anchor-mcp:
    build: ./anchor-mcp
    environment:
      ANCHOR_BASE_URL: http://anchor:3000
      ANCHOR_TOKEN: ${ANCHOR_TOKEN}
      ANCHOR_MCP_TOKEN: ${ANCHOR_MCP_TOKEN}
    expose:
      - "8000"
    depends_on:
      - anchor

  chatgpt-tunnel-client:
    # Your outbound tunnel client, if you use one.
    environment:
      MCP_TARGET_URL: http://anchor-mcp:8000/mcp
      MCP_TARGET_TOKEN: ${ANCHOR_MCP_TOKEN}
    depends_on:
      - anchor-mcp
```

Use `expose:`, not `ports:`. Only the tunnel client (or another container on the Docker network) should reach the MCP endpoint. `/healthz` is intentionally unauthenticated; it returns only `{"ok":true,"service":"anchor-mcp"}`.

## 5. Start and verify

```bash
docker compose up -d --build anchor-mcp
docker compose logs --tail=50 anchor-mcp
```

Expected startup line: `anchor-mcp listening on 0.0.0.0:8000`.

Check the health endpoint from inside the container:

```bash
docker compose exec anchor-mcp node -e \
  "fetch('http://127.0.0.1:8000/healthz').then(async r => console.log(r.status, await r.text()))"
```

Expected: `200 {"ok":true,"service":"anchor-mcp"}`.

Check that the MCP endpoint rejects unauthenticated calls:

```bash
docker compose exec anchor-mcp node -e \
  "fetch('http://127.0.0.1:8000/mcp',{method:'POST',headers:{'content-type':'application/json','accept':'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'check',version:'1'}}})}).then(r=>console.log(r.status))"
```

Expected: `401`. With `authorization: Bearer <ANCHOR_MCP_TOKEN>` added to that request, expect `200` and an MCP initialize result.

The container healthcheck first runs up to 30 seconds after start, so `docker inspect --format '{{.State.Health.Status}}' <container>` may report `starting` briefly before becoming `healthy`.

## 6. Connect a client

Point your MCP client at `http://anchor-mcp:8000/mcp` from inside the Docker network and send `Authorization: Bearer <ANCHOR_MCP_TOKEN>`. If the client runs outside Docker, connect it through your tunnel client rather than publishing port 8000.

Available tools: `anchor_list_notes`, `anchor_search_notes`, `anchor_get_note`, `anchor_list_tags`, `anchor_list_attachments`. Note summaries are returned by default; request `include_content: true` only when you need the note body.

## 7. Running locally without Docker

This project reads environment variables directly; it does not auto-load `.env`. Export them first:

```bash
npm install
set -a; . ./.env; set +a
npm run dev
```

The endpoint will be `http://localhost:8000/mcp`. Useful checks:

```bash
npm test
npm run typecheck
npm run build
```

## 8. Updating

```bash
git pull
docker compose up -d --build anchor-mcp
```

Rotate `ANCHOR_MCP_TOKEN` by generating a new value, updating `.env`, and recreating the service. Rotate `ANCHOR_TOKEN` in Anchor's settings and update `.env` the same way.

## 9. Troubleshooting

- **Startup fails with `Missing required environment variable ANCHOR_MCP_TOKEN`** — set the variable in the Compose environment or `.env`; blank values are rejected too.
- **`401 Invalid MCP token`** — the caller's bearer token does not match `ANCHOR_MCP_TOKEN`.
- **`502 Anchor upstream request failed`** — the sidecar could not reach or authenticate to Anchor. Check `ANCHOR_BASE_URL` from inside the container and that `ANCHOR_TOKEN` is still valid. Upstream error bodies are deliberately not returned to callers; check `docker compose logs anchor-mcp`.
- **Container reports unhealthy** — confirm `/healthz` responds inside the container. The healthcheck probes port 8000; if you changed `PORT`, update the `HEALTHCHECK` line in the Dockerfile.
- **Note content looks like plain text rather than rich text** — Anchor stores content as Quill Delta JSON; this server returns the raw string when content is requested.
