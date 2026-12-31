import { useRef, useEffect, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import {
  accounts,
  type User,
  type Role,
  type Share,
} from "../../shared/model.js";
import { api, message } from "./api.js";

function Roles({
  value,
  label,
  change,
}: {
  value: Role;
  label: string;
  change: (role: Role) => void;
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => change(e.target.value as Role)}
    >
      <option value="viewer">Viewer</option>
      <option value="editor">Editor</option>
    </select>
  );
}
export function Sharing({
  user,
  id,
  close,
}: {
  user: User;
  id: string;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [email, setEmail] = useState(""),
    [role, setRole] = useState<Role>("viewer");
  const cache = useQueryClient(),
    path = "documents/" + id + "/shares";
  const queryKey = ["shares", id, user.id];
  const list = useQuery({
    queryKey,
    queryFn: () => api<Share[]>(path),
    gcTime: 0,
  });
  const update = useMutation({
    mutationFn: (change: string | { email: string; role: Role }) =>
      typeof change === "string"
        ? api(path + "/" + change, "DELETE")
        : api(path, "PUT", change),
    onSuccess: async () => {
      setEmail("");
      await cache.invalidateQueries({ queryKey });
    },
  });
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog aria-labelledby="dialogTitle" ref={dialog} onCancel={close}>
      <div className="flex items-center">
        <h2 className="grow" id="dialogTitle">
          Share document
        </h2>
        <button aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      <p>Use a demo email. No invitation is sent.</p>
      <fieldset disabled={update.isPending}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            update.mutate({ email, role });
          }}
        >
          <input
            type="email"
            required
            placeholder="Demo email"
            aria-label="Recipient email"
            list="accounts"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <datalist id="accounts">
            {accounts
              .filter((a) => a !== user.email)
              .map((a) => (
                <option key={a} value={a} />
              ))}
          </datalist>
          <Roles value={role} label="Permission" change={setRole} />
          <button className="primary">Grant access</button>
        </form>
        <div className="person">
          <strong className="grow">{user.displayName} (you)</strong>Owner
        </div>
        {list.isPending ? (
          "Loading…"
        ) : list.error ? (
          <button onClick={() => void list.refetch()}>
            Retry loading access
          </button>
        ) : (
          list.data.map(({ recipient, role }) => (
            <div className="person" key={recipient.id}>
              <span className="grow">
                {recipient.displayName}
                <small>{recipient.email}</small>
              </span>
              <Roles
                label={"Role for " + recipient.displayName}
                value={role}
                change={(role) =>
                  update.mutate({ email: recipient.email, role })
                }
              />
              <button onClick={() => update.mutate(recipient.id)}>
                Remove
              </button>
            </div>
          ))
        )}
      </fieldset>
      <div role="status">
        {update.error
          ? message(update.error)
          : update.isPending
            ? "Updating…"
            : update.isSuccess
              ? "Access updated."
              : ""}
      </div>
    </dialog>
  );
}
