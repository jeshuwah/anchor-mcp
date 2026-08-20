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

export class AnchorClient {
  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
  ) {}

  async listNotes(params: ListNotesParams = {}): Promise<AnchorNote[]> {
    const limit = clamp(params.limit ?? 50, 1, 200);
    const offset = clamp(params.offset ?? 0, 0, 199);
    const fetchLimit = limit + offset;
    if (fetchLimit > 200) {
      throw new Error("Anchor only supports limit-based note listing; offset + limit must be <= 200");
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
    });

    const body = await response.text();
    if (!response.ok) {
      throw new AnchorApiError(`Anchor API ${response.status} for ${path}`, response.status, body);
    }
    if (!body) {
      return null as T;
    }
    return JSON.parse(body) as T;
  }
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(Math.max(Math.trunc(value), min), max);
}
