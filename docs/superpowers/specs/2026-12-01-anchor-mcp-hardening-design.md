# Anchor MCP Hardening — Short Design

## Intent

Reuse the existing `llego/anchor-mcp` sidecar instead of building a new one, but first patch the issues found in the security review of commit `d14ba97`. The sidecar stays a narrow, read-only bridge from an external assistant to a user's self-hosted Anchor Notes over Anchor's bearer-token REST API.

## Goals

- Fail closed: the MCP endpoint must not start unauthenticated because an env var is blank or missing.
- Never return unmodeled upstream fields (notably `sharedBy.email`, `shareIds`, `reminder`) to the assistant, even when note content is requested.
- Serve concurrent MCP requests without "Already connected to a transport" failures.
- Bound upstream reads in time and size so a hung or large Anchor response cannot exhaust the sidecar or flood the model context.
- Stop reflecting raw upstream error bodies to callers.
- Add the tests the original repo never had.

## Non-goals

- Write, import, delete, or sync tools (Phase 2/3 of the upstream README).
- Modifying Anchor upstream or talking to its database directly.
- Markdown-to-Quill-Delta conversion.
- SDK DNS-rebinding options (deprecated in SDK 1.30.0); external host allowlisting is deferred.

## Constraints

- Node >= 22, TypeScript 5.9, Express 5, `@modelcontextprotocol/sdk` 1.30.0, Zod 3.25.
- Anchor API calls keep fixed literal paths; no caller-controlled URL, path, method, or token forwarding.
- `GET /api/notes` only supports `limit`; the client-side `offset` simulation must keep `offset + limit <= 200`.
- Read-only tool surface stays read-only.
- Tokens stay in environment variables; never in source, logs, or tool responses.

## Approaches

1. **Patch the fork (chosen).** The original implementation already has the correct security shape (no SSRF surface, no token forwarding, compact default shaping). The defects are localized and small; patching is cheaper and lower-risk than a rewrite.
2. **Rebuild from scratch.** Rejected: would recreate the same narrow tool surface and lose a working, reviewed baseline.
3. **Patch Anchor upstream to serve MCP natively.** Rejected: couples MCP releases to Anchor upgrades and creates AGPL distribution obligations.

## Decisions

- `ANCHOR_MCP_TOKEN` becomes required at startup; an empty string is treated as missing.
- Note output is always an explicit allow-list; `anchor_get_note` defaults `include_content` to `false`.
- The HTTP app factory is exported from a new `src/app.ts`; each POST creates its own `McpServer` and transport.
- `AnchorClient` gains configurable timeout and max response bytes, enforced with `AbortSignal.timeout` and a streaming byte cap.
- Upstream errors become a generic 502 to the caller; details stay server-side.
- Tool inputs gain length bounds and `offset + limit > 200` becomes an explicit validation error.
- Docker gets a `HEALTHCHECK`; the README documents the hardened configuration.
