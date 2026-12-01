# Anchor MCP Hardening Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Patch the forked read-only Anchor MCP sidecar so it fails closed on auth, never leaks unmodeled note fields or upstream error bodies, survives concurrent requests, and bounds upstream reads.

**Architecture:** Keep the narrow Express + MCP SDK sidecar and its fixed Anchor URL surface. Split the HTTP app factory into `src/app.ts` so tests can exercise it without listening, construct a fresh `McpServer` per POST, and keep all Anchor calls in `AnchorClient` with a timeout and streaming byte cap. Introduce Vitest and Supertest for the first time.

**Tech Stack:** TypeScript 5.9, Node 22, Express 5, `@modelcontextprotocol/sdk` 1.30.0, Zod 3.25, Vitest, Supertest.

**Spec:** `docs/superpowers/specs/2026-12-01-anchor-mcp-hardening-design.md`

## Global Constraints

- Node >= 22; keep `package.json` dependency majors unchanged except adding dev test tooling.
- Anchor calls use fixed literal paths only; no caller-controlled URL, method, or token forwarding.
- `GET /api/notes` supports only `limit`; keep `offset + limit <= 200`.
- `ANCHOR_TOKEN` remains required; `ANCHOR_MCP_TOKEN` becomes required.
- Tool surface stays read-only; no destructives, no sync, no arbitrary HTTP proxy.
- Tokens never appear in logs, tool responses, or error bodies.
- Use conventional commits after each task.

## Review Focus

- **Blank `ANCHOR_MCP_TOKEN`:** must prevent startup — pinned by Task 1 `tests/config.test.ts`.
- **Shared note with a third party:** `sharedBy.email` must never reach the assistant, even with `include_content=true` — pinned by Task 2 `tests/shape.test.ts` and Task 3 `tests/app.test.ts`.
- **Two simultaneous `tools/call` requests:** both must succeed — pinned by Task 3 concurrent initialize test.
- **Hung or multi-hundred-MB upstream response:** must abort and cap — pinned by Task 4 `tests/anchorClient.test.ts`.
- **Anchor 5xx with a descriptive body:** must not be reflected — pinned by Task 4 `tests/errors.test.ts`.
- **Very long tool arguments and `limit=200, offset=1`:** must produce clear validation errors, not generic 500s — pinned by Task 4 (limit math) and Task 5 (input bounds).

---

### Task 1: Test harness and fail-closed MCP auth

**Files:**
- Modify: `package.json` (add Vitest, Supertest, `@types/supertest`; add `test` script)
- Modify: `src/config.ts:1-36`
- Create: `tests/config.test.ts`

**Interfaces:**
- Consumes: existing `loadConfig(): Config`, `requiredEnv(name: string): string`.
- Produces: `Config.mcpToken: string` (required); `loadConfig()` throws for missing or empty `ANCHOR_MCP_TOKEN`.

- [ ] **Step 1: Install test tooling**

Run: `npm install -D vitest@^3 supertest@^7 @types/supertest@^6`
Then add `"test": "vitest run"` to `package.json` scripts.

- [ ] **Step 2: Write the failing test**

