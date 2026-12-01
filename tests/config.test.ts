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
