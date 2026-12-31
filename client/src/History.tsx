import { useEffect, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { EditorContent, useEditor } from "@tiptap/react";
import { RotateCcw, X } from "lucide-react";
import type {
  Detail,
  Revision,
  RevisionPreview,
  Saved,
} from "../../shared/model.js";
import { extensions } from "../../shared/editor.js";
import { api, ApiError, message } from "./api.js";

function Preview({ revision }: { revision: RevisionPreview }) {
  const editor = useEditor({
    extensions,
    editable: false,
    content: revision.content,
    editorProps: { attributes: { "aria-label": "Read-only checkpoint" } },
  });
  return (
    <div className="historyPaper">
      <h3>{revision.title}</h3>
      <EditorContent editor={editor} />
    </div>
  );
}
export function History({
  doc,
  userId,
  version,
  dirty,
  close,
}: {
  doc: Detail;
  userId: string;
  version: number;
  dirty: boolean;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cache = useQueryClient();
  const [selection, select] = useState<number>();
  const path = "documents/" + doc.id + "/versions";
  const list = useQuery({
    queryKey: ["history", userId, doc.id],
    queryFn: ({ signal }) => api<Revision[]>(path, "GET", undefined, signal),
    gcTime: 0,
  });
  const current = list.data?.[0]?.version;
  const target = selection ?? current;
  const preview = useQuery({
    queryKey: ["history", userId, doc.id, target],
    queryFn: ({ signal }) =>
      api<RevisionPreview>(path + "/" + target, "GET", undefined, signal),
    enabled: !!target,
    gcTime: 0,
  });
  const restore = useMutation({
    mutationFn: (snapshot: RevisionPreview) =>
      api<Saved>(path + "/" + snapshot.version + "/restore", "POST", {
        version,
      }),
    onSuccess: (saved, snapshot) => {
      void cache.invalidateQueries({ queryKey: ["documents", userId] });
      // Remount the editor to clear undo history and reset its save queue.
      cache.setQueryData<Detail>(["detail", doc.id, userId], {
        ...doc,
        ...saved,
        content: snapshot.content,
      });
    },
  });
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const stale =
    (!!current && version !== current) ||
    (restore.error instanceof ApiError && restore.error.status === 409);
  const snapshot = preview.data;
  return (
    <dialog
      className="historyDialog"
      ref={dialog}
      aria-labelledby="history-title"
      onCancel={(e) => {
        if (restore.isPending) e.preventDefault();
        else close();
      }}
    >
      <div className="historyTitle">
        <h2 id="history-title" className="grow">
          Version history
        </h2>
        <button
          className="icon"
          aria-label="Close history"
          onClick={close}
          disabled={restore.isPending}
        >
          <X />
        </button>
      </div>
      <div className="historyGrid">
        <div className="checkpointList" aria-label="Saved checkpoints">
          {list.error ? (
            <p role="alert">
              {message(list.error)}{" "}
              <button onClick={() => void list.refetch()}>Retry</button>
            </p>
          ) : list.isPending ? (
            "Loading history…"
          ) : (
            list.data.map((r) => (
              <button
                key={r.version}
                aria-pressed={target === r.version}
                disabled={restore.isPending}
                onClick={() => {
                  select(r.version);
                  if (!stale) restore.reset();
                }}
              >
                <strong>
                  Version {r.version}
                  {r.version === current ? " · Current" : ""}
                </strong>
                <span>{r.author ?? "Author unavailable"}</span>
                <small>
                  {new Date(r.savedAt).toLocaleString(undefined, {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                    second: "2-digit",
                  })}
                </small>
                {r.restoredFrom && (
                  <small>Restored from v{r.restoredFrom}</small>
                )}
              </button>
            ))
          )}
        </div>
        <div className="historyPreview" key={target}>
          {preview.error ? (
            <p role="alert">
              {message(preview.error)}{" "}
              <button
                onClick={() =>
                  void list.refetch().then(() => {
                    if (target === current) void preview.refetch();
                    select(undefined);
                  })
                }
              >
                Refresh history
              </button>
            </p>
          ) : snapshot ? (
            <Preview revision={snapshot} />
          ) : (
            !list.error && "Loading preview…"
          )}
        </div>
      </div>
      <div className="historyActions">
        <small role="status">
          {dirty
            ? "Your unsaved draft is preserved. Resolve it before restoring."
            : stale
              ? "A newer version exists. Reopen the document before restoring."
              : restore.error
                ? message(restore.error)
                : "Nearby autosaves are grouped. Up to 50 past checkpoints are kept."}
        </small>
        <button
          className="primary"
          disabled={
            dirty ||
            stale ||
            !snapshot ||
            target === current ||
            restore.isPending
          }
          onClick={() => {
            if (
              snapshot &&
              confirm(
                "Restore version " +
                  snapshot.version +
                  " as a new revision? The current version will stay in history.",
              )
            )
              restore.mutate(snapshot);
          }}
        >
          <RotateCcw />
          {restore.isPending ? "Restoring…" : "Restore version"}
        </button>
      </div>
    </dialog>
  );
}