```ts
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

const originalEnv = { ...process.env };

beforeEach(() => {
  process.env.ANCHOR_TOKEN = "anchor-secret";
  delete process.env.ANCHOR_MCP_TOKEN;
});

afterEach(() => {
  process.env = { ...originalEnv };
});

describe("loadConfig", () => {
  it("throws when ANCHOR_MCP_TOKEN is missing", () => {
    expect(() => loadConfig()).toThrow("Missing required environment variable ANCHOR_MCP_TOKEN");
  });

  it("throws when ANCHOR_MCP_TOKEN is empty", () => {
    process.env.ANCHOR_MCP_TOKEN = "";
    expect(() => loadConfig()).toThrow("Missing required environment variable ANCHOR_MCP_TOKEN");
  });

  it("returns the configured token", () => {
    process.env.ANCHOR_MCP_TOKEN = "mcp-secret";
    expect(loadConfig().mcpToken).toBe("mcp-secret");
  });
});
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `npm test -- tests/config.test.ts`
Expected: FAIL — `loadConfig()` returns `undefined` for `mcpToken` instead of throwing.

- [ ] **Step 4: Implement the config change**

In `src/config.ts`, change `Config.mcpToken` to `string` and set `mcpToken: requiredEnv("ANCHOR_MCP_TOKEN")`. Do not weaken `requiredEnv`.

- [ ] **Step 5: Run the test to verify it passes**

Run: `npm test -- tests/config.test.ts`
Expected: PASS (3 tests).

- [ ] **Step 6: Commit**

`git add package.json package-lock.json src/config.ts tests/config.test.ts && git commit -m "fix: require MCP bearer token at startup"`

---

### Task 2: Allow-listed note output

**Files:**
- Modify: `src/shape.ts:35-37`
- Modify: `src/server.ts:49-63` (tool registration moves to `src/app.ts` in Task 3)
- Create: `tests/shape.test.ts`

**Interfaces:**
- Consumes: `summarizeNote(note: AnchorNote): NoteSummary`.
- Produces: `shapeNote(note, includeContent)` returns only allow-listed fields in both modes; content mode adds `content` and `background`.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from "vitest";
import { shapeNote } from "../src/shape.js";

const rawNote = {
  id: "n1", title: "Private", content: "{\"ops\":[]}", version: 3,
  isPinned: false, isArchived: false, background: "color_red", state: "active",
  createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-02T00:00:00.000Z",
  userId: "u1", tagIds: ["t1"], permission: "owner", attachmentCount: 1,
  imagePreviewIds: ["a1"],
  sharedBy: { id: "u2", name: "Bob", email: "bob@example.com" },
  shareIds: ["s1"],
  reminder: { remindAt: "2026-02-01T09:00", recurrence: "none", version: 1 },
} as any;

describe("shapeNote", () => {
  it("returns only allow-listed fields when content is included", () => {
    const shaped = shapeNote(rawNote, true);
    expect(shaped).toMatchObject({
      id: "n1", content: "{\"ops\":[]}", background: "color_red",
    });
    for (const field of ["sharedBy", "shareIds", "reminder", "userId"]) {
      expect(shaped).not.toHaveProperty(field);
    }
  });

  it("omits content by default", () => {
    expect(shapeNote(rawNote, false)).not.toHaveProperty("content");
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- tests/shape.test.ts`
Expected: FAIL — raw object still contains `sharedBy` / `shareIds` / `reminder`.

- [ ] **Step 3: Implement the allow-list**

In `src/shape.ts`, make the `includeContent` branch return `{ ...summarizeNote(note), content: note.content, background: note.background }`. Change `anchor_get_note`'s `include_content` default to `false` and update its description to say content is opt-in.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- tests/shape.test.ts`
Expected: PASS (2 tests).

- [ ] **Step 5: Commit**

`git add src/shape.ts src/server.ts tests/shape.test.ts && git commit -m "fix: allow-list note fields and hide PII"`

---

### Task 3: Per-request MCP server via exported app factory

**Files:**
- Create: `src/app.ts` (exports `createApp(config, anchor)`; owns tool registration, auth middleware, error handler)
- Create: `tests/app.test.ts`
- Modify: `src/server.ts` (entrypoint only: load config, construct client, call `createApp(...).listen(...)`)

**Interfaces:**
- Consumes: `Config`, `AnchorClient`, `shapeNote`, `shapeTags`, `shapeAttachments`, `summarizeNote`, `shapeAnchorError` (from Task 4; until then keep the existing local `shapeError`).
- Produces: `createApp(config: Config, anchor: AnchorClient): Express`; each POST `/mcp` creates a fresh `McpServer` + `StreamableHTTPServerTransport`.

- [ ] **Step 1: Write the failing test**

