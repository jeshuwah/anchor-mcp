import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp, createMcpServer } from "../src/app.js";
import { AnchorApiError, AnchorClient } from "../src/anchorClient.js";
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

function callTool(
  app: ReturnType<typeof createApp>,
  id: number,
  name = "anchor_get_note",
  args: Record<string, unknown> = { note_id: "n1" },
) {
  return request(app).post("/mcp").set("Authorization", "Bearer mcp-secret")
    .set("Accept", "application/json, text/event-stream")
    .send({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("createMcpServer", () => {
  it("creates independent servers so requests cannot share a transport", async () => {
    const first = createMcpServer({} as any);
    const second = createMcpServer({} as any);
    expect(first).not.toBe(second);

    const firstTransport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    const secondTransport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    await first.connect(firstTransport);
    await expect(first.connect(secondTransport)).rejects.toThrow(/Already connected/);
    await second.connect(secondTransport);
  });
});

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

    const withContent = await callTool(app, 4, "anchor_get_note", {
      note_id: "n1", include_content: true,
    });
    expect(withContent.status).toBe(200);
    expect(withContent.text).toContain("secret");
    expect(withContent.text).not.toContain("bob@example.com");
  });

  it("rejects an overlong note id before calling Anchor", async () => {
    const app = createApp(config, {} as any);
    const res = await request(app).post("/mcp").set("Authorization", "Bearer mcp-secret")
      .set("Accept", "application/json, text/event-stream")
      .send({ jsonrpc: "2.0", id: 3, method: "tools/call",
        params: { name: "anchor_get_note", arguments: { note_id: "x".repeat(300) } } });
    expect(res.status).toBe(200);
    expect(res.text).toMatch(/256/);
  });

  it("logs auth failures without the token", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const app = createApp(config, {} as any);
    await request(app).post("/mcp").set("Authorization", "Bearer mcp-secret-extra").send(initialize);

    expect(warn).toHaveBeenCalled();
    expect(JSON.stringify(warn.mock.calls)).toContain("/mcp");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("mcp-secret");
  });

  it("does not leak an upstream error body through a tool result", async () => {
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});
    const app = createApp(config, {
      getNote: async () => {
        throw new AnchorApiError("boom", 500, "SECRET STACK TRACE");
      },
    } as any);

    const res = await callTool(app, 5);

    expect(res.status).toBe(200);
    expect(res.text).toContain("Anchor upstream request failed");
    expect(res.text).not.toContain("SECRET STACK TRACE");
    expect(JSON.stringify(errorLog.mock.calls)).toContain("anchor_get_note");
    expect(JSON.stringify(errorLog.mock.calls)).toContain("500");
    expect(JSON.stringify(errorLog.mock.calls)).not.toContain("SECRET STACK TRACE");
  });

  it("surfaces page-range validation as a tool error", async () => {
    const app = createApp(config, new AnchorClient("http://127.0.0.1:1", "token"));

    const res = await callTool(app, 6, "anchor_list_notes", { limit: 200, offset: 1 });

    expect(res.status).toBe(200);
    expect(res.text).toContain("offset + limit must be <= 200");
  });

  it("serves two overlapping tools/call requests", async () => {
    let arrived = 0;
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const timeout = new Promise<void>((_resolve, reject) => {
      setTimeout(() => reject(new Error("gate timeout")), 2_000);
    });
    const app = createApp(config, {
      getNote: async () => {
        arrived += 1;
        if (arrived === 2) release();
        await Promise.race([gate, timeout]);
        return { id: "n1", title: "Shared", content: null, version: 1,
          isPinned: false, isArchived: false, background: null, state: "active",
          createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z",
          userId: "u1", tagIds: [], permission: "owner" };
      },
    } as any);

    const [first, second] = await Promise.all([callTool(app, 7), callTool(app, 8)]);

    expect(arrived).toBe(2);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(first.text + second.text).not.toContain("Already connected");
  });
});
