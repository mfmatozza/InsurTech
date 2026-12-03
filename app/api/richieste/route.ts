import { getDatabase } from "../../../db/client";
import { normalizeEmail, normalizePhone, normalizeVatNumber, normalizeWebsite } from "../../quote-company";

const maxBodyLength = 8192;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function field(value: unknown, limit: number) {
  if (typeof value !== "string" || value.length > limit || value.includes("\0")) return null;
  return value.trim();
}

function readSubmission(input: unknown) {
  if (!isRecord(input) || !isRecord(input.details) ||
      typeof input.id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.id) ||
      (input.kind !== "quote" && input.kind !== "review")) return null;

  const details = input.details;
  const name = field(details.companyName, 250);
  const enteredVat = field(details.vatNumber, 24);
  const enteredWebsite = field(details.website, 2048);
  const registeredOffice = field(details.registeredOffice, 300);
  const enteredEmployees = field(details.employees, 24);
  const enteredTurnover = field(details.turnover, 24);
  const firstName = field(details.firstName, 100);
  const lastName = field(details.lastName, 100);
  const email = normalizeEmail(field(details.email, 254) ?? "");
  const phone = normalizePhone(field(details.phone, 40) ?? "");

  if (!name || enteredVat === null || enteredWebsite === null || registeredOffice === null ||
      enteredEmployees === null || enteredTurnover === null || !firstName || !lastName || !email || !phone) return null;

  const vatNumber = normalizeVatNumber(enteredVat);
  const website = normalizeWebsite(enteredWebsite);
  const employees = enteredEmployees ? Number(enteredEmployees) : null;
  const turnover = enteredTurnover ? Number(enteredTurnover) : null;
  if ((enteredVat && !vatNumber) || (enteredWebsite && !website) ||
      (employees !== null && (!Number.isSafeInteger(employees) || employees < 0)) ||
      (turnover !== null && (!Number.isFinite(turnover) || turnover < 0 ||
        turnover > 1e12 || Number(turnover.toFixed(2)) !== turnover))) return null;

  return {
    id: input.id,
    kind: input.kind,
    company: { name, vatNumber, website, registeredOffice: registeredOffice || null, employees, turnover },
    contactEmail: email,
    contact: { firstName, lastName, phone },
  };
}

function reply(body: object, status: number) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    return reply({ error: "invalid_details" }, 415);
  }
  if (Number(request.headers.get("content-length")) > maxBodyLength) {
    return reply({ error: "invalid_details" }, 413);
  }

  let input: unknown;
  try {
    const body = await request.text();
    if (Buffer.byteLength(body) > maxBodyLength) return reply({ error: "invalid_details" }, 413);
    input = JSON.parse(body);
  } catch {
    return reply({ error: "invalid_details" }, 400);
  }
  const submission = readSubmission(input);
  if (!submission) return reply({ error: "invalid_details" }, 400);

  try {
    const sql = getDatabase();
    if (!sql) return reply({ error: "unavailable" }, 503);
    const { id, kind, contactEmail } = submission;
    const company = sql.json(submission.company);
    const contact = sql.json(submission.contact);
    const [saved] = await sql<{ id: string }[]>`
      INSERT INTO quote_requests (id, kind, company, contact_email, contact)
      VALUES (${id}, ${kind}, ${company}, ${contactEmail}, ${contact})
      ON CONFLICT (id) DO NOTHING
      RETURNING id
    `;
    if (saved) return reply({ id: saved.id }, 201);

    // A retry can acknowledge the same submission, never change an existing one.
    const [existing] = await sql<{ id: string }[]>`
      SELECT id FROM quote_requests
      WHERE id = ${id} AND kind = ${kind} AND company = ${company}
        AND contact_email = ${contactEmail} AND contact = ${contact}
    `;
    return existing ? reply({ id: existing.id }, 200) : reply({ error: "conflict" }, 409);
  } catch {
    console.warn("Quote request storage unavailable.");
    return reply({ error: "unavailable" }, 503);
  }
}