```ts
import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { Config } from "../src/config.js";

const config: Config = {
  anchorBaseUrl: "http://anchor.test:3000",
  anchorToken: "anchor-secret",
  mcpToken: "mcp-secret",
  host: "127.0.0.1",
  port: 8000,
};

const initialize = {
  jsonrpc: "2.0", id: 1, method: "initialize",
  params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } },
};

function post(app: ReturnType<typeof createApp>) {
  return request(app).post("/mcp").set("Authorization", "Bearer mcp-secret")
    .set("Accept", "application/json, text/event-stream").send(initialize);
}

describe("createApp", () => {
  it("serves two concurrent MCP requests", async () => {
    const app = createApp(config, {} as any);
    const [first, second] = await Promise.all([post(app), post(app)]);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(JSON.stringify(first.body) + first.text).not.toContain("Already connected");
  });

  it("rejects a missing bearer token and leaves healthz public", async () => {
    const app = createApp(config, {} as any);
    expect((await request(app).post("/mcp").send(initialize)).status).toBe(401);
    expect((await request(app).get("/healthz")).status).toBe(200);
  });

  it("keeps third-party note fields out of the default get_note result", async () => {
    const app = createApp(config, {
      getNote: async () => ({ id: "n1", title: "Shared", content: "secret", version: 1,
        isPinned: false, isArchived: false, background: null, state: "active",
        createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
        userId: "u1", tagIds: [], permission: "viewer",
        sharedBy: { email: "bob@example.com" } }),
    } as any);
    const res = await request(app).post("/mcp").set("Authorization", "Bearer mcp-secret")
      .set("Accept", "application/json, text/event-stream")
      .send({ jsonrpc: "2.0", id: 2, method: "tools/call",
        params: { name: "anchor_get_note", arguments: { note_id: "n1" } } });
    expect(res.status).toBe(200);
    expect(res.text).not.toContain("bob@example.com");
    expect(res.text).not.toContain("secret");
  });
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- tests/app.test.ts`
Expected: FAIL — module `src/app.js` does not exist.

- [ ] **Step 3: Implement the factory**

Move all tool registrations, `express.json({ limit: "2mb" })`, `/healthz`, `/mcp` guard, POST/GET/DELETE handlers, and error handler into `createApp` in `src/app.ts`. Inside the POST handler, call a local `createMcpServer(anchor)` factory (registering the five tools) and connect a fresh transport to it. Reduce `src/server.ts` to config loading, client construction, `app.listen`, and the startup log. Keep the guard prefix mount and GET/DELETE 405 behavior.

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- tests/app.test.ts`
Expected: PASS (3 tests), no "Already connected" failure.

- [ ] **Step 5: Commit**

`git add src/app.ts src/server.ts tests/app.test.ts && git commit -m "fix: create MCP server per request for concurrency"`

---

### Task 4: Bounded upstream reads and generic errors

**Files:**
- Create: `src/errors.ts`, `tests/anchorClient.test.ts`, `tests/errors.test.ts`
- Modify: `src/anchorClient.ts:58-113`, `src/app.ts` (error handler)

**Interfaces:**
- Consumes: `AnchorApiError(message, status, body)`.
- Produces: `AnchorClient(baseUrl, token, options?: { timeoutMs?: number; maxResponseBytes?: number })`, defaults `10_000` ms and `10 * 1024 * 1024` bytes; `AnchorValidationError extends Error`; `shapeAnchorError(error): { status: number; message: string }` with no `details` field.

- [ ] **Step 1: Write the failing tests**

`tests/anchorClient.test.ts`: start a `node:http` server per case; assert:
1. a note id `../etc/passwd` reaches the server as `/api/notes/..%2Fetc%2Fpasswd`;
2. `listNotes({ limit: 200, offset: 1 })` rejects with `offset + limit must be <= 200`;
3. a response larger than `maxResponseBytes: 64` rejects with `response too large`;
4. a server that never responds rejects within `timeoutMs: 100`.

`tests/errors.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { AnchorApiError } from "../src/anchorClient.js";
import { shapeAnchorError } from "../src/errors.js";

