import { createServer, type Server } from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { AnchorClient } from "../src/anchorClient.js";

let server: Server | undefined;

afterEach(async () => {
  if (server) {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server!.close(() => resolve()));
    server = undefined;
  }
});

function startServer(handler: (req: any, res: any) => void): Promise<string> {
  return new Promise((resolve) => {
    server = createServer(handler);
    server.listen(0, "127.0.0.1", () => {
      const address = server!.address();
      resolve(`http://127.0.0.1:${typeof address === "object" && address ? address.port : 0}`);
    });
  });
}

function json(res: any, body: string) {
  res.writeHead(200, { "content-type": "application/json" });
  res.end(body);
}

describe("AnchorClient", () => {
  it("encodes a note id so it cannot escape its path segment", async () => {
    let seenUrl = "";
    const baseUrl = await startServer((req, res) => {
      seenUrl = req.url ?? "";
      json(res, "[]");
    });

    await new AnchorClient(baseUrl, "token").getNote("../etc/passwd");

    expect(seenUrl).toBe("/api/notes/..%2Fetc%2Fpasswd");
  });

  it("rejects a page range Anchor cannot serve", async () => {
    const client = new AnchorClient("http://127.0.0.1:1", "token");
    await expect(client.listNotes({ limit: 200, offset: 1 }))
      .rejects.toThrow("offset + limit must be <= 200");
  });

  it("rejects an upstream response larger than the configured cap", async () => {
    const baseUrl = await startServer((_req, res) => {
      json(res, JSON.stringify({ notes: "x".repeat(200) }));
    });

    await expect(new AnchorClient(baseUrl, "token", { maxResponseBytes: 64 }).listNotes())
      .rejects.toThrow(/response too large/i);
  });

  it("aborts an upstream request that hangs past the timeout", async () => {
    const baseUrl = await startServer(() => {
      // Intentionally never respond.
    });

    await expect(new AnchorClient(baseUrl, "token", { timeoutMs: 100 }).listNotes())
      .rejects.toThrow();
  });
});
