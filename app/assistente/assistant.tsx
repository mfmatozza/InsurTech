"use client";

import Link from "next/link";
import { type CSSProperties, type FormEvent, useEffect, useRef, useState } from "react";
import { type TopicId, topics } from "./replies";

type Message = { id: string; role: "user" | "assistant"; body: string };
type Conversation = { id: string; topic: TopicId; messages: Message[] };
type StoredDocument = { id: string; name: string; size: number };
type ConversationSummary = { id: string; topic: TopicId; createdAt: string };
type Upload = {
  key: string;
  name: string;
  size: number;
  status: "uploading" | "done" | "error";
  progress: number;
  documentId?: string;
  error?: string;
  file?: File;
  note?: string;
};

const maxFileBytes = 20 * 1024 * 1024;
const accepted = ".pdf,.jpg,.jpeg,.png,.heic,.heif,.doc,.docx,application/pdf,image/*";

const uploadErrors: Record<string, string> = {
  too_large: "Questo file supera i 20 MB. Prova a fotografare solo le pagine principali.",
  unsupported: "Formato non supportato. Carica un PDF, una foto o un documento Word.",
  empty: "Il file è vuoto.",
  quota: "Hai finito lo spazio disponibile. Contatta il tuo consulente.",
  signed_out: "La sessione è scaduta. Ricarica la pagina e accedi di nuovo.",
  unavailable: "Caricamento non riuscito. Riprova tra poco.",
  offline: "Connessione assente. Controlla internet e riprova.",
};

const dayFormat = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short", year: "numeric" });
const topicTitle = (id: TopicId) => topics.find((topic) => topic.id === id)?.title ?? "Richiesta";

const sortById = (messages: Message[]) => [...messages].sort((a, b) => Number(a.id) - Number(b.id));

