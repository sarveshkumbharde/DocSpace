// Tabs share cookies but each workspace keeps its own loaded account.
let displayedAccount: string | undefined;
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export async function api<T>(
  path: string,
  method = "GET",
  value?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const form = value instanceof FormData;
  const response = await fetch("/api/" + path, {
    method,
    signal,
    headers: {
      ...(!form && value !== undefined
        ? { "Content-Type": "application/json" }
        : {}),
      ...(displayedAccount && path !== "auth/demo-login" && path !== "auth/me"
        ? { "If-DocSpace-Account": displayedAccount }
        : {}),
    },
    body: form ? value : JSON.stringify(value),
  });
  if (response.status === 204) {
    if (path === "auth/logout") displayedAccount = undefined;
    return undefined as T;
  }
  const result = await response.json().catch(() => null);
  if (!response.ok || !result)
    throw new ApiError(
      response.status,
      result?.error?.message || "Request failed. Please try again.",
    );
  if (path === "auth/demo-login" || path === "auth/me")
    displayedAccount = result.data.id;
  return result.data;
}
export const message = (error: unknown) =>
  error instanceof ApiError
    ? error.message
    : "Connection failed. Please try again.";