describe("shapeAnchorError", () => {
  it("does not reflect upstream bodies or internal messages", () => {
    expect(shapeAnchorError(new AnchorApiError("boom", 500, "SECRET STACK TRACE")))
      .toEqual({ status: 502, message: "Anchor upstream request failed" });
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- tests/anchorClient.test.ts tests/errors.test.ts`
Expected: FAIL — no options accepted, no `response too large`, no `src/errors.ts`.

- [ ] **Step 3: Implement the client bounds**

In `src/anchorClient.ts`, add the options object with defaults; pass `signal: AbortSignal.timeout(timeoutMs)` to `fetch`; read the body through `response.body.getReader()` accumulating chunks and throw `Error("Anchor response too large")` when bytes exceed the cap. Throw `AnchorValidationError("offset + limit must be <= 200")` for the pagination case. Keep `Authorization` from the constructor token only.

- [ ] **Step 4: Implement generic error shaping**

Create `src/errors.ts` exporting `shapeAnchorError` returning `{ status: 502, message: "Anchor upstream request failed" }` for `AnchorApiError` and `{ status: 500, message: "Internal server error" }` otherwise. Use it in the `src/app.ts` error handler; log details server-side with a redaction prefix that excludes the upstream body.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npm test -- tests/anchorClient.test.ts tests/errors.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 6: Commit**

`git add src/anchorClient.ts src/errors.ts src/app.ts tests/anchorClient.test.ts tests/errors.test.ts && git commit -m "fix: bound upstream reads and hide error details"`

---

### Task 5: Input bounds, constant-time token comparison, request logging

**Files:**
- Create: `src/auth.ts`, `tests/auth.test.ts`
- Modify: `src/app.ts` (tool schemas, auth middleware, metadata logging)

**Interfaces:**
- Consumes: `Config.mcpToken: string`.
- Produces: `isValidBearer(header: string, expectedToken: string): boolean`; tool inputs `query`, `note_id`, `tag_id` bounded to 1..256 characters.

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, expect, it } from "vitest";
import { isValidBearer } from "../src/auth.js";

describe("isValidBearer", () => {
  it("accepts the exact bearer token", () => {
    expect(isValidBearer("Bearer mcp-secret", "mcp-secret")).toBe(true);
  });
  it("rejects a wrong or empty token", () => {
    expect(isValidBearer("Bearer wrong", "mcp-secret")).toBe(false);
    expect(isValidBearer("", "mcp-secret")).toBe(false);
  });
});
```

Add to `tests/app.test.ts`: a `tools/call` with `note_id` of 300 chars returns a tool error mentioning validation; a failed auth attempt logs metadata without the token (spy on `console.warn`).

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npm test -- tests/auth.test.ts tests/app.test.ts`
Expected: FAIL — `src/auth.js` missing; long input currently accepted.

- [ ] **Step 3: Implement**

Create `src/auth.ts` using `crypto.timingSafeEqual` over equal-length buffers, returning `false` on length mismatch. Use it in the `/mcp` middleware; on failure log `warn` with method/path/status only. Add `.max(256)` to `query`, `note_id`, and `tag_id` Zod schemas in `src/app.ts`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npm test -- tests/auth.test.ts tests/app.test.ts`
Expected: PASS (all existing plus new cases).

- [ ] **Step 5: Commit**

`git add src/auth.ts src/app.ts tests/auth.test.ts tests/app.test.ts && git commit -m "fix: bound tool inputs and harden bearer comparison"`

---

### Task 6: Documentation and Docker hardening

**Files:**
- Modify: `README.md`
- Modify: `Dockerfile`

**Interfaces:** None (documentation and container config).

- [ ] **Step 1: Update README**

Document: `ANCHOR_MCP_TOKEN` is required (startup fails without it); note content is opt-in and always allow-listed; upstream responses are time/size bounded; error bodies are not forwarded; how to run `npm test`, `npm run typecheck`, `npm run build`. Remove the "optional bearer guard" wording.

- [ ] **Step 2: Add HEALTHCHECK**

In the runtime stage of `Dockerfile`, add:
`HEALTHCHECK --interval=30s --timeout=3s CMD node -e "fetch('http://127.0.0.1:8000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"`

- [ ] **Step 3: Verify the full suite and build**

Run: `npm test && npm run typecheck && npm run build`
Expected: all tests pass, no type errors, `dist/` builds.

- [ ] **Step 4: Commit**

`git add README.md Dockerfile && git commit -m "docs: document hardened config and add healthcheck"`

## Final Verification

- `npm test` — all tests pass with no skipped cases.
- `npm run typecheck` and `npm run build` — clean.
- `git status --porcelain` — clean worktree.
- `git log --oneline d14ba97..HEAD` — six conventional commits.
