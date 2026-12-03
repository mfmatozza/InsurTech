"use client";

import Link from "next/link";
import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from "react";
import {
  type CompanyProfile,
  type CompanySuggestion,
  getRegistryIdentifier,
  getWebsiteSearchTerm,
  normalizeVatNumber,
  normalizeWebsite,
  quoteCompanyKey,
  readQuoteCompany,
} from "../quote-company";

const emptyDetails = {
  companyName: "",
  vatNumber: "",
  website: "",
  registeredOffice: "",
  employees: "",
  turnover: "",
  firstName: "",
  lastName: "",
  email: "",
  phone: "",
};

type Details = typeof emptyDetails;
type Field = keyof Details;
type LookupTarget = { identifier: string } | { query: string };
type Source = { provider: "Openapi"; data: CompanyProfile; retrievedAt: string };
type SavedDraft = {
  identifier: string;
  details?: Partial<Details>;
  companyConfirmedAt?: string;
  source?: Source | null;
};

const thousands = new Intl.NumberFormat("it-IT", { maximumFractionDigits: 0, useGrouping: "always" });

// Stored as "1234567.5"; shown as "1.234.567,5". A trailing comma survives while typing.
function formatAmount(raw: string) {
  if (!raw) return "";
  const [whole, decimals] = raw.split(".");
  const grouped = thousands.format(Number(whole || "0"));
  return decimals === undefined ? grouped : grouped + "," + decimals;
}

function parseAmount(text: string) {
  const [whole, ...rest] = text.replace(/[^\d,]/g, "").split(",");
  const cleanWhole = whole.replace(/^0+(?=\d)/, "");
  return rest.length ? (cleanWhole || "0") + "." + rest.join("").slice(0, 2) : cleanWhole;
}

// name@domain.tld, no spaces: catches "mario@", "mario@gmail" and typos the browser lets through.
function normalizeEmail(text: string) {
  const email = text.trim().toLowerCase();
  return /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)*\.[a-z]{2,}$/.test(email) ? email : null;
}

