import {
  companySearchLimit,
  getCompanySearchTerm,
  getRegistryIdentifier,
  normalizeVatNumber,
  normalizeWebsite,
  type CompanyProfile,
  type CompanySuggestion,
} from "../../quote-company";
import { getDatabase } from "../../../db/client";
import { lookupAdvancedProfile } from "./advanced-cache";
import { findWebsiteVat } from "./website-vat";

type RegistryCompany = {
  id?: unknown;
  companyName?: unknown;
  vatCode?: unknown;
  address?: {
    registeredOffice?: {
      streetName?: unknown;
      toponym?: unknown;
      street?: unknown;
      streetNumber?: unknown;
      zipCode?: unknown;
      town?: unknown;
      province?: unknown;
    } | null;
  } | null;
  balanceSheets?: {
    last?: BalanceSheet | null;
    all?: BalanceSheet[] | null;
  } | null;
};

type BalanceSheet = {
  year?: unknown;
  employees?: unknown;
  turnover?: unknown;
};

function joinParts(parts: unknown[], separator = " ") {
  return parts
    .filter((part): part is string => typeof part === "string")
    .map((part) => part.trim())
    .filter(Boolean)
    .join(separator);
}

function toSuggestion(company: RegistryCompany | null): CompanySuggestion | null {
  if (typeof company?.id !== "string" || !company.id.trim() ||
      typeof company.companyName !== "string" || !company.companyName.trim()) {
    return null;
  }
  const office = company.address?.registeredOffice;
  const street = joinParts([office?.streetName]) ||
    joinParts([office?.toponym, office?.street, office?.streetNumber]);
  const town = joinParts([office?.zipCode, office?.town, office?.province]);
  return {
    id: company.id,
    name: company.companyName.trim(),
    vatNumber: typeof company.vatCode === "string" ? normalizeVatNumber(company.vatCode) : null,
    registeredOffice: joinParts([street, town], ", ") || null,
  };
}

function latestFinancialValue(
  sheets: RegistryCompany["balanceSheets"],
  field: "employees" | "turnover",
) {
  const entries = [sheets?.last, ...(Array.isArray(sheets?.all) ? sheets.all : [])];
  let latest: { value: number; year: number | null } | null = null;
  for (const sheet of entries) {
    const value = sheet?.[field];
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 ||
        (field === "employees" && !Number.isSafeInteger(value))) continue;
    const year = typeof sheet?.year === "number" && Number.isSafeInteger(sheet.year) && sheet.year > 0
      ? sheet.year : null;
    if (!latest || (year ?? 0) > (latest.year ?? 0)) latest = { value, year };
  }
  return latest;
}

function toProfile(record: RegistryCompany | null): CompanyProfile | null {
  const company = toSuggestion(record);
  if (!company) return null;
  return {
    ...company,
    employees: latestFinancialValue(record?.balanceSheets, "employees"),
    turnover: latestFinancialValue(record?.balanceSheets, "turnover"),
  };
}

// Keeps a record of every site and VAT number we analysed, for the admin page. Never blocks the answer.
function logLookup(kind: "website" | "vat", query: string, vatNumber: string | null, companyName: string | null) {
  const sql = getDatabase();
  if (!sql) return;
  sql`
    INSERT INTO company_lookups (kind, query, vat_number, company_name, found)
    VALUES (${kind}, ${query}, ${vatNumber}, ${companyName}, ${Boolean(vatNumber || companyName)})
  `.catch(() => console.warn("Company lookup not logged."));
}

function reply(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

async function requestCompanyRecords(url: URL, token: string, signal: AbortSignal, advanced: boolean) {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(4000)]),
  });
  if (response.status === 204 || (advanced && response.status === 404)) return [];
  if (!response.ok) throw new Error("Openapi lookup unavailable");

  const result: { success?: boolean; data?: (RegistryCompany | null)[] } = await response.json();
  if (result?.success !== true || !Array.isArray(result.data)) {
    throw new Error("Invalid Openapi response");
  }
  return result.data;
}

export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return reply({ error: "invalid_query" }, 400);
  }
  const body = await request.json().catch(() => null);
  if (typeof body?.website === "string" && body.website.length <= 2048 &&
      body.query === undefined && body.identifier === undefined) {
    const website = normalizeWebsite(body.website);
    if (!website) return reply({ error: "invalid_query" }, 400);
    const vat = await findWebsiteVat(website, request.signal);
    logLookup("website", website, vat?.vatNumber ?? null, null);
    return reply({ websiteVat: vat });
  }
  const term = typeof body?.query === "string" ? getCompanySearchTerm(body.query) : null;
  const identifier = typeof body?.identifier === "string" ? getRegistryIdentifier(body.identifier) : null;
  if (body?.website !== undefined || Boolean(term) === Boolean(identifier)) {
    return reply({ error: "invalid_query" }, 400);
  }

  const token = process.env.OPENAPI_COMPANY_TOKEN?.trim();
  if (!token) return reply({ error: "unavailable" }, 503);

  const environment = process.env.OPENAPI_COMPANY_ENV === "sandbox" ? "sandbox" : "production";
  const origin = environment === "sandbox"
    ? "https://test.company.openapi.com"
    : "https://company.openapi.com";
  const url = new URL(identifier ? `/IT-advanced/${encodeURIComponent(identifier)}` : "/IT-search", origin);
  if (term) {
    url.searchParams.set("autocomplete", term);
    url.searchParams.set("dataEnrichment", "address");
    url.searchParams.set("limit", String(companySearchLimit));
  }

  try {
    if (identifier) {
      const snapshot = await lookupAdvancedProfile(environment, identifier, async () => {
        const records = await requestCompanyRecords(url, token, request.signal, true);
        if (!records.length) return null;
        const profile = records.length === 1 ? toProfile(records[0]) : null;
        if (!profile || (profile.vatNumber !== identifier && profile.id !== identifier)) {
          throw new Error("Openapi returned a different company");
        }
        return { profile, retrievedAt: new Date().toISOString() };
      });
      logLookup("vat", identifier, snapshot?.profile.vatNumber ?? null, snapshot?.profile.name ?? null);
      return reply(snapshot ?? { profile: null });
    }
    const records = await requestCompanyRecords(url, token, request.signal, false);
    const companies = records
      .slice(0, companySearchLimit)
      .map(toSuggestion)
      .filter((company): company is CompanySuggestion => company !== null);
    if (records.length && !companies.length) return reply({ error: "unavailable" }, 503);
    return reply({ companies });
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
