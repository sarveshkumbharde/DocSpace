import type { Express } from "express";
import multer from "multer";
import type { documents } from "./documents.js";
import { limit } from "./session.js";
import { invalid, large, Problem, title, validateContent } from "./validate.js";
const max = 256 * 1024;
const upload = multer({
  defParamCharset: "utf8",
  storage: multer.memoryStorage(),
  limits: {
    fileSize: max + 1,
    files: 1,
    fields: 0,
    parts: 2,
    fieldNameSize: 64,
  },
}).single("file");
const unsupported = () =>
  new Problem(
    415,
    "FILE_TYPE",
    "Choose a UTF-8 .txt file with plain text only.",
  );
export function registerImport(
  app: Express,
  docs: ReturnType<typeof documents>,
) {
  app.post(
    "/api/documents/import",
    limit(10),
    (req, res, next) =>
      upload(req, res, (err) =>
        next(
          err
            ? err.code === "LIMIT_FILE_SIZE"
              ? large()
              : invalid()
            : undefined,
        ),
      ),
    async (req, res) => {
      const file = req.file;
      if (!file) throw invalid();
      if (file.size > max) throw large();
      if (
        !/\.txt$/i.test(file.originalname) ||
        !["text/plain", "application/octet-stream", ""].includes(file.mimetype)
      )
        throw unsupported();
      let text: string;
      try {
        text = new TextDecoder("utf-8", { fatal: true })
          .decode(file.buffer)
          .replace(/\r\n?/g, "\n");
      } catch {
        throw unsupported();
      }
      if (/[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(text)) throw unsupported();
      if (!text.trim())
        throw new Problem(400, "EMPTY", "The file has no text.");
      const lines = text.split("\n", 10000);
      if (lines.length >= 10000) throw large();
      const content = validateContent({
        type: "doc",
        content: lines.map((line) =>
          line
            ? { type: "paragraph", content: [{ type: "text", text: line }] }
            : { type: "paragraph" },
        ),
      });
      const name = file.originalname
        .split(/[/\\]/)
        .pop()!
        .slice(0, -4)
        .trim()
        .slice(0, 120);
      res.status(201).json({
        data: await docs.create(
          res.locals.user.id,
          title.parse(name || "Imported document"),
          content,
        ),
      });
    },
  );
}