// Italian mobile (3xx, 9–10 digits) or landline (0x, 6–11 digits), with or without +39 / 0039 / 39;
// other countries need a leading + and 8–15 digits. Returns E.164 ("+393331234567") or null.
function normalizePhone(text: string) {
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

function getDraftKey(review: boolean) {
  return review ? "insurtech-review-draft" : "insurtech-quote-draft";
}

function makeSource(company: CompanySuggestion | CompanyProfile, retrievedAt = new Date().toISOString()): Source {
  return {
    provider: "Openapi",
    retrievedAt,
    data: "employees" in company ? company : { ...company, employees: null, turnover: null },
  };
}

function initialLookup(identifier: string, website: string): LookupTarget | null {
  if (getRegistryIdentifier(identifier)) return { identifier };
  const query = getWebsiteSearchTerm(website);
  return query ? { query } : null;
}

export function QuoteWizard({ lookupEnabled, inDialog = false }: {
  lookupEnabled: boolean;
  inDialog?: boolean;
}) {
  const [identifier, setIdentifier] = useState<string | null>(null);
  const [review, setReview] = useState(false);
  const [ready, setReady] = useState(false);
  const [step, setStep] = useState<"company" | "contact">("company");
  const [details, setDetails] = useState(emptyDetails);
  const [source, setSource] = useState<Source | null>(null);
  const [companyConfirmedAt, setCompanyConfirmedAt] = useState<string | null>(null);
  const [lookup, setLookup] = useState<LookupTarget | null>(null);
  const [lookupStatus, setLookupStatus] = useState<"idle" | "loading" | "ready" | "empty" | "unavailable">("idle");
  const [candidates, setCandidates] = useState<CompanySuggestion[]>([]);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [fieldError, setFieldError] = useState<{ field: Field; message: string } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const edited = useRef(new Set<Field>());
  const Title = inDialog ? "h2" : "h1";

  useEffect(() => {
    try {
      const requestedReview = !inDialog && new URLSearchParams(window.location.search).get("tipo") === "revisione";
      setReview(requestedReview);
      const current = sessionStorage.getItem(quoteCompanyKey);
      if (!current) return;

      const entry = readQuoteCompany(current);
      setIdentifier(entry.identifier);
      const prefilled: Details = {
        ...emptyDetails,
        companyName: entry.company?.name ?? "",
        vatNumber: entry.company?.vatNumber ?? normalizeVatNumber(entry.identifier) ?? "",
        website: entry.company ? "" : normalizeWebsite(entry.identifier) ?? "",
        registeredOffice: entry.company?.registeredOffice ?? "",
      };
      if (entry.company) setSource(makeSource(entry.company));

      let draft: SavedDraft | null = null;
      const rawDraft = sessionStorage.getItem(getDraftKey(requestedReview));
      if (rawDraft) {
        try {
          draft = JSON.parse(rawDraft);
        } catch {
          setError("La bozza precedente non è disponibile in questa scheda.");
        }
      }
      if (draft?.identifier === entry.identifier && draft.details) {
        for (const field of Object.keys(emptyDetails) as Field[]) {
          const value = draft.details[field];
          if (typeof value === "string" && (value !== "" || draft.companyConfirmedAt)) {
            prefilled[field] = value;
            edited.current.add(field);
          }
        }
        if (draft.source) setSource(draft.source);
        if (draft.companyConfirmedAt) setCompanyConfirmedAt(draft.companyConfirmedAt);
      }
      setDetails(prefilled);
      if (lookupEnabled && !(draft?.identifier === entry.identifier && draft.companyConfirmedAt)) {
        const target = initialLookup(entry.identifier, prefilled.website);
        if (target) {
          setLookup(target);
          setLookupStatus("loading");
        }
      }
    } catch {
      setError("La bozza non è disponibile in questa scheda.");
    } finally {
      setReady(true);
    }
  }, [lookupEnabled, inDialog]);

  useEffect(() => {
    if (ready) heading.current?.focus({ preventScroll: false });
  }, [ready, step]);

  useEffect(() => {
    if (!lookup) return;

    const controller = new AbortController();
    async function loadCompany() {
      try {
        const response = await fetch("/api/aziende", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(lookup),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Registry lookup unavailable");
        const result: {
          companies?: CompanySuggestion[];
          profile?: CompanyProfile | null;
          retrievedAt?: string;
        } = await response.json();
        if (controller.signal.aborted) return;

        if (result.profile) {
          const profile = result.profile;
          const prefill = {
            companyName: profile.name,
            vatNumber: profile.vatNumber,
            registeredOffice: profile.registeredOffice,
            employees: profile.employees?.value.toString(),
            turnover: profile.turnover?.value.toString(),
          };
          const changed = edited.current;
          setDetails((current) => {
            const next = { ...current };
            for (const field of Object.keys(prefill) as (keyof typeof prefill)[]) {
              const value = prefill[field];
              if (value != null && !changed.has(field)) next[field] = value;
            }
            return next;
          });
          setCompanyConfirmedAt(null);
          setSource(makeSource(profile, result.retrievedAt));
          setLookupStatus("ready");
        } else {
          const companies = result.companies ?? [];
          setCandidates(companies);
          setLookupStatus(companies.length ? "ready" : "empty");
        }
      } catch {
        if (!controller.signal.aborted) setLookupStatus("unavailable");
      }
    }
    void loadCompany();
    return () => controller.abort();
  }, [lookup]);

  function beginLookup(target: LookupTarget) {
    setLookup(target);
    setCandidates([]);
    setLookupStatus("loading");
    setCompanyConfirmedAt(null);
    setError("");
  }

  function selectCandidate(company: CompanySuggestion) {
    for (const field of ["companyName", "vatNumber", "registeredOffice", "employees", "turnover"] as const) {
      edited.current.delete(field);
    }
    setDetails((current) => ({
      ...current,
      companyName: company.name,
      vatNumber: company.vatNumber ?? "",
      registeredOffice: company.registeredOffice ?? "",
      employees: "",
      turnover: "",
    }));
    setSource(makeSource(company));
    const match = company.vatNumber ?? "company:" + company.id;
    if (getRegistryIdentifier(match)) beginLookup({ identifier: match });
    else setCandidates([]);
  }

  // Custom replacement for the browser's validation bubble: first invalid field gets a styled hint.
  function showInvalidField(form: HTMLFormElement) {
    const input = form.querySelector<HTMLInputElement>("input:invalid");
    if (!input) return false;
    const message = input.validity.valueMissing ? "Compila questo campo."
      : input.validity.typeMismatch ? "Inserisci un indirizzo email valido."
      : "Controlla il valore inserito.";
    setFieldError({ field: input.name as Field, message });
    input.focus();
    return true;
  }

  function fieldProps(field: Field) {
    const invalid = fieldError?.field === field;
    return {
      name: field,
      value: details[field],
      onChange: (event: ChangeEvent<HTMLInputElement>) => update(field, event.target.value),
      "aria-invalid": invalid || undefined,
    };
  }

  function hint(field: Field) {
    return fieldError?.field === field && (
      <span className="field-hint" role="alert">{fieldError.message}</span>
    );
  }

  function update(field: Field, value: string) {
    edited.current.add(field);
    setFieldError(null);
    if (field === "vatNumber" || (field === "website" && lookup && "query" in lookup)) {
      setLookup(null);
      setLookupStatus("idle");
      setCandidates([]);
    }
    if (field === "vatNumber" && source &&
        normalizeVatNumber(value) !== source.data.vatNumber) {
      setSource(null);
      setDetails((current) => ({
        ...current,
        vatNumber: value,
        registeredOffice: "",
        employees: "",
        turnover: "",
      }));
    } else {
      setDetails((current) => ({ ...current, [field]: value }));
    }
    if (field !== "firstName" && field !== "lastName" && field !== "email" && field !== "phone") {
      setCompanyConfirmedAt(null);
    }
    setStatus("");
    setError("");
  }

  function confirmCompany(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lookupStatus === "loading" || showInvalidField(event.currentTarget)) return;
    const companyName = details.companyName.trim();
    const enteredVat = details.vatNumber.trim();
    const enteredWebsite = details.website.trim();
    const vatNumber = normalizeVatNumber(enteredVat);
    const website = normalizeWebsite(enteredWebsite);

    if (!companyName) return setError("Inserisci la ragione sociale.");
    if (enteredVat && !vatNumber) return setError("La partita IVA deve avere 11 cifre.");
    if (enteredWebsite && !website) return setError("Inserisci un indirizzo web valido.");
    if (!vatNumber && !website && !identifier?.startsWith("company:")) {
      return setError("Inserisci la partita IVA o il sito web dell’azienda.");
    }
    setDetails((current) => ({
      ...current,
      companyName,
      vatNumber: vatNumber ?? "",
      website: website ?? "",
      registeredOffice: current.registeredOffice.trim(),
    }));
    setCompanyConfirmedAt(new Date().toISOString());
    setError("");
    setStep("contact");
  }

  function saveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!identifier || !companyConfirmedAt || showInvalidField(event.currentTarget)) return;
    const contacts = {
      firstName: details.firstName.trim(),
      lastName: details.lastName.trim(),
      email: details.email.trim(),
      phone: details.phone.trim(),
    };
    if (Object.values(contacts).some((value) => !value)) return setError("Completa tutti i recapiti.");
    const form = event.currentTarget;
    const flag = (field: Field, message: string) => {
      setFieldError({ field, message });
      (form.elements.namedItem(field) as HTMLInputElement | null)?.focus();
    };
    const email = normalizeEmail(contacts.email);
    if (!email) return flag("email", "Inserisci un’email completa, ad esempio nome@azienda.it.");
    const phone = normalizePhone(contacts.phone);
    if (!phone) return flag("phone", "Inserisci un numero valido, ad esempio 333 123 4567 o +39 333 123 4567.");
    contacts.email = email;
    contacts.phone = phone;
    try {
      sessionStorage.setItem(getDraftKey(review), JSON.stringify({
        identifier,
        details: { ...details, ...contacts },
        companyConfirmedAt,
        source,
      }));
      setError("");
      setStatus("Bozza salvata in questa scheda.");
    } catch {
      setError("Il browser non permette di salvare la bozza.");
    }
  }

  const currentVat = normalizeVatNumber(details.vatNumber);
  const canLookUpVat = lookupEnabled && currentVat && lookupStatus !== "loading" &&
    (currentVat !== source?.data.vatNumber || lookupStatus === "unavailable");
  const employeeFact = source?.data.employees;
  const turnoverFact = source?.data.turnover;
  const employeesYear = employeeFact?.value.toString() === details.employees ? employeeFact?.year : null;
  const turnoverYear = turnoverFact?.value.toString() === details.turnover ? turnoverFact?.year : null;

  return (
    <div className="quote-wizard">
      {!ready && <p role="status">Apertura della richiesta…</p>}
      {ready && identifier && (
        <ol className="quote-steps" aria-label="Passaggi della richiesta" role="list">
          <li aria-current={step === "company" ? "step" : undefined}>1. Azienda</li>
          <li aria-current={step === "contact" ? "step" : undefined}>2. Recapiti</li>
        </ol>
      )}
      {ready && identifier && step === "company" && (
        <form onSubmit={confirmCompany} noValidate>
          <Title ref={heading} tabIndex={-1}>{review ? "Rivedi le tue polizze" : "Verifica i dati dell’azienda"}</Title>
          {lookupStatus === "loading" && <p className="quote-wizard-note" role="status">Cerchiamo i dati aziendali…</p>}
          {lookupStatus === "unavailable" && (
            <p className="quote-wizard-note" role="status">La ricerca è indisponibile. Puoi compilare i dati che conosci.</p>
          )}
          {lookupStatus === "empty" && (
            <p className="quote-wizard-note" role="status">Ricerca senza risultati. Puoi compilare i dati che conosci.</p>
          )}
          {source && lookupStatus !== "loading" && (
            <p className="quote-wizard-note">Controlla i dati precompilati da Openapi e correggili, se necessario.</p>
          )}
          {candidates.length > 0 && (
            <div className="quote-matches">
              <p>Aziende con un nome simile al dominio</p>
              <ul role="list">
                {candidates.map((company) => (
                  <li key={company.id}>
                    <button type="button" onClick={() => selectCandidate(company)}>
                      <strong>{company.name}</strong>
                      {company.registeredOffice && <span>{company.registeredOffice}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <label>
            <span>Ragione sociale<span className="required-mark" aria-hidden="true">*</span></span>
            <input type="text" autoComplete="organization" {...fieldProps("companyName")} required />
            {hint("companyName")}
          </label>
          <div className="quote-field-row">
            <label>
              Partita IVA
              <input type="text" inputMode="numeric" {...fieldProps("vatNumber")} />
            </label>
            <label>
              Sito web
              <input type="text" inputMode="url" autoComplete="url" {...fieldProps("website")} />
            </label>
          </div>
          {canLookUpVat && (
            <button className="quote-back" type="button" onClick={() => {
              for (const field of ["companyName", "registeredOffice", "employees", "turnover"] as const) {
                edited.current.delete(field);
              }
              beginLookup({ identifier: currentVat });
            }}>
              Cerca per partita IVA
            </button>
          )}
          <label>
            Sede legale
            <input type="text" {...fieldProps("registeredOffice")} />
          </label>
          <div className="quote-field-row">
            <label>
              <span className="label-line">
                Dipendenti
                {employeesYear && <span className="quote-wizard-note">Bilancio {employeesYear}</span>}
              </span>
              <input type="number" min="0" step="1" {...fieldProps("employees")} />
              {hint("employees")}
            </label>
            <label>
              <span className="label-line">
                Fatturato annuo (€)
                {turnoverYear && <span className="quote-wizard-note">Bilancio {turnoverYear}</span>}
              </span>
              <input type="text" inputMode="decimal" {...fieldProps("turnover")}
                value={formatAmount(details.turnover)}
                onChange={(event) => {
                  const input = event.target;
                  // Keep the caret after the same digit once dots are re-inserted.
                  const typedBefore = input.value.slice(0, input.selectionStart ?? input.value.length)
                    .replace(/[^\d,]/g, "").length;
                  const raw = parseAmount(input.value);
                  update("turnover", raw);
                  requestAnimationFrame(() => {
                    const shown = formatAmount(raw);
                    let caret = 0;
                    for (let seen = 0; caret < shown.length && seen < typedBefore; caret++) {
                      if (/[\d,]/.test(shown[caret])) seen++;
                    }
                    input.setSelectionRange(caret, caret);
                  });
                }} />
              {hint("turnover")}
            </label>
          </div>
          {error && <p className="quote-error" role="alert">{error}</p>}
          <button className="hero-action" type="submit" disabled={lookupStatus === "loading"}>
            Conferma i dati e continua
          </button>
          <p className="required-key"><span aria-hidden="true">*</span> Campo obbligatorio</p>
        </form>
      )}
      {ready && identifier && step === "contact" && (
        <form onSubmit={saveDraft} noValidate>
          <Title ref={heading} tabIndex={-1}>I tuoi recapiti</Title>
          <div className="quote-field-row">
            <label>
              <span>Nome<span className="required-mark" aria-hidden="true">*</span></span>
              <input type="text" autoComplete="given-name" {...fieldProps("firstName")} required />
              {hint("firstName")}
            </label>
            <label>
              <span>Cognome<span className="required-mark" aria-hidden="true">*</span></span>
              <input type="text" autoComplete="family-name" {...fieldProps("lastName")} required />
              {hint("lastName")}
            </label>
          </div>
          <label>
            <span>Email<span className="required-mark" aria-hidden="true">*</span></span>
            <input type="email" autoComplete="email" {...fieldProps("email")} required />
            {hint("email")}
          </label>
          <label>
            <span>Cellulare<span className="required-mark" aria-hidden="true">*</span></span>
            <input type="tel" autoComplete="tel" {...fieldProps("phone")} required />
            {hint("phone")}
          </label>
          {error && <p className="quote-error" role="alert">{error}</p>}
          <div className="quote-wizard-actions">
            <button className="hero-action" type="submit">Salva bozza</button>
            <button className="quote-back" type="button" onClick={() => {
              setStatus("");
              setError("");
              setStep("company");
            }}>
              Indietro
            </button>
          </div>
          {status && <p role="status">{status}</p>}
          <p className="required-key"><span aria-hidden="true">*</span> Campo obbligatorio</p>
        </form>
      )}
      {ready && !identifier && (
        <>
          <Title tabIndex={-1}>Richiedi una quotazione</Title>
          <Link href="/#identificativo-azienda">Inserisci partita IVA o sito web</Link>
          {error && <p className="quote-error" role="alert">{error}</p>}
        </>
      )}
    </div>
  );
}
