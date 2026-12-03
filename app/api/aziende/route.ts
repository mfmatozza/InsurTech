import {
  companySearchLimit,
  getCompanySearchTerm,
  getRegistryIdentifier,
  normalizeVatNumber,
  type CompanyProfile,
  type CompanySuggestion,
} from "../../quote-company";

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

function reply(body: object, status = 200) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    return reply({ error: "invalid_query" }, 400);
  }
  const body = await request.json().catch(() => null);
  const term = typeof body?.query === "string" ? getCompanySearchTerm(body.query) : null;
  const identifier = typeof body?.identifier === "string" ? getRegistryIdentifier(body.identifier) : null;
  if (Boolean(term) === Boolean(identifier)) return reply({ error: "invalid_query" }, 400);

  const token = process.env.OPENAPI_COMPANY_TOKEN?.trim();
  if (!token) return reply({ error: "unavailable" }, 503);

  const origin = process.env.OPENAPI_COMPANY_ENV === "sandbox"
    ? "https://test.company.openapi.com"
    : "https://company.openapi.com";
  const url = new URL(identifier ? `/IT-advanced/${encodeURIComponent(identifier)}` : "/IT-search", origin);
  if (term) {
    url.searchParams.set("autocomplete", term);
    url.searchParams.set("dataEnrichment", "address");
    url.searchParams.set("limit", String(companySearchLimit));
  }

  try {
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(4000)]),
    });
    if (response.status === 204 || (identifier && response.status === 404)) {
      return reply(identifier ? { profile: null } : { companies: [] });
    }
    if (!response.ok) return reply({ error: "unavailable" }, 503);

    const data: { success?: boolean; data?: (RegistryCompany | null)[] } = await response.json();
    if (data?.success !== true || !Array.isArray(data.data)) {
      return reply({ error: "unavailable" }, 503);
    }
    if (identifier) {
      if (!data.data.length) return reply({ profile: null });
      const profile = data.data.length === 1 ? toProfile(data.data[0]) : null;
      if (profile?.vatNumber === identifier || profile?.id === identifier) return reply({ profile });
      return reply({ error: "unavailable" }, 503);
    }
    const companies = data.data
      .slice(0, companySearchLimit)
      .map(toSuggestion)
      .filter((company): company is CompanySuggestion => company !== null);
    if (data.data.length && !companies.length) return reply({ error: "unavailable" }, 503);
    return reply({ companies });
  } catch {
    return reply({ error: "unavailable" }, 503);
  }
}
