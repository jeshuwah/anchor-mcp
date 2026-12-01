import { describe, expect, it } from "vitest";
import { AnchorApiError } from "../src/anchorClient.js";
import { shapeAnchorError } from "../src/errors.js";

describe("shapeAnchorError", () => {
  it("does not reflect upstream bodies or internal messages", () => {
    expect(shapeAnchorError(new AnchorApiError("boom", 500, "SECRET STACK TRACE")))
      .toEqual({ status: 502, message: "Anchor upstream request failed" });
  });

  it("does not reflect internal error messages", () => {
    expect(shapeAnchorError(new Error("connection to anchor.internal failed")))
      .toEqual({ status: 500, message: "Internal server error" });
  });
});
