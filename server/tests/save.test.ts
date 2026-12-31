import { expect, test, vi } from "vitest";
import type { Detail, Saved } from "../../shared/model.js";
import { ApiError } from "../../client/src/api.js";
import { SaveQueue } from "../../client/src/save.js";
const doc: Detail = {
  id: "a",
  title: "Draft",
  version: 1,
  content: { type: "doc", content: [{ type: "paragraph" }] },
  owner: { id: "1", displayName: "Alice" },
  effectiveRole: "owner",
  createdAt: "",
  updatedAt: "",
};
function deferred() {
  let resolve!: (saved: Saved) => void;
  const promise = new Promise<Saved>((done) => {
    resolve = done;
  });
  return { resolve, promise };
}
test("save during a request drains the newest snapshot with the acknowledged revision", async () => {
  const first = deferred();
  const send = vi
    .fn()
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce({ ...doc, version: 3, title: "Newest" });
  const queue = new SaveQueue(doc, send, vi.fn(), vi.fn());
  queue.edit({ title: "First" });
  const pending = queue.flush();
  queue.edit({ title: "Newest" });
  expect(queue.flush()).toBe(pending);
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0][0]).not.toHaveProperty("content");
  first.resolve({ ...doc, title: "First", version: 2 });
  expect(await pending).toBe(true);
  expect(send.mock.calls[1][0]).toMatchObject({ title: "Newest", version: 2 });
  expect(queue.draft.title).toBe("Newest");
  expect(queue.dirty).toBe(false);
});
test.each([401, 403, 404, 409])(
  "stop writes on %i and retain the draft",
  async (status) => {
    const send = vi.fn().mockRejectedValue(new ApiError(status, "blocked"));
    const queue = new SaveQueue(doc, send, vi.fn(), vi.fn());
    queue.edit({ title: "First" });
    expect(await queue.flush()).toBe(false);
    queue.edit({ title: "Local" });
    expect(await queue.flush()).toBe(false);
    expect(queue.draft.title).toBe("Local");
    expect(send).toHaveBeenCalledTimes(1);
  },
);
test("late response after dispose does not invalidate the next account", async () => {
  const first = deferred(),
    invalidate = vi.fn();
  const queue = new SaveQueue(doc, () => first.promise, vi.fn(), invalidate);
  queue.edit({ title: "First" });
  const pending = queue.flush();
  queue.dispose();
  first.resolve({ ...doc, version: 2 });
  await pending;
  expect(invalidate).not.toHaveBeenCalled();
});
test("debounce, validation and retry", async () => {
  vi.useFakeTimers();
  try {
    const send = vi
      .fn()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce({ ...doc, version: 2 });
    const queue = new SaveQueue(doc, send, vi.fn(), vi.fn());
    queue.edit({ title: " " });
    expect(await queue.flush()).toBe(false);
    queue.edit({ title: "Next" });
    await vi.advanceTimersByTimeAsync(799);
    expect(send).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(5000);
    expect(send).toHaveBeenCalledTimes(1);
    expect(queue.dirty).toBe(true);
    expect(await queue.flush()).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});
