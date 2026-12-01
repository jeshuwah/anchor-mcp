import express, { type Request, type Response, type NextFunction } from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { isValidBearer } from "./auth.js";
import { AnchorClient } from "./anchorClient.js";
import type { Config } from "./config.js";
import { shapeAnchorError } from "./errors.js";
import { jsonText, shapeAttachments, shapeNote, shapeTags, summarizeNote } from "./shape.js";
import { withSafeErrors } from "./toolErrors.js";

export function createMcpServer(anchor: AnchorClient): McpServer {
  const server = new McpServer({ name: "anchor-mcp", version: "0.1.0" });

  server.registerTool(
    "anchor_list_notes",
    {
      title: "List Anchor notes",
      description: "List active non-archived Anchor notes. Content is omitted by default to keep responses compact.",
      inputSchema: {
        limit: z.number().int().min(1).max(200).default(50),
        offset: z.number().int().min(0).max(199).default(0),
        include_content: z.boolean().default(false),
        tag_id: z.string().min(1).max(256).optional(),
      },
    },
    withSafeErrors("anchor_list_notes", async ({ limit, offset, include_content: includeContent, tag_id: tagId }) => {
      const notes = await anchor.listNotes({ limit, offset, tagId });
      return textResult({ notes: notes.map((note) => shapeNote(note, includeContent)) });
    }),
  );

  server.registerTool(
    "anchor_search_notes",
    {
      title: "Search Anchor notes",
      description: "Search Anchor notes by title or content using Anchor's built-in search query.",
      inputSchema: {
        query: z.string().min(1).max(256),
        limit: z.number().int().min(1).max(200).default(25),
        include_content: z.boolean().default(false),
        tag_id: z.string().min(1).max(256).optional(),
      },
    },
    withSafeErrors("anchor_search_notes", async ({ query, limit, include_content: includeContent, tag_id: tagId }) => {
      const notes = await anchor.listNotes({ search: query, limit, tagId });
      return textResult({ query, notes: notes.map((note) => shapeNote(note, includeContent)) });
    }),
  );

  server.registerTool(
    "anchor_get_note",
    {
      title: "Get Anchor note",
      description: "Get a summary of one Anchor note by ID. Content is opt-in.",
      inputSchema: {
        note_id: z.string().min(1).max(256),
        include_content: z.boolean().default(false),
      },
    },
    withSafeErrors("anchor_get_note", async ({ note_id: noteId, include_content: includeContent }) => {
      const note = await anchor.getNote(noteId);
      return textResult({ note: shapeNote(note, includeContent) });
    }),
  );

  server.registerTool(
    "anchor_list_tags",
    {
      title: "List Anchor tags",
      description: "List tags for the Anchor user represented by ANCHOR_TOKEN.",
      inputSchema: {},
    },
    withSafeErrors("anchor_list_tags", async () => {
      const tags = await anchor.listTags();
      return textResult({ tags: shapeTags(tags) });
    }),
  );

  server.registerTool(
    "anchor_list_attachments",
    {
      title: "List Anchor note attachments",
      description: "List attachment metadata for a note. Does not download file contents.",
      inputSchema: {
        note_id: z.string().min(1).max(256),
      },
    },
    withSafeErrors("anchor_list_attachments", async ({ note_id: noteId }) => {
      const note = summarizeNote(await anchor.getNote(noteId));
      const attachments = await anchor.listAttachments(noteId);
      return textResult({ note, attachments: shapeAttachments(attachments) });
    }),
  );

  return server;
}

export function createApp(config: Config, anchor: AnchorClient) {
  const app = express();
  app.use(express.json({ limit: "2mb" }));

  app.get("/healthz", (_req, res) => {
    res.json({ ok: true, service: "anchor-mcp" });
  });

  app.use("/mcp", authenticateMcp);

  app.post("/mcp", async (req, res) => {
    const server = createMcpServer(anchor);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    res.on("close", () => {
      void transport.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });

  app.get("/mcp", (_req, res) => {
    res.status(405).json({ error: "Use POST /mcp for Streamable HTTP MCP requests" });
  });

  app.delete("/mcp", (_req, res) => {
    res.status(405).json({ error: "Session deletion is not supported in stateless mode" });
  });

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const shaped = shapeAnchorError(error);
    console.error("anchor-mcp request failed", {
      status: shaped.status,
      name: error instanceof Error ? error.name : "unknown",
    });
    res.status(shaped.status).json({ error: shaped.message });
  });

  return app;

  function authenticateMcp(req: Request, res: Response, next: NextFunction): void {
    const header = req.header("authorization") ?? "";
    if (!isValidBearer(header, config.mcpToken)) {
      console.warn("anchor-mcp rejected request", {
        method: req.method,
        path: req.originalUrl.split("?")[0],
        status: 401,
      });
      res.status(401).json({ error: "Invalid MCP token" });
      return;
    }
    next();
  }
}

function textResult(value: unknown) {
  return {
    content: [{ type: "text" as const, text: jsonText(value) }],
  };
}
