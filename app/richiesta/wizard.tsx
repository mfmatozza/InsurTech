"use client";

import Link from "next/link";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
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
  const heading = useRef<HTMLHeadingElement>(null);
  const edited = useRef(new Set<Field>());
  const financialId = useId();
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

  function update(field: Field, value: string) {
    edited.current.add(field);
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
    if (lookupStatus === "loading") return;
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
    if (!identifier || !companyConfirmedAt) return;
    const contacts = {
      firstName: details.firstName.trim(),
      lastName: details.lastName.trim(),
      email: details.email.trim(),
      phone: details.phone.trim(),
    };
    if (Object.values(contacts).some((value) => !value)) return setError("Completa tutti i recapiti.");
    if (!/^\+?[\d ().-]+$/.test(contacts.phone) || contacts.phone.replace(/\D/g, "").length < 6) {
      return setError("Inserisci un numero di cellulare valido.");
    }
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
        <form onSubmit={confirmCompany}>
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
            Ragione sociale
            <input type="text" autoComplete="organization" value={details.companyName}
              onChange={(event) => update("companyName", event.target.value)} required />
          </label>
          <div className="quote-field-row">
            <label>
              Partita IVA
              <input type="text" inputMode="numeric" value={details.vatNumber}
                onChange={(event) => update("vatNumber", event.target.value)} />
            </label>
            <label>
              Sito web
              <input type="text" inputMode="url" autoComplete="url" value={details.website}
                onChange={(event) => update("website", event.target.value)} />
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
            <input type="text" value={details.registeredOffice}
              onChange={(event) => update("registeredOffice", event.target.value)} />
          </label>
          <div className="quote-field-row">
            <div>
              <label>
                Dipendenti
                <input type="number" min="0" step="1" value={details.employees}
                  aria-describedby={employeesYear ? financialId + "-employees" : undefined}
                  onChange={(event) => update("employees", event.target.value)} />
              </label>
              {employeesYear && <span id={financialId + "-employees"} className="quote-wizard-note">Bilancio {employeesYear}</span>}
            </div>
            <div>
              <label>
                Fatturato annuo (€)
                <input type="number" min="0" step="0.01" value={details.turnover}
                  aria-describedby={turnoverYear ? financialId + "-turnover" : undefined}
                  onChange={(event) => update("turnover", event.target.value)} />
              </label>
              {turnoverYear && <span id={financialId + "-turnover"} className="quote-wizard-note">Bilancio {turnoverYear}</span>}
            </div>
          </div>
          {error && <p className="quote-error" role="alert">{error}</p>}
          <button className="hero-action" type="submit" disabled={lookupStatus === "loading"}>
            Conferma i dati e continua
          </button>
        </form>
      )}
      {ready && identifier && step === "contact" && (
        <form onSubmit={saveDraft}>
          <Title ref={heading} tabIndex={-1}>I tuoi recapiti</Title>
          <div className="quote-field-row">
            <label>
              Nome
              <input type="text" autoComplete="given-name" value={details.firstName}
                onChange={(event) => update("firstName", event.target.value)} required />
            </label>
            <label>
              Cognome
              <input type="text" autoComplete="family-name" value={details.lastName}
                onChange={(event) => update("lastName", event.target.value)} required />
            </label>
          </div>
          <label>
            Email
            <input type="email" autoComplete="email" value={details.email}
              onChange={(event) => update("email", event.target.value)} required />
          </label>
          <label>
            Cellulare
            <input type="tel" autoComplete="tel" value={details.phone}
              onChange={(event) => update("phone", event.target.value)} required />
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
