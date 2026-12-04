import { getDatabase } from "../../../../db/client";
import { isAdmin, isUuid } from "../../../auth";

// Uploaded files are untrusted: always served as a download, never rendered in the browser.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sql = getDatabase();
  if (!(await isAdmin()) || !sql || !isUuid(id)) return new Response("Non trovato", { status: 404 });
  const [file] = await sql<{ name: string; type: string; content: Buffer }[]>`
    SELECT file_name AS name, media_type AS type, content FROM documents WHERE id = ${id}
  `;
  if (!file) return new Response("Non trovato", { status: 404 });
  return new Response(new Uint8Array(file.content), {
    headers: {
      "Content-Type": file.type,
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
    },
  });
}