function formatSize(bytes: number) {
  return bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1024 / 1024).toLocaleString("it-IT", { maximumFractionDigits: 1 })} MB`;
}

const icons = {
  upload: "M12 16V4M7 9l5-5 5 5M4 15v5h16v-5",
  plus: "M12 5v14M5 12h14",
  send: "M5 12h14M13 6l6 6-6 6",
  exit: "M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10",
  retry: "M4 12a8 8 0 1 0 2.3-5.7M4 4v4h4",
  remove: "M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
};

const Icon = ({ name }: { name: keyof typeof icons }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="icon"><path d={icons[name]} /></svg>
);

function TopicIcon({ id }: { id: TopicId }) {
  const paths: Record<TopicId, string> = {
    "nuova-polizza": "M14 4H7v24h18V15M14 4l11 11M14 4v11h11M16 19v6M13 22h6",
    "analisi-polizze": "M14 4H7v24h9M14 4l11 11M14 4v11h11M22 21a4 4 0 1 0 0 .1M25 24l3 3",
    scadenze: "M6 8h20v19H6zM6 14h20M11 5v6M21 5v6M11 19h4v4h-4z",
    consulente: "M9 5h5l2 6-3 2a14 14 0 0 0 6 6l2-3 6 2v5c0 2-2 3-4 3C13 26 6 19 6 9c0-2 1-4 3-4z",
  };
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" focusable="false" className="assistant-option-icon">
      <path d={paths[id]} />
    </svg>
  );
}

export function Assistant({ firstName, conversations: initialConversations, conversation: initial, documents }: {
  firstName: string | null;
  conversations: ConversationSummary[];
  conversation: Conversation | null;
  documents: StoredDocument[];
}) {
  const [conversations, setConversations] = useState(initialConversations);
  const [conversation, setConversation] = useState(initial && { ...initial, messages: sortById(initial.messages) });
  const [uploads, setUploads] = useState<Upload[]>(documents.map((doc) => ({
    key: doc.id, name: doc.name, size: doc.size, status: "done", progress: 1, documentId: doc.id,
  })));
  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const threadEnd = useRef<HTMLDivElement>(null);

  useEffect(() => {
    threadEnd.current?.scrollIntoView({ block: "end" });
  }, [conversation?.messages.length, pending]);

  // A file dropped anywhere on the page is uploaded, instead of the browser opening it and leaving the chat.
  useEffect(() => {
    const over = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes("Files")) return;
      event.preventDefault();
      setDragging(true);
    };
    const leave = (event: DragEvent) => {
      if (!event.relatedTarget) setDragging(false);
    };
    const drop = (event: DragEvent) => {
      if (!event.dataTransfer?.files.length) return;
      event.preventDefault();
      setDragging(false);
      addFiles(event.dataTransfer.files);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  });

  async function post(body: object) {
    const response = await fetch("/api/assistente", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (response.status === 401) {
      window.location.assign("/accesso");
      return null;
    }
    if (!response.ok) throw new Error("Assistant request failed");
    return response.json() as Promise<{ conversationId?: string; messages: Message[] }>;
  }

  async function choose(topic: TopicId) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await post({ topic });
      if (!result?.conversationId) return;
      const id = result.conversationId;
      setConversation({ id, topic, messages: sortById(result.messages) });
      setConversations((current) => [{ id, topic, createdAt: new Date().toISOString() }, ...current]);
      // Keep the address on this conversation, so a reload reopens it.
      window.history.replaceState(null, "", `/assistente?c=${id}`);
    } catch {
      setError("Non siamo riusciti a iniziare la conversazione. Controlla la connessione e riprova.");
    } finally {
      setBusy(false);
    }
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || busy || !conversation) return;
    setBusy(true);
    setError("");
    try {
      setPending(text);
      const result = await post({ conversationId: conversation.id, text });
      if (!result) return;
      setConversation({ ...conversation, messages: sortById([...conversation.messages, ...result.messages]) });
      setDraft("");
    } catch {
      setError("Messaggio non inviato. Controlla la connessione e riprova.");
    } finally {
      setPending("");
      setBusy(false);
    }
  }

  function patch(key: string, change: Partial<Upload>) {
    setUploads((current) => current.map((item) => item.key === key ? { ...item, ...change } : item));
  }

  function upload(item: Upload) {
    const file = item.file!;
    const request = new XMLHttpRequest();
    request.open("POST", "/api/documenti");
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) patch(item.key, { progress: event.loaded / event.total });
    };
    request.onload = () => {
      let result: { error?: string; document?: StoredDocument; duplicate?: boolean } = {};
      try {
        result = JSON.parse(request.responseText);
      } catch {
        // Handled as a generic failure below.
      }
      if (request.status >= 200 && request.status < 300 && result.document) {
        patch(item.key, {
          status: "done", progress: 1, documentId: result.document.id, file: undefined,
          note: result.duplicate ? "Era già stato caricato." : undefined,
        });
      } else {
        // Keep the file for "Riprova" only when trying again can help (server or connection trouble).
        const retryable = !result.error || result.error === "unavailable";
        patch(item.key, {
          status: "error",
          error: uploadErrors[result.error ?? ""] ?? uploadErrors.unavailable,
          file: retryable ? item.file : undefined,
        });
      }
    };
    request.onerror = () => patch(item.key, { status: "error", error: uploadErrors.offline });
    const form = new FormData();
    form.append("file", file);
    request.send(form);
  }

  function addFiles(list: FileList | null) {
    if (!list?.length) return;
    const added = [...list].map<Upload>((file) => ({
      key: crypto.randomUUID(),
      name: file.name,
      size: file.size,
      file,
      progress: 0,
      ...(file.size > maxFileBytes ? { status: "error", error: uploadErrors.too_large }
        : file.size === 0 ? { status: "error", error: uploadErrors.empty }
        : { status: "uploading" }),
    }));
    // Newest first, so the file just added is at the top of the list.
    setUploads((current) => [...added.reverse(), ...current]);
    added.filter((item) => item.status === "uploading").forEach(upload);
    if (fileInput.current) fileInput.current.value = "";
  }

  async function remove(item: Upload) {
    if (item.documentId) {
      const response = await fetch(`/api/documenti?id=${item.documentId}`, { method: "DELETE" }).catch(() => null);
      if (!response?.ok) {
        patch(item.key, { note: "Non siamo riusciti a rimuoverlo. Riprova." });
        return;
      }
    }
    setUploads((current) => current.filter((entry) => entry.key !== item.key));
  }

  async function signOut() {
    await fetch("/api/account", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "logout" }),
    }).catch(() => null);
    window.location.assign("/");
  }

  const greeting = firstName ? `${firstName}, come possiamo aiutarti oggi?` : "Come possiamo aiutarti oggi?";
  const uploading = uploads.some((item) => item.status === "uploading");

  return (
    <div className="assistant" data-dragging={dragging || undefined}>
      <header className="assistant-bar">
        <Link href="/" className="wordmark">InsurTech</Link>
        <button type="button" className="soft-button" onClick={signOut}><Icon name="exit" />Esci</button>
      </header>

      <div className="assistant-layout">
        <section className="assistant-chat" aria-label="Conversazione">
          <div className="assistant-scroll">
            <div className="assistant-thread" aria-live="polite">
              {!conversation && <h1 className="assistant-greeting">{greeting}</h1>}
              {conversation && <h1 className="assistant-topic">{topicTitle(conversation.topic)}</h1>}

              {conversation?.messages.map((message) => (
                <p key={message.id} className="assistant-bubble" data-role={message.role}>{message.body}</p>
              ))}
              {pending && <p className="assistant-bubble" data-role="user">{pending}</p>}

              {!conversation && (
                <div className="assistant-options" role="group" aria-label="Scegli un argomento">
                  {topics.map((topic, index) => (
                    <button key={topic.id} type="button" className="assistant-option" disabled={busy}
                      style={{ "--i": index } as CSSProperties} onClick={() => choose(topic.id)}>
                      <TopicIcon id={topic.id} />
                      <span className="assistant-option-title">{topic.title}</span>
                      <span className="assistant-option-text">{topic.description}</span>
                    </button>
                  ))}
                </div>
              )}

              {busy && (
                <p className="assistant-thinking" role="status">
                  <span className="thinking-dots" aria-hidden="true"><i /><i /><i /></span>
                  <span className="thinking-label">Un momento…</span>
                </p>
              )}
              {error && <p className="quote-error" role="alert">{error}</p>}
              <div ref={threadEnd} />
            </div>
          </div>

          {conversation && (
            <form className="assistant-composer" onSubmit={send}>
              <label className="assistant-composer-field">
                <span className="visually-hidden">Il tuo messaggio</span>
                <textarea rows={1} value={draft} maxLength={2000} placeholder="Scrivi qui il tuo messaggio"
                  readOnly={busy} onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" && !event.shiftKey) {
                      event.preventDefault();
                      event.currentTarget.form?.requestSubmit();
                    }
                  }} />
              </label>
              <button className="hero-action" type="submit" disabled={busy || !draft.trim()}>Invia<Icon name="send" /></button>
            </form>
          )}
        </section>

        <aside className="assistant-side assistant-history" aria-labelledby="richieste-titolo">
          <Link href="/assistente?nuova" className="hero-action assistant-new"><Icon name="plus" />Nuova richiesta</Link>
          <h2 id="richieste-titolo">Le tue richieste</h2>
          {conversations.length === 0 ? (
            <p className="quote-wizard-note">Qui trovi le richieste che apri.</p>
          ) : (
            <ul className="history-list" role="list">
              {conversations.map((entry) => (
                <li key={entry.id}>
                  <Link href={`/assistente?c=${entry.id}`} aria-current={entry.id === conversation?.id ? "page" : undefined}>
                    <span className="history-title">{topicTitle(entry.topic)}</span>
                    <span className="history-date">{dayFormat.format(new Date(entry.createdAt))}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <aside className="assistant-side uploads" aria-labelledby="documenti-titolo">
          <h2 id="documenti-titolo">I tuoi documenti</h2>
          {/* The whole box opens the file picker: a click anywhere on it works. */}
          <label className="dropzone">
            <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
              <path d="M24 32V10M15 19l9-9 9 9M8 30v8h32v-8" />
            </svg>
            <span className="dropzone-title">Trascina qui le polizze</span>
            <span className="dropzone-or">oppure</span>
            <span className="hero-action">Scegli i file</span>
            <span className="quote-wizard-note">PDF, foto o Word. Massimo 20 MB per file.</span>
            <input ref={fileInput} type="file" multiple accept={accepted} className="visually-hidden"
              onChange={(event) => addFiles(event.target.files)} />
          </label>

          {uploads.length > 0 ? (
            <ul className="upload-list" role="list">
              {uploads.map((item) => (
                <li key={item.key} data-status={item.status}>
                  <div className="upload-info">
                    <span className="upload-name">
                      {item.status === "done" && (
                        <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="upload-check">
                          <path pathLength={1} d="M5 12.5l4.5 4.5L19 7.5" />
                        </svg>
                      )}
                      {item.name}
                    </span>
                    <span className="quote-wizard-note">
                      {formatSize(item.size)}
                      {item.status === "uploading" && ` · Caricamento ${Math.round(item.progress * 100)}%`}
                      {item.status === "done" && " · Caricato"}
                    </span>
                    {item.status === "uploading" && (
                      <progress value={item.progress} max={1} aria-label={`Caricamento di ${item.name}`} />
                    )}
                    {item.error && <span className="quote-error" role="alert">{item.error}</span>}
                    {item.note && <span className="quote-wizard-note">{item.note}</span>}
                  </div>
                  <div className="upload-actions">
                    {item.status === "error" && item.file && item.file.size <= maxFileBytes && item.file.size > 0 && (
                      <button type="button" className="icon-button" aria-label={`Riprova a caricare ${item.name}`} title="Riprova"
                        onClick={() => {
                          patch(item.key, { status: "uploading", progress: 0, error: undefined });
                          upload(item);
                        }}>
                        <Icon name="retry" />
                      </button>
                    )}
                    {item.status !== "uploading" && (
                      <button type="button" className="icon-button" aria-label={`Rimuovi ${item.name}`} title="Rimuovi"
                        onClick={() => remove(item)}>
                        <Icon name="remove" />
                      </button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="quote-wizard-note">Nessun documento caricato.</p>
          )}
          {uploading && <p className="quote-wizard-note" role="status">Non chiudere la pagina finché il caricamento non è finito.</p>}
        </aside>
      </div>
    </div>
  );
}
