"use client";

import Image from "next/image";
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import {
  type CompanySuggestion,
  getCompanyIdentifier,
  getCompanySearchTerm,
  quoteCompanyKey,
} from "./quote-company";
import { QuoteWizard } from "./richiesta/wizard";

// Confirm the comparison panel before publishing this preview roster.
const insurers = [
  { id: "generali", name: "Generali" },
  { id: "unipol", name: "Unipol" },
  { id: "allianz", name: "Allianz" },
  { id: "reale-mutua", name: "Reale Mutua" },
  { id: "axa", name: "AXA" },
  { id: "zurich", name: "Zurich" },
  { id: "groupama", name: "Groupama Assicurazioni" },
  { id: "hdi", name: "HDI Assicurazioni" },
  { id: "vittoria", name: "Vittoria Assicurazioni" },
  { id: "sara", name: "Sara Assicurazioni" },
];

type Lookup = {
  term: string;
  status: "loading" | "ready" | "unavailable";
  companies: CompanySuggestion[];
};

const optionsId = "aziende-trovate";

export function QuoteEntry({ companySearchEnabled }: { companySearchEnabled: boolean }) {
  const [quoteError, setQuoteError] = useState("");
  const [query, setQuery] = useState("");
  const [showLookup, setShowLookup] = useState(false);
  const [lookup, setLookup] = useState<Lookup | null>(null);
  const [highlighted, setHighlighted] = useState(-1);
  const [selected, setSelected] = useState<CompanySuggestion | null>(null);
  const [wizardOpen, setWizardOpen] = useState(false);
  const companyInput = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const completedTerm = useRef<string | null>(null);
  const fieldLabel = "Ragione sociale, partita IVA o sito web";
  const term = companySearchEnabled && showLookup && !selected ? getCompanySearchTerm(query) : null;
  const visibleLookup = lookup?.term === term ? lookup : null;
  const companies = visibleLookup?.companies ?? [];
  const activeOption = companies[highlighted] ? `${optionsId}-${highlighted}` : undefined;

  useEffect(() => {
    if (!term || completedTerm.current === term) return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLookup({ term, status: "loading", companies: [] });
      try {
        const response = await fetch("/api/aziende", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query: term }),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Company search unavailable");
        const { companies }: { companies: CompanySuggestion[] } = await response.json();
        if (!controller.signal.aborted) {
          completedTerm.current = term;
          setLookup({ term, status: "ready", companies });
        }
      } catch {
        if (!controller.signal.aborted) setLookup({ term, status: "unavailable", companies: [] });
      }
    }, 1000);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, term]);

  useEffect(() => {
    if (activeOption) document.getElementById(activeOption)?.scrollIntoView({ block: "nearest" });
  }, [activeOption]);

  function openQuote(value: string | CompanySuggestion) {
    try {
      sessionStorage.setItem(quoteCompanyKey, typeof value === "string" ? value : JSON.stringify(value));
      setShowLookup(false);
      dialog.current?.showModal();
      setWizardOpen(true);
    } catch {
      setQuoteError("Il browser non permette di avviare la richiesta in questa scheda.");
      companyInput.current?.focus();
    }
  }

  function selectCompany(company: CompanySuggestion) {
    setSelected(company);
    setQuery(company.name);
    setHighlighted(-1);
    setShowLookup(false);
    setQuoteError("");
  }

  function startQuote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (selected) {
      openQuote(selected.vatNumber ? selected : `manual:${selected.id}`);
      return;
    }
    const input = companyInput.current;
    if (!input) return;

    const identifier = getCompanyIdentifier(input.value);
    const companyName = getCompanySearchTerm(input.value);
    if (!identifier && !companyName) {
      setQuoteError("Inserisci la ragione sociale, una partita IVA di 11 cifre o il sito della tua azienda.");
      input.focus();
      return;
    }
    openQuote(identifier ?? `manual:${companyName}`);
  }

  function handleLookupKey(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || selected) return;
    if (event.key === "Escape" && term) {
      event.preventDefault();
      setShowLookup(false);
      setHighlighted(-1);
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (!getCompanySearchTerm(query)) return;
      event.preventDefault();
      setShowLookup(true);
      if (companies.length) {
        setHighlighted((index) => event.key === "ArrowDown"
          ? Math.min(index + 1, companies.length - 1)
          : index <= 0 ? companies.length - 1 : index - 1);
      }
    }
    if (event.key === "Enter" && companies[highlighted]) {
      event.preventDefault();
      selectCompany(companies[highlighted]);
    }
  }

  return (
    <>
      <section className="hero shell" aria-labelledby="titolo">
        <div className="hero-copy">
          <h1 id="titolo" className="hero-title" aria-label="Assicura la tua azienda in 48 ore">
            Assicura la tua azienda <br />
            in <del className="hero-old-time" aria-hidden="true">14 giorni</del> 48h
          </h1>

          <form className="quote-composer" onSubmit={startQuote} noValidate>
            <svg className="hero-arrow hero-arrow-left" viewBox="0 0 140 90" aria-hidden="true" focusable="false">
              <path d="M6 8c6 22 20 44 46 55 24 10 52 8 78-3" />
              <path d="M112 47c7 4 13 8 19 13-8 3-15 8-21 14" />
            </svg>
            <svg className="hero-arrow hero-arrow-right" viewBox="0 0 140 90" aria-hidden="true" focusable="false">
              <path d="M6 8c6 22 20 44 46 55 24 10 52 8 78-3" />
              <path d="M112 47c7 4 13 8 19 13-8 3-15 8-21 14" />
            </svg>
            <div className="company-lookup">
              <input
                ref={companyInput}
                id="identificativo-azienda"
                type="text"
                value={query}
                placeholder={fieldLabel}
                aria-label={fieldLabel}
                role={companySearchEnabled ? "combobox" : undefined}
                aria-autocomplete={companySearchEnabled ? "list" : undefined}
                aria-expanded={companySearchEnabled ? companies.length > 0 : undefined}
                aria-controls={companies.length ? optionsId : undefined}
                aria-activedescendant={activeOption}
                autoComplete="off"
                autoCapitalize="none"
                enterKeyHint="go"
                spellCheck={false}
                required
                aria-invalid={quoteError ? true : undefined}
                aria-describedby={quoteError ? "errore-azienda" : undefined}
                onFocus={() => {
                  setShowLookup(true);
                  setHighlighted(-1);
                }}
                onBlur={() => setShowLookup(false)}
                onChange={(event) => {
                  const value = event.target.value;
                  if (getCompanySearchTerm(value) !== completedTerm.current) completedTerm.current = null;
                  setQuoteError("");
                  setSelected(null);
                  setQuery(value);
                  setShowLookup(true);
                  setHighlighted(-1);
                }}
                onKeyDown={companySearchEnabled ? handleLookupKey : undefined}
              />
              {visibleLookup && (
                <div className="company-suggestions">
                  {companies.length > 0 ? (
                    <ul id={optionsId} role="listbox" aria-label="Aziende trovate">
                      {companies.map((company, index) => (
                        <li
                          key={company.id}
                          id={`${optionsId}-${index}`}
                          role="option"
                          aria-selected={highlighted === index}
                          onMouseDown={(event) => event.preventDefault()}
                          onClick={() => selectCompany(company)}
                        >
                          <strong>{company.name}</strong>
                          {company.registeredOffice && <span>{company.registeredOffice}</span>}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p role="status">
                      {visibleLookup.status === "loading" ? "Cerco l’azienda…" :
                        visibleLookup.status === "unavailable"
                          ? "Ricerca non disponibile. Puoi continuare e inserire i dati a mano."
                          : "Nessuna azienda trovata. Puoi continuare e inserire i dati a mano."}
                    </p>
                  )}
                </div>
              )}
            </div>
            {quoteError && <p className="quote-error" id="errore-azienda" role="alert">{quoteError}</p>}
            <button className="hero-action" type="submit">
              Richiedi una quotazione <span aria-hidden="true">→</span>
            </button>
          </form>
        </div>

        <section className="insurer-bar" aria-labelledby="compagnie">
          <h2 id="compagnie">Le compagnie che confrontiamo per te</h2>
          <ul role="list">
            {insurers.map(({ id, name }) => (
              <li key={id}>
                <Image
                  src={`/compagnie/${id}.webp`}
                  alt={name}
                  width={240}
                  height={96}
                  unoptimized
                />
              </li>
            ))}
          </ul>
        </section>
      </section>
      <dialog ref={dialog} className="quote-dialog" aria-label="Richiesta di quotazione"
        onClose={() => setWizardOpen(false)}>
        <button className="quote-dialog-close" type="button" aria-label="Chiudi la richiesta"
          onClick={() => dialog.current?.close()}>
          <span aria-hidden="true">×</span>
        </button>
        {wizardOpen && <QuoteWizard lookupEnabled={companySearchEnabled} inDialog />}
      </dialog>
    </>
  );
}
