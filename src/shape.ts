import type { AnchorAttachment, AnchorNote, AnchorTag } from "./anchorClient.js";

export interface NoteSummary {
  id: string;
  title: string;
  version: number;
  state: string;
  isPinned: boolean;
  isArchived: boolean;
  updatedAt: string;
  createdAt: string;
  tagIds: string[];
  permission: string;
  attachmentCount: number;
  imagePreviewIds: string[];
}

export function summarizeNote(note: AnchorNote): NoteSummary {
  return {
    id: note.id,
    title: note.title || "Untitled",
    version: note.version,
    state: note.state,
    isPinned: note.isPinned,
    isArchived: note.isArchived,
    updatedAt: note.updatedAt,
    createdAt: note.createdAt,
    tagIds: note.tagIds ?? [],
    permission: note.permission,
    attachmentCount: note.attachmentCount ?? 0,
    imagePreviewIds: note.imagePreviewIds ?? [],
  };
}

export interface NoteWithContent extends NoteSummary {
  content: string | null;
  background: string | null;
}

export function shapeNote(note: AnchorNote, includeContent: boolean): NoteSummary | NoteWithContent {
  if (!includeContent) {
    return summarizeNote(note);
  }
  return { ...summarizeNote(note), content: note.content, background: note.background };
}

export function shapeTags(tags: AnchorTag[]): AnchorTag[] {
  return tags.map((tag) => ({
    id: tag.id,
    name: tag.name,
    color: tag.color ?? null,
    version: tag.version,
    createdAt: tag.createdAt,
    updatedAt: tag.updatedAt,
  }));
}

export function shapeAttachments(attachments: AnchorAttachment[]): AnchorAttachment[] {
  return attachments.map((attachment) => ({
    id: attachment.id,
    noteId: attachment.noteId,
    type: attachment.type,
    originalFilename: attachment.originalFilename,
    mimeType: attachment.mimeType,
    fileSize: attachment.fileSize,
    position: attachment.position,
    uploadedByUserId: attachment.uploadedByUserId,
    createdAt: attachment.createdAt,
  }));
}

export function jsonText(value: unknown): string {
  return JSON.stringify(value, null, 2);
}
