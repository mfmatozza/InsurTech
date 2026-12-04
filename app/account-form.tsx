"use client";

import { type FormEvent, useId, useState } from "react";

type Mode = "signup" | "login" | "forgot" | "reset";

const errors: Record<string, string> = {
  exists: "Hai già un account con questa email, ma la password non corrisponde. Controllala o scegli «Password dimenticata?».",
  wrong_credentials: "Email o password non corretti. Controlla e riprova.",
  too_many: "Troppi tentativi. Attendi qualche minuto e riprova.",
  expired: "Il link per reimpostare la password è scaduto o già usato. Chiedine uno nuovo.",
  email_unavailable: "Il recupero della password via email non è ancora attivo. Contatta il tuo consulente.",
  invalid: "Controlla i dati inseriti.",
  unavailable: "Il servizio non è disponibile in questo momento. Riprova tra poco.",
  offline: "Connessione assente. Controlla internet e riprova.",
};

// Sign up, sign in, forgotten password and reset in one form. On success the browser goes to the assistant.
export function AccountForm({ email: initialEmail = "", firstName, lastName, requestId, resetToken, initialMode = "signup" }: {
  email?: string;
  firstName?: string;
  lastName?: string;
  requestId?: string;
  resetToken?: string;
  initialMode?: Mode;
}) {
  const [mode, setMode] = useState<Mode>(resetToken ? "reset" : initialMode);
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const passwordHelp = useId();

  function switchMode(next: Mode, message = "") {
    setMode(next);
    setError(message);
    setNotice("");
    setPassword("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const invalid = form.querySelector<HTMLInputElement>("input:invalid");
    if (invalid) {
      setError(invalid.type === "email" ? "Inserisci un’email completa, ad esempio nome@azienda.it."
        : invalid.validity.tooShort ? "La password deve avere almeno 8 caratteri."
        : "Compila tutti i campi.");
      invalid.focus();
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const call = async (body: object) => {
        const response = await fetch("/api/account", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        const result: { error?: string } = await response.json().catch(() => ({}));
        return { ok: response.ok, error: result.error };
      };
      let result = await call(mode === "reset" ? { action: "reset", token: resetToken, password }
        : mode === "forgot" ? { action: "forgot", email }
        : { action: mode, email, password, firstName, lastName, requestId });
      // Already registered: sign in with the password just typed instead of asking for it again.
      if (result.error === "exists") {
        setMode("login");
        result = await call({ action: "login", email, password, requestId });
        if (result.error === "wrong_credentials") result.error = "exists";
      }
      if (result.ok) {
        if (mode === "forgot") {
          setNotice("Se l’email è registrata, riceverai a breve un link per scegliere una nuova password. Controlla anche la posta indesiderata.");
          return;
        }
        window.location.assign("/assistente");
        return;
      }
      setError(errors[result.error ?? ""] ?? errors.unavailable);
    } catch {
      setError(errors.offline);
    } finally {
      setBusy(false);
    }
  }

  const askingPassword = mode !== "forgot";
  const newPassword = mode === "signup" || mode === "reset";
  const action = {
    signup: busy ? "Creazione dell’account…" : "Crea l’account e continua",
    login: busy ? "Accesso in corso…" : "Accedi e continua",
    forgot: busy ? "Invio in corso…" : "Inviami il link",
    reset: busy ? "Salvataggio…" : "Salva la nuova password",
  }[mode];

  return (
    <form className="account-form" onSubmit={submit} noValidate>
      {(mode === "signup" || mode === "login") && (
        <div className="account-tabs" role="tablist" aria-label="Tipo di accesso">
          <button type="button" role="tab" aria-selected={mode === "signup"} onClick={() => switchMode("signup")}>
            Primo accesso
          </button>
          <button type="button" role="tab" aria-selected={mode === "login"} onClick={() => switchMode("login")}>
            Ho già un account
          </button>
        </div>
      )}
      {mode === "forgot" && <p className="quote-wizard-note">Ti mandiamo un link per scegliere una nuova password.</p>}
      {mode === "reset" && <p className="quote-wizard-note">Scegli una nuova password per il tuo account.</p>}

      {mode !== "reset" && (
        <label>
          Email
          <input type="email" name="email" autoComplete="email" value={email} maxLength={254} required
            readOnly={busy} onChange={(event) => setEmail(event.target.value)} />
        </label>
      )}
      {askingPassword && (
        <label>
          {newPassword ? "Scegli una password" : "Password"}
          <span className="password-field">
            <input type={showPassword ? "text" : "password"} name="password" value={password} required
              minLength={newPassword ? 8 : undefined} maxLength={200} readOnly={busy}
              autoComplete={newPassword ? "new-password" : "current-password"}
              aria-describedby={newPassword ? passwordHelp : undefined}
              onChange={(event) => setPassword(event.target.value)} />
            <button type="button" className="password-eye" onClick={() => setShowPassword(!showPassword)}
              aria-label={showPassword ? "Nascondi la password" : "Mostra la password"} aria-pressed={showPassword}>
              <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                {showPassword ? (
                  <>
                    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
                    <circle cx="12" cy="12" r="3" />
                  </>
                ) : (
                  <path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.8 8.4 2 12 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2" />
                )}
              </svg>
            </button>
          </span>
          {newPassword && <span id={passwordHelp} className="quote-wizard-note">Almeno 8 caratteri.</span>}
        </label>
      )}

      {error && <p className="quote-error" role="alert">{error}</p>}
      {notice && <p className="account-notice" role="status">{notice}</p>}
      <button className="hero-action" type="submit" disabled={busy}>{action}</button>

      {mode === "login" && (
        <button type="button" className="quote-back" onClick={() => switchMode("forgot")}>Password dimenticata?</button>
      )}
      {(mode === "forgot" || mode === "reset") && (
        <button type="button" className="quote-back" onClick={() => switchMode("login")}>Torna all’accesso</button>
      )}
    </form>
  );
}
