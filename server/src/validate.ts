import { getSchema } from "@tiptap/core";
import { z } from "zod";
import { extensions } from "../../shared/editor.js";
export class Problem extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}
export const invalid = () =>
  new Problem(
    400,
    "INVALID",
    "Check the title, formatting and request fields.",
  );
export const missing = () =>
  new Problem(404, "NOT_FOUND", "Document not found or access unavailable.");
export const forbidden = () =>
  new Problem(403, "FORBIDDEN", "You do not have permission for this action.");
export const large = () =>
  new Problem(413, "TOO_LARGE", "File or document exceeds the size limit.");
export const clean = (s: string) => !/[\u0000\ud800-\udfff]/u.test(s);
export const title = z.string().trim().min(1).max(120).refine(clean);
const schema = getSchema(extensions);
const attrs: Record<string, z.ZodType> = {
  heading: z.strictObject({
    level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
  }),
  orderedList: z.strictObject({
    start: z.number().int().min(1).max(1000000),
    type: z.enum(["1", "a", "A", "i", "I"]).nullable().optional(),
  }),
};
const mark = z.strictObject({ type: z.enum(["bold", "italic", "underline"]) });
const shape = z.strictObject({
  type: z.string(),
  attrs: z.unknown().optional(),
  content: z.array(z.unknown()).optional(),
  text: z.string().min(1).refine(clean).optional(),
  marks: z.array(mark).max(3).optional(),
});
export function validateContent(raw: unknown) {
  const stack = [{ value: raw, depth: 1 }];
  let count = 0;
  while (stack.length) {
    const { value, depth } = stack.pop()!;
    if (depth > 32 || ++count > 10000) throw large();
    const node = shape.parse(value);
    const { type, text, content, marks } = node;
    if (
      !Object.hasOwn(schema.nodes, type) ||
      (depth === 1) !== (type === "doc") ||
      (type === "text") !== (text !== undefined)
    )
      throw invalid();
    if (Object.hasOwn(attrs, type)) attrs[type].parse(node.attrs);
    else if (node.attrs !== undefined) throw invalid();
    if (schema.nodes[type].isLeaf && content !== undefined) throw invalid();
    if (marks) {
      count += marks.length;
      if (
        count > 10000 ||
        !schema.nodes[type].isInline ||
        new Set(marks.map((m) => m.type)).size !== marks.length
      )
        throw invalid();
    }
    if (content) {
      if (stack.length + count + content.length > 10000) throw large();
      for (const child of content)
        stack.push({ value: child, depth: depth + 1 });
    }
  }
  if (Buffer.byteLength(JSON.stringify(raw)) > 512000) throw large();
  try {
    const doc = schema.nodeFromJSON(raw);
    doc.check();
    const json = doc.toJSON();
    if (Buffer.byteLength(JSON.stringify(json)) > 512000) throw large();
    return json as import("@tiptap/core").JSONContent;
  } catch (e) {
    if (e instanceof Problem) throw e;
    throw invalid();
  }
}
