import type { Detail, Saved } from "../../shared/model.js";
import { ApiError, message } from "./api.js";
type Draft = Pick<Detail, "title" | "content">;
type State =
  | "Saved"
  | "Unsaved changes"
  | "Saving…"
  | "Save failed"
  | "Conflict — review latest version"
  | "Access changed";
export class SaveQueue {
  version: number;
  updatedAt: string;
  private acknowledgedContent: Draft["content"];
  private generation = 0;
  private flight?: Promise<boolean>;
  private timer?: ReturnType<typeof setTimeout>;
  private disposed = false;
  draft: Draft;
  dirty = false;
  state: State = "Saved";
  reason = "";
  constructor(
    doc: Detail,
    private send: (
      snapshot: Partial<Draft> & { version: number },
    ) => Promise<Saved>,
    private render: () => void,
    private invalidate: () => void,
  ) {
    this.version = doc.version;
    this.acknowledgedContent = doc.content;
    this.updatedAt = doc.updatedAt;
    this.draft = { title: doc.title, content: doc.content };
  }
  get blocked() {
    return (
      this.state === "Access changed" ||
      this.state === "Conflict — review latest version"
    );
  }
  private show(state: State, reason = "") {
    this.state = state;
    this.reason = reason;
    if (!this.disposed) this.render();
  }
  edit(change: Partial<Draft>) {
    this.draft = { ...this.draft, ...change };
    this.generation++;
    this.dirty = true;
    clearTimeout(this.timer);
    if (this.blocked || this.flight) {
      this.render();
      return;
    }
    this.show("Unsaved changes");
    this.timer = setTimeout(() => void this.flush(), 800);
  }
  flush(): Promise<boolean> {
    clearTimeout(this.timer);
    if (this.flight) return this.flight;
    if (!this.dirty || this.blocked || this.disposed)
      return Promise.resolve(!this.dirty);
    this.flight = this.drain().finally(() => {
      this.flight = undefined;
    });
    return this.flight;
  }
  private async drain() {
    while (this.dirty && !this.disposed) {
      const generation = this.generation,
        title = this.draft.title.trim();
      if (!title) {
        this.show("Save failed", "Enter a document title.");
        return false;
      }
      this.show("Saving…");
      try {
        // getJSON returns a new tree on edit. Renames can omit an unchanged tree.
        const content = this.draft.content;
        const saved = await this.send({
          ...(content === this.acknowledgedContent ? {} : { content }),
          title,
          version: this.version,
        });
        if (this.disposed) return false;
        this.acknowledgedContent = content;
        this.version = saved.version;
        this.updatedAt = saved.updatedAt;
        this.invalidate();
        if (generation === this.generation) {
          this.dirty = false;
          this.draft = { ...this.draft, title: saved.title };
          this.show("Saved");
        }
      } catch (e) {
        if (this.disposed) return false;
        const status = e instanceof ApiError ? e.status : 0;
        this.show(
          status === 409
            ? "Conflict — review latest version"
            : [401, 403, 404].includes(status)
              ? "Access changed"
              : "Save failed",
          message(e),
        );
        return false;
      }
    }
    return !this.dirty;
  }
  dispose() {
    this.disposed = true;
    clearTimeout(this.timer);
  }
}
