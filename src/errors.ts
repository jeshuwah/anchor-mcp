import { AnchorApiError } from "./anchorClient.js";

export interface ShapedError {
  status: number;
  message: string;
}

export function shapeAnchorError(error: unknown): ShapedError {
  if (error instanceof AnchorApiError) {
    return { status: 502, message: "Anchor upstream request failed" };
  }
  return { status: 500, message: "Internal server error" };
}
