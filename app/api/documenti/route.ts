import { createHash } from "node:crypto";
import { getDatabase } from "../../../db/client";
import { getCurrentUser, isSameOrigin, isUuid, reply } from "../../auth";

const maxFileBytes = 20 * 1024 * 1024;
const maxAccountBytes = 300 * 1024 * 1024;

type Document = { id: string; name: string; size: number };

// The type comes from the file's first bytes, never from its name or the browser's claim.
function detectType(bytes: Uint8Array, name: string) {
  const starts = (offset: number, signature: number[]) => signature.every((value, i) => bytes[offset + i] === value);
  const lower = name.toLowerCase();
  if (starts(0, [0x25, 0x50, 0x44, 0x46])) return "application/pdf";
  if (starts(0, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (starts(0, [0x89, 0x50, 0x4e, 0x47])) return "image/png";
  if (starts(4, [0x66, 0x74, 0x79, 0x70])) {
    const brand = String.fromCharCode(...bytes.slice(8, 12));
    if (["heic", "heix", "mif1", "msf1", "hevc"].includes(brand)) return "image/heic";
  }
  if (starts(0, [0x50, 0x4b, 0x03, 0x04]) && lower.endsWith(".docx")) {
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  }
  if (starts(0, [0xd0, 0xcf, 0x11, 0xe0]) && lower.endsWith(".doc")) return "application/msword";
  return null;
}

function cleanName(name: string) {
  return name.normalize("NFC").replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, "").trim().slice(-200) || "documento";
}

export async function GET() {
  const sql = getDatabase();
  const user = await getCurrentUser().catch(() => null);
  if (!user || !sql) return reply({ error: "signed_out" }, 401);
  const documents = await sql<Document[]>`
    SELECT id, file_name AS name, size_bytes AS size FROM documents
    WHERE user_id = ${user.id} ORDER BY created_at
  `;
  return reply({ documents });
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return reply({ error: "forbidden" }, 403);
  if (Number(request.headers.get("content-length")) > maxFileBytes + 64 * 1024) return reply({ error: "too_large" }, 413);
  const sql = getDatabase();
  if (!sql) return reply({ error: "unavailable" }, 503);

  try {
    const user = await getCurrentUser();
    if (!user) return reply({ error: "signed_out" }, 401);

    let file: FormDataEntryValue | null;
    try {
      file = (await request.formData()).get("file");
    } catch {
      return reply({ error: "invalid" }, 400);
    }
    if (!(file instanceof File) || file.size === 0) return reply({ error: "empty" }, 400);
    if (file.size > maxFileBytes) return reply({ error: "too_large" }, 413);

    const bytes = new Uint8Array(await file.arrayBuffer());
    const name = cleanName(file.name);
    const mediaType = detectType(bytes, name);
    if (!mediaType) return reply({ error: "unsupported" }, 415);

    const [{ used }] = await sql<{ used: number }[]>`
      SELECT coalesce(sum(size_bytes), 0)::bigint::float8 AS used FROM documents WHERE user_id = ${user.id}
    `;
    if (used + bytes.length > maxAccountBytes) return reply({ error: "quota" }, 413);

    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const [saved] = await sql<Document[]>`
      INSERT INTO documents (user_id, file_name, media_type, size_bytes, sha256, content)
      VALUES (${user.id}, ${name}, ${mediaType}, ${bytes.length}, ${sha256}, ${Buffer.from(bytes)})
      ON CONFLICT (user_id, sha256) DO NOTHING
      RETURNING id, file_name AS name, size_bytes AS size
    `;
    if (saved) return reply({ document: saved }, 201);

    // The same file was already uploaded: keep one copy and say so.
    const [existing] = await sql<Document[]>`
      SELECT id, file_name AS name, size_bytes AS size FROM documents WHERE user_id = ${user.id} AND sha256 = ${sha256}
    `;
    return reply({ document: existing, duplicate: true });
  } catch {
    console.warn("Document storage unavailable.");
    return reply({ error: "unavailable" }, 503);
  }
}

export async function DELETE(request: Request) {
  if (!isSameOrigin(request)) return reply({ error: "forbidden" }, 403);
  const id = new URL(request.url).searchParams.get("id");
  const sql = getDatabase();
  if (!isUuid(id) || !sql) return reply({ error: "invalid" }, 400);
  try {
    const user = await getCurrentUser();
    if (!user) return reply({ error: "signed_out" }, 401);
    await sql`DELETE FROM documents WHERE id = ${id} AND user_id = ${user.id}`;
    return reply({ ok: true });
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
