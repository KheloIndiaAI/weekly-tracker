// The responses and request reading every route shares.

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...headers,
    },
  });

export const fail = (error: string, status: number) => json({ error }, status);

export const body = (req: Request): Promise<unknown> => req.json().catch(() => null);
