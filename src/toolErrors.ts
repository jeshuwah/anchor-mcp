import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { AnchorApiError, AnchorValidationError } from "./anchorClient.js";
import { shapeAnchorError } from "./errors.js";

export type ToolHandler<T> = (args: T) => Promise<CallToolResult>;

export function withSafeErrors<T>(toolName: string, handler: ToolHandler<T>): ToolHandler<T> {
  return async (args) => {
    try {
      return await handler(args);
    } catch (error) {
      if (error instanceof AnchorValidationError) {
        return errorResult(error.message);
      }

      const status = error instanceof AnchorApiError ? error.status : 500;
      console.error("anchor-mcp tool failed", {
        tool: toolName,
        status,
        name: error instanceof Error ? error.name : "unknown",
      });
      return errorResult(shapeAnchorError(error).message);
    }
  };
}

function errorResult(message: string): CallToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}
