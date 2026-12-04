import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { getDatabase } from "../db/client";

export type User = { id: string; email: string; firstName: string | null };

const sessionCookie = "sessione";
const sessionDays = 30;
const scryptParams = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export const passwordMin = 8;
export const passwordMax = 200;

function derive(password: string, salt: Buffer, params = scryptParams) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password.normalize("NFKC"), salt, 64, params, (error, key) => error ? reject(error) : resolve(key));
  });
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return ["scrypt", scryptParams.N, scryptParams.r, scryptParams.p, salt.toString("base64"), key.toString("base64")].join("$");
}

export async function verifyPassword(password: string, stored: string) {
  const [algorithm, N, r, p, salt, hash] = stored.split("$");
  if (algorithm !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const key = await derive(password, Buffer.from(salt, "base64"), { ...scryptParams, N: +N, r: +r, p: +p });
  return key.length === expected.length && timingSafeEqual(key, expected);
}

// Spends the same time as a real check, so "no such account" and "wrong password" look alike.
let decoyHash: Promise<string> | undefined;
export function decoyPasswordCheck(password: string) {
  decoyHash ??= hashPassword(randomBytes(16).toString("hex"));
  return decoyHash.then((stored) => verifyPassword(password, stored)).then(() => false);
}

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const newToken = () => randomBytes(32).toString("base64url");

export async function startSession(userId: string) {
  const sql = getDatabase();
  if (!sql) throw new Error("Database unavailable");
  const token = newToken();
  await sql`
    INSERT INTO sessions (token_hash, user_id, expires_at)
    VALUES (${hashToken(token)}, ${userId}, now() + make_interval(days => ${sessionDays}))
  `;
  (await cookies()).set(sessionCookie, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: sessionDays * 24 * 60 * 60,
  });
}

export async function getCurrentUser(): Promise<User | null> {
  const token = (await cookies()).get(sessionCookie)?.value;
  const sql = getDatabase();
  if (!token || token.length > 100 || !sql) return null;
  const [user] = await sql<User[]>`
    SELECT u.id, u.email, u.first_name AS "firstName"
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ${hashToken(token)} AND s.expires_at > now()
  `;
  return user ?? null;
}

export async function endSession() {
  const store = await cookies();
  const token = store.get(sessionCookie)?.value;
  const sql = getDatabase();
  if (token && sql) await sql`DELETE FROM sessions WHERE token_hash = ${hashToken(token)}`;
  store.delete(sessionCookie);
}

// Counts this attempt, then reports whether any key went over its limit in the window.
// shortcut: old rows are pruned inline; move to a scheduled job if the table grows.
export async function overAttemptLimit(limits: Record<string, number>, minutes = 15) {
  const sql = getDatabase();
  if (!sql) return false;
  const keys = Object.keys(limits);
  await sql`INSERT INTO auth_attempts ${sql(keys.map((key) => ({ key })))}`;
  await sql`DELETE FROM auth_attempts WHERE attempted_at < now() - interval '1 day'`;
  const rows = await sql<{ key: string; count: number }[]>`
    SELECT key, count(*)::int AS count FROM auth_attempts
    WHERE key IN ${sql(keys)} AND attempted_at > now() - make_interval(mins => ${minutes})
    GROUP BY key
  `;
  return rows.some((row) => row.count > limits[row.key]);
}

export async function clearAttempts(keys: string[]) {
  const sql = getDatabase();
  if (sql) await sql`DELETE FROM auth_attempts WHERE key IN ${sql(keys)}`;
}

export function clientAddress(request: Request) {
  return request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
}

// State-changing requests must come from our own pages (browsers always send Origin on POST).
export function isSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export function reply(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function readJson(request: Request, maxBytes = 8192): Promise<Record<string, unknown> | null> {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") return null;
  if (Number(request.headers.get("content-length")) > maxBytes) return null;
  try {
    const body = await request.text();
    if (Buffer.byteLength(body) > maxBytes) return null;
    const value: unknown = JSON.parse(body);
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

export const isUuid = (value: unknown): value is string =>
  typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

// ---------- Admin ----------
// One shared admin login from ADMIN_USERNAME / ADMIN_PASSWORD. The cookie holds an expiry signed with a key
// derived from the password, so changing the password signs every admin out.
// shortcut: single shared account; move to per-person admin users when the team grows.

const adminCookie = "admin";
const adminHours = 12;

const sameText = (a: string, b: string) =>
  timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

function adminKey() {
  const password = process.env.ADMIN_PASSWORD?.trim();
  return password ? createHash("sha256").update(`admin-session:${password}`).digest() : null;
}

const signExpiry = (key: Buffer, expiry: string) => createHmac("sha256", key).update(expiry).digest("base64url");

export function checkAdminCredentials(username: string, password: string) {
  const expectedUser = process.env.ADMIN_USERNAME?.trim();
  const expectedPassword = process.env.ADMIN_PASSWORD?.trim();
  if (!expectedUser || !expectedPassword) return false;
  // Both comparisons always run, so timing does not reveal which one failed.
  const userMatches = sameText(username, expectedUser);
  const passwordMatches = sameText(password, expectedPassword);
  return userMatches && passwordMatches;
}

export async function startAdminSession() {
  const key = adminKey();
  if (!key) throw new Error("Admin login is not configured");
  const expiry = String(Date.now() + adminHours * 60 * 60 * 1000);
  (await cookies()).set(adminCookie, `${expiry}.${signExpiry(key, expiry)}`, {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.NODE_ENV === "production",
    path: "/admin",
    maxAge: adminHours * 60 * 60,
  });
}

export async function isAdmin() {
  const key = adminKey();
  const [expiry, signature] = (await cookies()).get(adminCookie)?.value.split(".") ?? [];
  if (!key || !expiry || !signature || Number(expiry) < Date.now()) return false;
  return sameText(signature, signExpiry(key, expiry));
}

export async function endAdminSession() {
  (await cookies()).set(adminCookie, "", { path: "/admin", maxAge: 0 });
}
