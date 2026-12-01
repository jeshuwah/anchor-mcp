import { describe, expect, it } from "vitest";
import { shapeNote } from "../src/shape.js";

const rawNote = {
  id: "n1", title: "Private", content: "{\"ops\":[]}", version: 3,
  isPinned: false, isArchived: false, background: "color_red", state: "active",
  createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-02T00:00:00.000Z",
  userId: "u1", tagIds: ["t1"], permission: "owner", attachmentCount: 1,
  imagePreviewIds: ["a1"],
  sharedBy: { id: "u2", name: "Bob", email: "bob@example.com" },
  shareIds: ["s1"],
  reminder: { remindAt: "2026-02-01T09:00", recurrence: "none", version: 1 },
} as any;

describe("shapeNote", () => {
  it("returns only allow-listed fields when content is included", () => {
    const shaped = shapeNote(rawNote, true);
    expect(shaped).toMatchObject({
      id: "n1", content: "{\"ops\":[]}", background: "color_red",
    });
    for (const field of ["sharedBy", "shareIds", "reminder", "userId"]) {
      expect(shaped).not.toHaveProperty(field);
    }
  });

  it("omits content by default", () => {
    expect(shapeNote(rawNote, false)).not.toHaveProperty("content");
  });
});
