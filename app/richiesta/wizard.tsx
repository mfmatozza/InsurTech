"use client";

import Link from "next/link";
import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from "react";
import {
  type CompanyProfile,
  type CompanySuggestion,
  type WebsiteVat,
  normalizeEmail,
  normalizePhone,
  normalizeVatNumber,
  normalizeWebsite,
  quoteCompanyKey,
  readQuoteCompany,
} from "../quote-company";
import { AccountForm } from "../account-form";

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
type LookupTarget = { identifier: string } | { website: string };
type Source = { provider: "Openapi"; data: CompanyProfile; retrievedAt: string };
type WebsiteSource = WebsiteVat & { retrievedAt: string };
type WebsiteCheck = { status: "loading" | "empty" | "unavailable" } |
  { status: "found"; source: WebsiteSource };
type SavedDraft = {
  identifier: string;
  requestId?: string;
  details?: Partial<Details>;
  companyConfirmedAt?: string;
  source?: Source | null;
  websiteSource?: WebsiteSource | null;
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

export function QuoteWizard({ lookupEnabled, inDialog = false }: {
  lookupEnabled: boolean;
  inDialog?: boolean;
}) {
  const [identifier, setIdentifier] = useState<string | null>(null);
  const [review, setReview] = useState(false);
  const [ready, setReady] = useState(false);
  const [step, setStep] = useState<"company" | "contact" | "account">("company");
  const [details, setDetails] = useState(emptyDetails);
  const [source, setSource] = useState<Source | null>(null);
  const [websiteSource, setWebsiteSource] = useState<WebsiteSource | null>(null);
  const [websiteCheck, setWebsiteCheck] = useState<WebsiteCheck | null>(null);
  const [companyConfirmedAt, setCompanyConfirmedAt] = useState<string | null>(null);
  const [lookup, setLookup] = useState<LookupTarget | null>(null);
  const [lookupStatus, setLookupStatus] = useState<"idle" | "prefilling" | "loading" | "ready" | "empty" | "unavailable">("idle");
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [fieldError, setFieldError] = useState<{ field: Field; message: string } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const edited = useRef(new Set<Field>());
  const activeLookup = useRef<AbortController | null>(null);
  const submission = useRef<{ id: string; details: string } | null>(null);
  const websiteStatus = websiteCheck?.status;
  const preparingCompany = lookupStatus === "prefilling";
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
          setError("Non siamo riusciti a recuperare i dati salvati.");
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
        if (draft.websiteSource) setWebsiteSource(draft.websiteSource);
        if (draft.companyConfirmedAt) setCompanyConfirmedAt(draft.companyConfirmedAt);
        if (typeof draft.requestId === "string") {
          submission.current = { id: draft.requestId, details: JSON.stringify(prefilled) };
        }
      }
      setDetails(prefilled);
      if (!(draft?.identifier === entry.identifier && draft.companyConfirmedAt)) {
        const target = lookupEnabled && prefilled.vatNumber
          ? { identifier: prefilled.vatNumber }
          : prefilled.website && !prefilled.vatNumber ? { website: prefilled.website } : null;
        if (target) {
          setLookup(target);
          if ("website" in target) setWebsiteCheck({ status: "loading" });
          else setLookupStatus("prefilling");
        }
      }
    } catch {
      setError("Non siamo riusciti ad aprire la richiesta. Riprova.");
    } finally {
      setReady(true);
    }
  }, [lookupEnabled, inDialog]);

  useEffect(() => {
    if (ready) heading.current?.focus({ preventScroll: false });
  }, [ready, step, websiteStatus, preparingCompany]);

  useEffect(() => {
    if (!lookup) return;

    const controller = new AbortController();
    const target = lookup;
    activeLookup.current = controller;
    function showUnavailable() {
      if ("website" in target) setWebsiteCheck({ status: "unavailable" });
      else setLookupStatus("unavailable");
    }

    const timeout = window.setTimeout(() => {
      if (controller.signal.aborted) return;
      controller.abort();
      showUnavailable();
    }, 10000);

    async function request(target: LookupTarget) {
      const response = await fetch("/api/aziende", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(target),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error("Company lookup unavailable");
      const result: {
        websiteVat?: WebsiteVat | null;
        profile?: CompanyProfile | null;
        retrievedAt?: string;
      } = await response.json();
      controller.signal.throwIfAborted();
      return result;
    }

    async function loadCompany() {
      try {
        if ("website" in target) {
          const { websiteVat } = await request(target);
          setWebsiteCheck(websiteVat
            ? { status: "found", source: { ...websiteVat, retrievedAt: new Date().toISOString() } }
            : { status: "empty" });
          return;
        }
        const result = await request(target);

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
          setLookupStatus("empty");
        }
      } catch {
        if (!controller.signal.aborted) showUnavailable();
      } finally {
        window.clearTimeout(timeout);
      }
    }
    void loadCompany();
    return () => {
      window.clearTimeout(timeout);
      controller.abort();
      activeLookup.current = null;
    };
  }, [lookup]);

  function beginLookup(vatNumber: string, mode: "prefilling" | "loading") {
    setLookup({ identifier: vatNumber });
    setLookupStatus(mode);
    setCompanyConfirmedAt(null);
    setError("");
  }

  function stopLookup() {
    activeLookup.current?.abort();
    setLookup(null);
    setLookupStatus("idle");
  }

  function continueFromWebsite(confirmed?: WebsiteSource) {
    stopLookup();
    setWebsiteCheck(null);
    if (!confirmed) return;

    setWebsiteSource(confirmed);
    setDetails((current) => ({ ...current, vatNumber: confirmed.vatNumber }));
    if (lookupEnabled) beginLookup(confirmed.vatNumber, "prefilling");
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
    if (field === "vatNumber") stopLookup();
    if (field === "vatNumber" && source &&
        normalizeVatNumber(value) !== source.data.vatNumber) {
      setSource(null);
      setDetails((current) => ({
        ...current,
        vatNumber: value,
        companyName: edited.current.has("companyName") ? current.companyName : "",
        registeredOffice: edited.current.has("registeredOffice") ? current.registeredOffice : "",
        employees: edited.current.has("employees") ? current.employees : "",
        turnover: edited.current.has("turnover") ? current.turnover : "",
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
    if (showInvalidField(event.currentTarget)) return;
    const companyName = details.companyName.trim();
    const enteredVat = details.vatNumber.trim();
    const enteredWebsite = details.website.trim();
    const vatNumber = normalizeVatNumber(enteredVat);
    const website = normalizeWebsite(enteredWebsite);

    if (!companyName) return setError("Inserisci la ragione sociale.");
    if (enteredVat && !vatNumber) return setError("La partita IVA deve avere 11 cifre.");
    if (enteredWebsite && !website) return setError("Inserisci un indirizzo web valido.");
    if (Number(details.turnover) > 1e12) {
      setFieldError({ field: "turnover", message: "Controlla il fatturato inserito." });
      (event.currentTarget.elements.namedItem("turnover") as HTMLInputElement | null)?.focus();
      return;
    }
    if (lookupStatus === "loading") stopLookup();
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

  async function saveDraft(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving || !identifier || !companyConfirmedAt || showInvalidField(event.currentTarget)) return;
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
    setSaving(true);
    setError("");
    setStatus("");
    try {
      const savedDetails = { ...details, ...contacts };
      const serializedDetails = JSON.stringify(savedDetails);
      if (submission.current?.details !== serializedDetails) {
        submission.current = { id: crypto.randomUUID(), details: serializedDetails };
      }
      const id = submission.current.id;

      try {
        sessionStorage.setItem(getDraftKey(review), JSON.stringify({
          identifier,
          requestId: id,
          details: savedDetails,
          companyConfirmedAt,
          source,
          websiteSource,
        }));
      } catch {
        // The server can still save the request when browser storage is unavailable.
      }

      const response = await fetch("/api/richieste", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, kind: review ? "review" : "quote", details: savedDetails }),
      });
      if (response.status === 409) submission.current = null;
      if (!response.ok) throw new Error("Quote request save failed");
      setDetails(savedDetails);

      // Already signed in on this browser: attach the request and go straight to the assistant.
      const session = await fetch("/api/account").then((r) => r.json()).catch(() => null);
      if (session?.user) {
        await fetch("/api/account", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "claim", requestId: id }),
        });
        window.location.assign("/assistente");
        return;
      }
      setStep("account");
    } catch {
      setError("Non siamo riusciti a salvare i dati. Riprova.");
    } finally {
      setSaving(false);
    }
  }

  const currentVat = normalizeVatNumber(details.vatNumber);
  const companyTitle = review ? "Rivedi le tue polizze"
    : source || websiteSource?.vatNumber === currentVat ? "Verifica i dati dell’azienda" : "Dati dell’azienda";
  const canLookUpVat = lookupEnabled && currentVat && lookupStatus !== "loading" &&
    (currentVat !== source?.data.vatNumber || lookupStatus === "unavailable");
  const employeeFact = source?.data.employees;
  const turnoverFact = source?.data.turnover;
  const employeesYear = employeeFact?.value.toString() === details.employees ? employeeFact?.year : null;
  const turnoverYear = turnoverFact?.value.toString() === details.turnover ? turnoverFact?.year : null;

  if (ready && (websiteStatus === "loading" || preparingCompany)) {
    const checkingWebsite = websiteStatus === "loading";
    return (
      <div className="quote-wizard">
        <div className="quote-site-check">
          <Title ref={heading} tabIndex={-1}>
            {checkingWebsite ? "Analizziamo il sito" : "Recuperiamo i dati aziendali"}
          </Title>
          <div className="quote-site-search" role="status">
            <span className="quote-site-wave" aria-hidden="true">
              {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((dot) => <span key={dot} />)}
            </span>
            {checkingWebsite
              ? <p>Cerchiamo la partita IVA nelle pagine pubbliche di <strong>{new URL(details.website).hostname}</strong>.</p>
              : <p>Cerchiamo ragione sociale, sede legale, dipendenti e fatturato.</p>}
          </div>
          <button className="quote-back" type="button" onClick={checkingWebsite ? () => continueFromWebsite() : stopLookup}>
            Inserisci i dati a mano
          </button>
        </div>
      </div>
    );
  }

  if (ready && websiteCheck) {
    return (
      <div className="quote-wizard">
        <div className="quote-site-check">
          {websiteCheck.status === "found" ? (
            <>
              <Title ref={heading} tabIndex={-1}>È la tua partita IVA?</Title>
              <div className="quote-site-result">
                <p className="quote-site-vat">{websiteCheck.source.vatNumber}</p>
                <p className="quote-wizard-note">
                  Trovata su <a href={websiteCheck.source.sourceUrl} target="_blank" rel="noreferrer">
                    {new URL(websiteCheck.source.sourceUrl).hostname}
                  </a>
                </p>
              </div>
              <div className="quote-site-actions">
                <button className="hero-action" type="button" onClick={() => continueFromWebsite(websiteCheck.source)}>
                  Conferma la partita IVA
                </button>
                <button className="quote-back" type="button" onClick={() => continueFromWebsite()}>
                  Inserisci un’altra partita IVA
                </button>
              </div>
            </>
          ) : (
            <>
              <Title ref={heading} tabIndex={-1}>
                {websiteCheck.status === "empty" ? "Partita IVA non trovata" : "Sito non verificabile"}
              </Title>
              <p>Puoi continuare inserendo i dati della tua azienda a mano.</p>
              <button className="hero-action" type="button" onClick={() => continueFromWebsite()}>
                Continua
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="quote-wizard">
      {!ready && <p role="status">Apertura della richiesta…</p>}
      {ready && identifier && (
        <ol className="quote-steps" aria-label="Passaggi della richiesta" role="list">
          <li aria-current={step === "company" ? "step" : undefined}>1. Azienda</li>
          <li aria-current={step === "contact" ? "step" : undefined}>2. Recapiti</li>
          <li aria-current={step === "account" ? "step" : undefined}>3. Accesso</li>
        </ol>
      )}
      {ready && identifier && step === "company" && (
        <form onSubmit={confirmCompany} noValidate>
          <Title ref={heading} tabIndex={-1}>{companyTitle}</Title>
          {lookupStatus === "loading" && (
            <p className="quote-wizard-note" role="status">Cerchiamo i dati aziendali. Puoi già compilare il modulo.</p>
          )}
          {lookupStatus === "unavailable" && (
            <p className="quote-wizard-note" role="status">Non siamo riusciti a recuperare i dati. Puoi compilarli a mano.</p>
          )}
          {lookupStatus === "empty" && (
            <p className="quote-wizard-note" role="status">Non abbiamo trovato i dati aziendali. Puoi compilarli a mano.</p>
          )}
          <label>
            <span>Ragione sociale<span className="required-mark" aria-hidden="true">*</span></span>
            <input type="text" autoComplete="organization" {...fieldProps("companyName")} maxLength={250} required />
            {hint("companyName")}
          </label>
          <div className="quote-field-row">
            <label>
              Partita IVA
              <input type="text" inputMode="numeric" {...fieldProps("vatNumber")} maxLength={24} />
            </label>
            <label>
              Sito web
              <input type="text" inputMode="url" autoComplete="url" {...fieldProps("website")} maxLength={2048} />
            </label>
          </div>
          {canLookUpVat && (
            <button className="quote-back" type="button" onClick={() => {
              for (const field of ["companyName", "registeredOffice", "employees", "turnover"] as const) {
                edited.current.delete(field);
              }
              beginLookup(currentVat, "loading");
            }}>
              Cerca per partita IVA
            </button>
          )}
          <label>
            Sede legale
            <input type="text" {...fieldProps("registeredOffice")} maxLength={300} />
          </label>
          <div className="quote-field-row">
            <label>
              <span className="label-line">
                Dipendenti
                {employeesYear && <span className="quote-wizard-note">Bilancio {employeesYear}</span>}
              </span>
              <input type="number" min="0" max={Number.MAX_SAFE_INTEGER} step="1" {...fieldProps("employees")} />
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
          <button className="hero-action" type="submit">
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
              <input type="text" autoComplete="given-name" {...fieldProps("firstName")} maxLength={100} readOnly={saving} required />
              {hint("firstName")}
            </label>
            <label>
              <span>Cognome<span className="required-mark" aria-hidden="true">*</span></span>
              <input type="text" autoComplete="family-name" {...fieldProps("lastName")} maxLength={100} readOnly={saving} required />
              {hint("lastName")}
            </label>
          </div>
          <label>
            <span>Email<span className="required-mark" aria-hidden="true">*</span></span>
            <input type="email" autoComplete="email" {...fieldProps("email")}
              maxLength={254} readOnly={saving} required />
            {hint("email")}
          </label>
          <label>
            <span>Cellulare<span className="required-mark" aria-hidden="true">*</span></span>
            <input type="tel" autoComplete="tel" {...fieldProps("phone")} maxLength={40} readOnly={saving} required />
            {hint("phone")}
          </label>
          {error && <p className="quote-error" role="alert">{error}</p>}
          <div className="quote-wizard-actions">
            <button className="hero-action" type="submit" disabled={saving}>{saving ? "Salvataggio…" : "Continua"}</button>
            <button className="quote-back" type="button" disabled={saving} onClick={() => {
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
      {ready && identifier && step === "account" && (
        <div className="account-step">
          <Title ref={heading} tabIndex={-1}>Il tuo accesso</Title>
          <p className="quote-wizard-note">Abbiamo salvato i tuoi dati. Crea un accesso per seguire la richiesta e caricare le polizze.</p>
          <AccountForm email={details.email} firstName={details.firstName} lastName={details.lastName}
            requestId={submission.current?.id} />
          <button className="quote-back" type="button" onClick={() => setStep("contact")}>Indietro</button>
        </div>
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
