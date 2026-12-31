import type { JSONContent } from "@tiptap/core";
export const accounts = [
  "alice@example.com",
  "bob@example.com",
  "charlie@example.com",
] as const;
export type User = { id: string; email: string; displayName: string };
export type Role = "viewer" | "editor";
export type Share = { recipient: User; role: Role };
export type Metadata = {
  id: string;
  title: string;
  owner: Omit<User, "email">;
  effectiveRole: Role | "owner";
  createdAt: string;
  updatedAt: string;
  version: number;
};
export type DocumentPage = { documents: Metadata[]; nextCursor: string | null };
export type Revision = {
  version: number;
  title: string;
  savedAt: string;
  author: string | null;
  restoredFrom: number | null;
};
export type RevisionPreview = Revision & { content: JSONContent };
export type Detail = Metadata & { content: JSONContent };
export type Saved = Pick<Metadata, "id" | "version" | "updatedAt" | "title">;
