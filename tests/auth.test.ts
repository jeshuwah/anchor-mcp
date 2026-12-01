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

  it("rejects a token with extra suffix characters", () => {
    expect(isValidBearer("Bearer mcp-secret-extra", "mcp-secret")).toBe(false);
  });
});
