export type CompanySuggestion = {
  id: string;
  name: string;
  vatNumber: string | null;
  registeredOffice: string | null;
};

export type CompanyProfile = CompanySuggestion & {
  employees: { value: number; year: number | null } | null;
  turnover: { value: number; year: number | null } | null;
};

export const quoteCompanyKey = "insurtech-quote-company";
export const companySearchLimit = 6;

export type WebsiteVat = { vatNumber: string; sourceUrl: string };

export function normalizeEmail(text: string) {
  const email = text.trim().toLowerCase();
  return /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[a-z]{2,}$/.test(email) ? email : null;
}

// Normalize Italian numbers and international numbers with a country prefix to E.164.
export function normalizePhone(text: string) {
  if (!/^[\d\s+().\/-]+$/.test(text.trim())) return null;
  const compact = text.replace(/[\s().\/-]/g, "");
  const italian = /^3\d{8,9}$|^0\d{5,10}$/;
  const national = compact.replace(/^(\+39|0039)/, "");
  if (national !== compact) return italian.test(national) ? "+39" + national : null;
  if (italian.test(compact)) return "+39" + compact;
  if (/^39(3\d{8,9})$/.test(compact)) return "+" + compact;
  if (/^\+[1-9]\d{7,14}$/.test(compact)) return compact;
  return null;
}

export function normalizeVatNumber(input: string) {
  const vat = input.replace(/\s/g, "").replace(/^IT/i, "");
  return /^\d{11}$/.test(vat) ? vat : null;
}

export function normalizeWebsite(input: string) {
  const value = input.trim();
  if (/\s/.test(value)) return null;

  try {
    const website = new URL(value.includes("://") ? value : `https://${value}`);
    const domain = /^(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+(?:[a-z]{2,63}|xn--[a-z\d-]+)\.?$/i;
    if (!["https:", "http:"].includes(website.protocol) || website.port || website.username ||
        website.password || !domain.test(website.hostname)) {
      return null;
    }
    return website.origin;
  } catch {
    return null;
  }
}

export function getCompanyIdentifier(input: string) {
  return normalizeVatNumber(input) ?? normalizeWebsite(input);
}

export function getCompanySearchTerm(input: string) {
  const term = input.trim().replace(/\s+/g, " ");
  if (term.length < 3 || term.length > 100 || !/\p{L}/u.test(term) ||
      /[@*]/.test(term) || /^(?:https?|www)(?:[.:]|$)/i.test(term) ||
      /^IT\s*\d+$/i.test(term) || getCompanyIdentifier(term)) {
    return null;
  }
  return term;
}

export function getRegistryIdentifier(value: string) {
  return normalizeVatNumber(value) ?? /^company:([a-z\d_-]{1,80})$/i.exec(value)?.[1] ?? null;
}

export function readQuoteCompany(value: string) {
  // Earlier drafts stored the original VAT number or website as a plain string.
  if (!value.startsWith("{")) return { identifier: value, company: null };

  const saved = JSON.parse(value);
  if (typeof saved?.id !== "string" || !saved.id || typeof saved.name !== "string" || !saved.name) {
    throw new Error("Invalid company selection");
  }
  const company: CompanySuggestion = {
    id: saved.id,
    name: saved.name,
    vatNumber: typeof saved.vatNumber === "string" ? normalizeVatNumber(saved.vatNumber) : null,
    registeredOffice: typeof saved.registeredOffice === "string" ? saved.registeredOffice : null,
  };
  return { identifier: company.vatNumber ?? `company:${company.id}`, company };
}
