import { isUserId, type UserId } from "./users";

export const SESSION_DAYS = 30;

// Web Crypto, so this runs in the Worker and in tests alike.
async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
}

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i++) result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return result === 0;
}

async function sign(payload: string, secret: string): Promise<string> {
  return toHex(await crypto.subtle.sign("HMAC", await hmacKey(secret), new TextEncoder().encode(payload)));
}

/** `user.expires.signature`, so the server knows who is signed in without storing sessions. */
export async function createSessionToken(user: UserId, secret: string, now = Date.now()): Promise<string> {
  const payload = `${user}.${now + SESSION_DAYS * 24 * 60 * 60 * 1000}`;
  return `${payload}.${await sign(payload, secret)}`;
}

export async function readSessionToken(
  token: string | undefined,
  secret: string,
  now = Date.now()
): Promise<UserId | null> {
  if (!token) return null;
  const [user, expiresStr, signature] = token.split(".");
  if (!user || !expiresStr || !signature || !isUserId(user)) return null;
  const expires = Number(expiresStr);
  if (!Number.isFinite(expires) || now > expires) return null;
  return timingSafeEqual(signature, await sign(`${user}.${expiresStr}`, secret)) ? user : null;
}
