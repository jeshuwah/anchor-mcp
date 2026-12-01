export interface AnchorNote {
  id: string;
  title: string;
  content: string | null;
  version: number;
  isPinned: boolean;
  isArchived: boolean;
  background: string | null;
  state: string;
  createdAt: string;
  updatedAt: string;
  userId: string;
  tagIds: string[];
  permission: string;
  attachmentCount?: number;
  imagePreviewIds?: string[];
}

export interface AnchorTag {
  id: string;
  name: string;
  color?: string | null;
  version?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface AnchorAttachment {
  id: string;
  noteId: string;
  type: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  position: number;
  uploadedByUserId: string;
  createdAt: string;
}

export interface ListNotesParams {
  limit?: number;
  offset?: number;
  search?: string;
  tagId?: string;
}

export interface AnchorClientOptions {
  timeoutMs?: number;
  maxResponseBytes?: number;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_RESPONSE_BYTES = 10 * 1024 * 1024;

export class AnchorApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly body: string,
  ) {
    super(message);
    this.name = "AnchorApiError";
  }
}

export class AnchorValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AnchorValidationError";
  }
}

export class AnchorClient {
  private readonly timeoutMs: number;
  private readonly maxResponseBytes: number;

  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
    options: AnchorClientOptions = {},
  ) {
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxResponseBytes = options.maxResponseBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
  }

  async listNotes(params: ListNotesParams = {}): Promise<AnchorNote[]> {
    const limit = clamp(params.limit ?? 50, 1, 200);
    const offset = clamp(params.offset ?? 0, 0, 199);
    const fetchLimit = limit + offset;
    if (fetchLimit > 200) {
      throw new AnchorValidationError("offset + limit must be <= 200");
    }

    const query = new URLSearchParams({ limit: String(fetchLimit) });
    if (params.search) {
      query.set("search", params.search);
    }
    if (params.tagId) {
      query.set("tagId", params.tagId);
    }

    const notes = await this.getJson<AnchorNote[]>(`/api/notes?${query.toString()}`);
    return notes.slice(offset, offset + limit);
  }

  async getNote(noteId: string): Promise<AnchorNote> {
    return this.getJson<AnchorNote>(`/api/notes/${encodeURIComponent(noteId)}`);
  }

  async listTags(): Promise<AnchorTag[]> {
    return this.getJson<AnchorTag[]>("/api/tags");
  }

  async listAttachments(noteId: string): Promise<AnchorAttachment[]> {
    return this.getJson<AnchorAttachment[]>(`/api/notes/${encodeURIComponent(noteId)}/attachments`);
  }

  private async getJson<T>(path: string): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    const body = await this.readBoundedBody(response);
    if (!response.ok) {
      throw new AnchorApiError(`Anchor API ${response.status} for ${path}`, response.status, body);
    }
    if (!body) {
      return null as T;
    }
    return JSON.parse(body) as T;
  }

  private async readBoundedBody(response: Response): Promise<string> {
    if (!response.body) {
      return "";
    }

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      total += value.byteLength;
      if (total > this.maxResponseBytes) {
        await reader.cancel();
        throw new Error(`Anchor response too large (limit ${this.maxResponseBytes} bytes)`);
      }
      chunks.push(value);
    }

    return Buffer.concat(chunks).toString("utf8");
  }
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(Math.max(Math.trunc(value), min), max);
}
