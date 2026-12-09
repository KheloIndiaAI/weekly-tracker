// Every change carries X-WT, which the Worker requires, so other sites can't post to it.
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: {
        ...(method === "GET" ? {} : { "X-WT": "1" }),
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError("You seem to be offline. Check your connection and try again.", 0);
  }
  const data = await res.json().catch(() => null);
  if (res.status === 401 && path !== "/api/login") {
    window.dispatchEvent(new Event("signed-out"));
    throw new ApiError("You've been signed out. Sign in again to continue.", 401);
  }
  if (!res.ok) throw new ApiError(data?.error ?? "Something went wrong. Try again.", res.status);
  return data as T;
}
