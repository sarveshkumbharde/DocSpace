import { createRoot } from "react-dom/client";
import {
  createBrowserRouter,
  RouterProvider,
  Navigate,
  Link,
  useLocation,
  useParams,
  useNavigate,
} from "react-router";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import {
  ArrowRight,
  Files,
  FileText,
  Users,
  Plus,
  Search,
  Upload,
  LogOut,
  ChevronRight,
  Trash2,
  FilePlus2,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  accounts,
  type User,
  type Detail,
  type Metadata,
  type DocumentPage,
} from "../../shared/model.js";
import { api, ApiError, message } from "./api.js";
import { lazy, Suspense } from "react";
const EditorPage = lazy(() =>
  import("./Editor.js").then(({ EditorPage }) => ({ default: EditorPage })),
);
import "./style.css";

const cache = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    },
  },
});
function Brand() {
  return (
    <div className="brand">
      <span>
        <Files size={22} />
      </span>
      DocSpace
    </div>
  );
}
function Avatar({ name }: { name: string }) {
  return (
    <span className="avatar" data-letter={name[0]}>
      {name[0]}
    </span>
  );
}
function Login() {
  const navigate = useNavigate();
  const login = useMutation({
    mutationFn: (email: string) =>
      api<User>("auth/demo-login", "POST", { email }),
    onSuccess: (user) => {
      cache.clear();
      cache.setQueryData(["me"], user);
      navigate("/", { replace: true });
    },
  });
  return (
    <main className="login">
      <div className="loginPanel">
        <Brand />
        <h1>Choose an account</h1>
        <p>Open the workspace as a demo team member.</p>
        {accounts.map((email) => {
          const name =
            email[0].toUpperCase() + email.slice(1, email.indexOf("@"));
          return (
            <button
              key={email}
              disabled={login.isPending}
              onClick={() => login.mutate(email)}
            >
              <Avatar name={name} />
              <span className="grow">
                {name}
                <small>{email}</small>
              </span>
              <ArrowRight size={18} />
            </button>
          );
        })}
        {login.error && <p role="alert">{message(login.error)}</p>}
        <p className="notice">
          <strong>Public demo</strong> · Anyone can select these accounts and
          access their documents. Avoid private information.
        </p>
      </div>
    </main>
  );
}
function Failure({ error, retry }: { error: Error; retry: () => void }) {
  const client = useQueryClient();
  if (error instanceof ApiError && error.status === 401)
    return (
      <button
        onClick={() => {
          client.clear();
          location.replace("/login");
        }}
      >
        Session expired. Choose an account
      </button>
    );
  return (
    <div className="center">
      <p role="alert">{message(error)}</p>
      <button onClick={retry}>Retry</button>
      {location.pathname !== "/" && <Link to="/">My Documents</Link>}
    </div>
  );
}
function Dashboard({ user }: { user: User }) {
  const [shared, setShared] = useState(false),
    [search, setSearch] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const [term, setTerm] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setTerm(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);
  const scope = shared ? "shared" : "owned";
  const list = useInfiniteQuery({
    queryKey: ["documents", user.id, scope, term],
    initialPageParam: "",
    queryFn: ({ pageParam, signal }) => {
      const params = new URLSearchParams({ scope, search: term, limit: "20" });
      if (pageParam) params.set("cursor", pageParam);
      return api<DocumentPage>("documents?" + params, "GET", undefined, signal);
    },
    gcTime: 0,
    getNextPageParam: (last) => last.nextCursor,
  });
  const remove = useMutation({
    mutationFn: (doc: Metadata) =>
      api<void>("documents/" + doc.id, "DELETE", { version: doc.version }),
    onSettled: () =>
      cache.invalidateQueries({ queryKey: ["documents", user.id] }),
  });
  const logout = useMutation({
    mutationFn: () => api("auth/logout", "POST"),
    onSuccess: () => {
      cache.clear();
      navigate("/login", { replace: true });
    },
  });
  const create = useMutation({
    mutationFn: (file?: File) => {
      if (!file) return api<Detail>("documents", "POST", {});
      const data = new FormData();
      data.append("file", file);
      return api<Detail>("documents/import", "POST", data);
    },
    onSuccess: (doc) => {
      void cache.invalidateQueries({ queryKey: ["documents"] });
      navigate("/documents/" + doc.id);
    },
  });
  const docs =
    term === search.trim()
      ? list.data?.pages.flatMap((page) => page.documents)
      : undefined;
  const section = shared ? "Shared with Me" : "My Documents";
  const busy = create.isPending || logout.isPending || remove.isPending;
  return (
    <div className="workspace">
      <aside>
        <Brand />
        <nav>
          {["My Documents", "Shared with Me"].map((name, i) => (
            <button
              key={name}
              aria-pressed={section === name}
              onClick={() => {
                setShared(!!i);
                setSearch("");
                setTerm("");
                remove.reset();
              }}
            >
              {i ? <Users /> : <FileText />}
              {name}
            </button>
          ))}
        </nav>
        <div className="profile">
          <Avatar name={user.displayName} />
          <div className="grow">
            {user.displayName}
            <small>Public demo</small>
          </div>
          <button
            aria-label="Switch account"
            title="Switch account"
            disabled={busy}
            onClick={() => logout.mutate()}
          >
            <LogOut />
          </button>
        </div>
      </aside>
      <main className="dashboard">
        <div className="sectionHead">
          <h1 className="grow">{section}</h1>
          <input
            type="file"
            hidden
            accept=".txt"
            ref={input}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) create.mutate(file);
              e.target.value = "";
            }}
          />
          <button disabled={busy} onClick={() => input.current?.click()}>
            <Upload />
            {create.isPending && create.variables
              ? "Uploading…"
              : "Import .txt"}
          </button>
          <button
            className="primary"
            disabled={busy}
            onClick={() => create.mutate(undefined)}
          >
            <Plus />
            New document
          </button>
        </div>
        <div className="tools">
          <label>
            <Search />
            <input
              type="search"
              maxLength={120}
              aria-label="Search by title"
              placeholder="Search by title"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <small>UTF-8 .txt only, up to 256 KiB.</small>
        </div>
        {(create.error || logout.error) && (
          <Failure
            error={(create.error || logout.error)!}
            retry={() =>
              create.error ? create.mutate(create.variables) : logout.mutate()
            }
          />
        )}
        {remove.error && (
          <p role="alert">
            {message(remove.error)} Check the refreshed list before trying
            again. <button onClick={() => remove.reset()}>Dismiss</button>
          </p>
        )}
        {list.error ? (
          <Failure error={list.error} retry={list.refetch} />
        ) : !docs ? (
          <div className="skeleton" aria-label="Loading documents" />
        ) : docs.length === 0 ? (
          <div className="empty">
            <FilePlus2 />
            <h2>
              {search
                ? "No matching documents"
                : shared
                  ? "Nothing shared yet"
                  : "No documents yet"}
            </h2>
            <p>
              {search
                ? "Try a different title."
                : shared
                  ? "Documents shared with you will appear here."
                  : "Create a document or import a text file to begin."}
            </p>
          </div>
        ) : (
          <div className="docList">
            <div className="row labels">
              <span>Document</span>
              <span>Owner</span>
              <span>Access</span>
              <span>Last edited</span>
            </div>
            {docs.map((d) => (
              <div key={d.id} className="docEntry">
                <Link className="row" to={"/documents/" + d.id}>
                  <strong>
                    <FileText />
                    <span className="truncate">{d.title}</span>
                  </strong>
                  <span>{d.owner.displayName}</span>
                  <span className="chip">{d.effectiveRole}</span>
                  <time dateTime={d.updatedAt}>
                    {new Date(d.updatedAt).toLocaleString(undefined, {
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    })}
                  </time>
                  {shared && <ChevronRight />}
                </Link>
                {d.effectiveRole === "owner" && (
                  <button
                    className="icon deleteAction"
                    aria-label={"Delete " + d.title}
                    title="Delete document"
                    disabled={busy}
                    onClick={() => {
                      if (
                        confirm(
                          "Delete “" +
                            d.title +
                            "”? It will disappear for everyone with access. You cannot undo this in DocSpace.",
                        )
                      )
                        remove.mutate(d);
                    }}
                  >
                    <Trash2 />
                  </button>
                )}
              </div>
            ))}
            {list.hasNextPage && (
              <div className="more">
                <button
                  disabled={list.isFetching}
                  onClick={() => void list.fetchNextPage()}
                >
                  {list.isFetchingNextPage ? "Loading…" : "Load more"}
                </button>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
function DocumentRoute({ user }: { user: User }) {
  const { id } = useParams();
  const doc = useQuery({
    queryKey: ["detail", id, user.id],
    queryFn: () => api<Detail>("documents/" + id),
    gcTime: 0,
    refetchOnMount: "always",
  });
  if (doc.error) return <Failure error={doc.error} retry={doc.refetch} />;
  if (!doc.data || doc.isFetching)
    return <div className="skeleton" aria-label="Opening document" />;
  return (
    <Suspense
      fallback={<div className="skeleton" aria-label="Loading editor" />}
    >
      <EditorPage
        key={user.id + id + ":" + doc.data.version}
        doc={doc.data}
        user={user}
      />
    </Suspense>
  );
}
function App() {
  const { pathname } = useLocation();
  const me = useQuery({
    queryKey: ["me"],
    queryFn: () => api<User>("auth/me"),
    staleTime: Infinity,
  });
  if (me.isPending) return <div className="skeleton" aria-label="Loading" />;
  if (me.error && !(me.error instanceof ApiError && me.error.status === 401))
    return <Failure error={me.error} retry={me.refetch} />;
  if (!me.data)
    return pathname === "/login" ? <Login /> : <Navigate replace to="/login" />;
  if (pathname === "/login") return <Navigate replace to="/" />;
  return pathname === "/" ? (
    <Dashboard user={me.data} />
  ) : (
    <DocumentRoute user={me.data} />
  );
}
const router = createBrowserRouter(
  ["/", "/login", "/documents/:id"]
    .map((path) => ({ path, element: <App /> }))
    .concat([
      {
        path: "*",
        element: (
          <div className="center">
            Page not found <Link to="/">Go home</Link>
          </div>
        ),
      },
    ]),
);
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={cache}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
);
