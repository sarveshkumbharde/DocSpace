import { useEffect, useReducer, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useBlocker, Link } from "react-router";
import {
  useEditor,
  EditorContent,
  useEditorState,
  type Editor,
} from "@tiptap/react";
import {
  ArrowLeft,
  Download,
  History as HistoryIcon,
  Bold,
  Italic,
  Underline,
  Heading1,
  Heading2,
  Heading3,
  List,
  ListOrdered,
  Undo2,
  Redo2,
  UserPlus,
  Check,
} from "lucide-react";
import { extensions } from "../../shared/editor.js";
import type { Detail, User, Saved } from "../../shared/model.js";
import { api } from "./api.js";
import { SaveQueue } from "./save.js";
import { History } from "./History.js";
import { Sharing } from "./Sharing.js";

function Toolbar({ editor }: { editor: Editor }) {
  const active = useEditorState({
    editor,
    selector: ({ editor: e }) => [
      e.isActive("bold"),
      e.isActive("italic"),
      e.isActive("underline"),
      ...[1, 2, 3].map((level) => e.isActive("heading", { level })),
      e.isActive("bulletList"),
      e.isActive("orderedList"),
      e.can().undo(),
      e.can().redo(),
    ],
  });
  const chain = () => editor.chain().focus();
  const tools = [
    ["Bold", Bold, () => chain().toggleBold().run()],
    ["Italic", Italic, () => chain().toggleItalic().run()],
    ["Underline", Underline, () => chain().toggleUnderline().run()],
    ["Heading 1", Heading1, () => chain().toggleHeading({ level: 1 }).run()],
    ["Heading 2", Heading2, () => chain().toggleHeading({ level: 2 }).run()],
    ["Heading 3", Heading3, () => chain().toggleHeading({ level: 3 }).run()],
    ["Bulleted list", List, () => chain().toggleBulletList().run()],
    ["Numbered list", ListOrdered, () => chain().toggleOrderedList().run()],
    ["Undo", Undo2, () => chain().undo().run()],
    ["Redo", Redo2, () => chain().redo().run()],
  ] as const;
  return (
    <div className="toolbar" role="group" aria-label="Formatting">
      {tools.map(([name, Icon, run], i) => (
        <button
          key={name}
          title={name}
          aria-label={name}
          aria-pressed={i < 8 ? active[i] : undefined}
          disabled={i >= 8 && !active[i]}
          onMouseDown={(e) => e.preventDefault()}
          onClick={run}
        >
          <Icon />
        </button>
      ))}
    </div>
  );
}
export function EditorPage({ doc, user }: { doc: Detail; user: User }) {
  const writable = doc.effectiveRole !== "viewer";
  const cache = useQueryClient();
  const [, render] = useReducer((n) => n + 1, 0);
  const [save] = useState(
    () =>
      new SaveQueue(
        doc,
        (snapshot) => api<Saved>("documents/" + doc.id, "PATCH", snapshot),
        render,
        () => void cache.invalidateQueries({ queryKey: ["documents"] }),
      ),
  );
  const [history, setHistory] = useState(false);
  const [sharing, setSharing] = useState(false),
    [copy, setCopy] = useState("");
  const editor = useEditor({
    extensions,
    content: doc.content,
    editable: writable,
    editorProps: {
      attributes: {
        "aria-label": "Document content",
        role: "textbox",
        "aria-multiline": "true",
        "aria-readonly": String(!writable),
      },
    },
    onUpdate: ({ editor }) => {
      if (writable) save.edit({ content: editor.getJSON() });
    },
  });
  const blocker = useBlocker(() => save.dirty);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    let cancelled = false;
    void save.flush().then((ok) => {
      if (cancelled) return;
      if (
        (ok && !save.dirty) ||
        confirm("Discard your unsaved changes and leave?")
      )
        blocker.proceed();
      else blocker.reset();
    });
    return () => {
      cancelled = true;
    };
  }, [blocker, save]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (writable && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void save.flush();
      }
    }
    window.addEventListener("keydown", key);
    return () => {
      save.dispose();
      window.removeEventListener("keydown", key);
    };
  }, [save, writable]);
  useEffect(() => {
    if (!save.dirty) return;
    function guard(e: BeforeUnloadEvent) {
      if (save.dirty) {
        e.preventDefault();
        e.returnValue = true;
      }
    }
    window.addEventListener("beforeunload", guard);
    return () => window.removeEventListener("beforeunload", guard);
  }, [save, save.dirty]);
  function downloadText() {
    if (!editor) return;
    const url = URL.createObjectURL(
      new Blob([editor.getText()], { type: "text/plain;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download =
      (save.draft.title.trim().replace(/[^\p{L}\p{N}\s_-]/gu, "_") ||
        "Document") + ".txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  async function copyDraft() {
    try {
      await navigator.clipboard.writeText(
        save.draft.title + "\n\n" + editor?.getText(),
      );
      setCopy("Plain text copied.");
    } catch {
      setCopy("Select the text and copy it manually.");
    }
  }
  return (
    <main className="editor">
      <header>
        <Link className="icon" aria-label="Back to documents" to="/">
          <ArrowLeft />
        </Link>
        <input
          aria-label="Document title"
          readOnly={!writable}
          className="grow"
          maxLength={120}
          value={save.draft.title}
          onChange={(e) => save.edit({ title: e.target.value })}
          onBlur={() => {
            if (!save.draft.title.trim()) void save.flush();
          }}
        />
        <span className="chip">{doc.effectiveRole}</span>
        <button
          disabled={!editor}
          className="icon"
          onClick={downloadText}
          aria-label="Export .txt"
          title="Export .txt"
        >
          <Download />
        </button>
        <div className="saveInfo">
          <span
            className="lastSave"
            title={"Last saved " + new Date(save.updatedAt).toLocaleString()}
          >
            v{save.version} ·{" "}
            {new Date(save.updatedAt).toLocaleTimeString(undefined, {
              hour: "numeric",
              minute: "2-digit",
            })}
          </span>
          {writable && (
            <span className="status" role="status">
              {save.state === "Saved" && <Check />}
              {save.state}
            </span>
          )}
        </div>
        {doc.effectiveRole === "owner" && (
          <button
            className="historyOpen"
            onClick={async () => {
              if (save.dirty && !save.blocked) await save.flush();
              setHistory(true);
            }}
          >
            <HistoryIcon />
            History
          </button>
        )}
        {writable && (
          <button
            disabled={!save.dirty || save.blocked || save.state === "Saving…"}
            onClick={() => void save.flush()}
          >
            {save.state === "Save failed" ? "Retry" : "Save"}
          </button>
        )}
        {doc.effectiveRole === "owner" && (
          <button className="primary" onClick={() => setSharing(true)}>
            <UserPlus />
            Share
          </button>
        )}
      </header>
      {save.reason && (
        <div className="warning" role="alert">
          {save.reason}{" "}
          {save.blocked && (
            <>
              <button onClick={copyDraft}>Copy my draft</button>Plain text only.{" "}
              {copy}
              <button
                onClick={() => {
                  if (
                    confirm("Discard this draft and reload the latest version?")
                  ) {
                    save.dirty = false;
                    location.reload();
                  }
                }}
              >
                Reload latest
              </button>
            </>
          )}
        </div>
      )}
      {editor && writable && <Toolbar editor={editor} />}
      <EditorContent editor={editor} className="paper" />
      {history && (
        <History
          doc={doc}
          userId={user.id}
          version={save.version}
          dirty={save.dirty}
          close={() => setHistory(false)}
        />
      )}
      {sharing && (
        <Sharing user={user} id={doc.id} close={() => setSharing(false)} />
      )}
    </main>
  );
}
