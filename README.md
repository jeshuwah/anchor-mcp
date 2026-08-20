# Anchor MCP

Implementation plan for a small MCP sidecar that exposes safe Anchor Notes tools to ChatGPT through a tunnel client running in the same Docker Compose stack as Anchor.

## Goal

Run an MCP server next to Anchor so external assistants can list, search, read, create, update, import, and attach files to Anchor notes without exposing Anchor's database or private API directly.

## Deployment Model

The intended stack has three services:

```yaml
services:
  anchor:
    # Existing Anchor service.

  anchor-mcp:
    # New MCP sidecar.
    environment:
      ANCHOR_BASE_URL: http://anchor:3000
      ANCHOR_TOKEN: ${ANCHOR_TOKEN}
      ANCHOR_MCP_TOKEN: ${ANCHOR_MCP_TOKEN}
    expose:
      - "8000"
    depends_on:
      - anchor

  chatgpt-tunnel-client:
    # Outbound tunnel client.
    environment:
      MCP_TARGET_URL: http://anchor-mcp:8000/mcp
      MCP_TARGET_TOKEN: ${ANCHOR_MCP_TOKEN}
    depends_on:
      - anchor-mcp
```

The MCP server should only be reachable on the Docker network. The tunnel client is the only external bridge.

## Known Anchor API Surface

Known working endpoints from import work:

- `GET /api/notes?limit=100`
- `POST /api/import/notes`
- `POST /api/import/notes/:noteId/attachments`

Known attachment behavior:

- Upload requires multipart field `position` as a non-negative integer.
- Image uploads work.
- PDFs, JSON, ZIP, and generic `application/octet-stream` are rejected by the current Anchor allowlist.

Before implementing broader tools, inspect Anchor's frontend/network calls or source to confirm current endpoints for single-note read/update/delete and tags.

## MCP Tools

Initial read-only tools:

- `anchor_list_notes(limit, offset)`
- `anchor_search_notes(query, limit)`
- `anchor_get_note(note_id)`
- `anchor_list_tags()`

Initial write tools:

- `anchor_create_note(title, markdown)`
- `anchor_update_note(note_id, markdown)`
- `anchor_import_notes(notes)`
- `anchor_upload_image_attachment(note_id, file_url_or_base64, position)`

Avoid or gate destructive tools:

- `anchor_delete_note(note_id, confirm)` should be omitted initially or require an explicit confirmation argument.
- Do not expose a raw arbitrary HTTP proxy tool.

## Security

- Store `ANCHOR_TOKEN` only in the Docker stack environment or `.env`; do not bake it into the image.
- Add a separate `ANCHOR_MCP_TOKEN` for calls from the tunnel client to `anchor-mcp`.
- Bind the MCP server to the container network only; do not add Traefik labels unless intentionally exposing it.
- Keep tools narrow and typed. Do not allow callers to choose arbitrary Anchor API paths.
- Log request metadata, not note content or tokens.

## Implementation Phases

1. Create a minimal MCP HTTP server.
2. Add configuration from environment: `ANCHOR_BASE_URL`, `ANCHOR_TOKEN`, `ANCHOR_MCP_TOKEN`, bind host/port.
3. Implement health check endpoint for Docker and tunnel diagnostics.
4. Implement `anchor_list_notes` using `GET /api/notes?limit=...`.
5. Confirm note response shape and identify single-note read endpoint.
6. Implement `anchor_get_note` and `anchor_search_notes`.
7. Implement create/update by reusing confirmed Anchor endpoints or import endpoint where appropriate.
8. Implement image attachment upload with multipart `file` and `position` fields.
9. Add Dockerfile and Compose example.
10. Add basic tests with mocked Anchor responses.
11. Add operational docs for rotating tokens and wiring the ChatGPT tunnel client.

## Open Questions

- Exact tunnel-client image, environment variables, and auth header format.
- Exact Anchor endpoints for single note read, note update, tag listing, and delete/trash.
- Whether Anchor can be configured to allow PDFs and other file types.
- Whether note content should be accepted as Markdown and converted to Quill Delta, or whether the MCP should expose Anchor's native content format directly.

## Recommended First Milestone

Build a read-only MCP server with `anchor_list_notes`, `anchor_search_notes`, and `anchor_get_note`. Deploy it privately in the Anchor stack behind the tunnel client. Add write tools only after the read path and authentication model are verified.
