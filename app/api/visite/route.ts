import { createHash } from "node:crypto";
import { getDatabase } from "../../../db/client";
import { clientAddress, isSameOrigin, readJson } from "../../auth";

const bots = /bot|crawl|spider|slurp|preview|headless|lighthouse|curl|wget|python|httpclient|monitor/i;
const done = () => new Response(null, { status: 204 });

function deviceOf(agent: string) {
  if (/iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(agent)) return "tablet";
  return /Mobi|iPhone|Android/i.test(agent) ? "mobile" : "desktop";
}

// Records one page view. No cookie and no IP are stored: the visitor key hashes address and browser with a
// secret and the date, so the same person counts once per day and cannot be followed across days.
// shortcut: no rate limit on this endpoint; add one if fake traffic shows up in the numbers.
export async function POST(request: Request) {
  const agent = request.headers.get("user-agent") ?? "";
  const sql = getDatabase();
  if (!sql || !agent || bots.test(agent) || !isSameOrigin(request)) return done();
  const input = await readJson(request, 4096);
  const path = typeof input?.path === "string" && /^\/[^\0]*$/.test(input.path) ? input.path.slice(0, 300) : null;
  if (!path || path.startsWith("/admin") || path.startsWith("/api")) return done();

  let referrer: string | null = null;
  try {
    const url = new URL(String(input?.referrer));
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    if (/^https?:$/.test(url.protocol) && url.host !== host) referrer = url.hostname.replace(/^www\./, "").slice(0, 200);
  } catch {
    // No referrer, or not a URL: a direct visit.
  }
  const source = typeof input?.source === "string" && input.source.trim() ? input.source.trim().slice(0, 100) : null;
  const day = new Date().toISOString().slice(0, 10);
  const visitor = createHash("sha256")
    .update(`${process.env.ANALYTICS_SECRET ?? ""}|${day}|${clientAddress(request)}|${agent}`)
    .digest("hex").slice(0, 16);

  try {
    await sql`
      INSERT INTO page_views (path, referrer, source, device, visitor)
      VALUES (${path}, ${referrer}, ${source}, ${deviceOf(agent)}, ${visitor})
    `;
  } catch {
    console.warn("Page view not recorded.");
  }
  return done();
}
