import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";
import { getDatabase } from "../../db/client";
import {
  checkAdminCredentials, clearAttempts, endAdminSession, isAdmin, overAttemptLimit, startAdminSession,
} from "../auth";
import { headers } from "next/headers";
import { topics } from "../assistente/replies";

export const metadata: Metadata = { title: "Admin — InsurTech", robots: { index: false, follow: false } };

type Params = Record<string, string | undefined>;
type Sql = NonNullable<ReturnType<typeof getDatabase>>;

const views = [
  { id: "traffico", label: "Traffico" },
  { id: "richieste", label: "Richieste" },
  { id: "aziende", label: "Aziende cercate" },
  { id: "account", label: "Account" },
  { id: "chat", label: "Chat" },
  { id: "documenti", label: "Documenti" },
] as const;
type View = (typeof views)[number]["id"];

const dateTime = new Intl.DateTimeFormat("it-IT", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Rome" });
const dayLabel = new Intl.DateTimeFormat("it-IT", { day: "numeric", month: "short", timeZone: "UTC" });
const integer = new Intl.NumberFormat("it-IT");
const euro = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const topicTitle = (id: string) => topics.find((topic) => topic.id === id)?.title ?? id;

async function logIn(form: FormData) {
  "use server";
  const address = (await headers()).get("x-forwarded-for")?.split(",")[0].trim() || "local";
  if (await overAttemptLimit({ [`admin:${address}`]: 10 })) redirect("/admin?errore=troppi");
  const username = String(form.get("username") ?? "").slice(0, 200);
  const password = String(form.get("password") ?? "").slice(0, 200);
  if (!checkAdminCredentials(username, password)) redirect("/admin?errore=credenziali");
  await clearAttempts([`admin:${address}`]);
  await startAdminSession();
  redirect("/admin");
}

async function logOut() {
  "use server";
  await endAdminSession();
  redirect("/admin");
}

// Search and filter values come from the address bar: validate before they reach SQL.
const like = (q: string) => `%${q.replace(/[\\%_]/g, "\\$&")}%`;
const isDay = (value?: string) => Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)));

function dateFilter(sql: Sql, column: string, params: Params) {
  const from = isDay(params.da) ? sql`AND ${sql(column)} >= ${params.da!}::date` : sql``;
  const to = isDay(params.a) ? sql`AND ${sql(column)} < ${params.a!}::date + 1` : sql``;
  return sql`${from} ${to}`;
}

export default async function AdminPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;

  if (!(await isAdmin())) {
    const message = params.errore === "troppi" ? "Troppi tentativi. Riprova tra 15 minuti."
      : params.errore === "credenziali" ? "Nome utente o password non corretti." : "";
    return (
      <main className="admin-login">
        <form action={logIn} className="account-form">
          <p className="wordmark">InsurTech</p>
          <h1>Area riservata</h1>
          <label>
            Nome utente
            <input name="username" autoComplete="username" required maxLength={200} />
          </label>
          <label>
            Password
            <input name="password" type="password" autoComplete="current-password" required maxLength={200} />
          </label>
          {message && <p className="quote-error" role="alert">{message}</p>}
          <button className="hero-action" type="submit">Entra</button>
        </form>
      </main>
    );
  }

  const sql = getDatabase();
  const view: View = views.some((entry) => entry.id === params.vista) ? params.vista as View : "traffico";

  return (
    <div className="admin">
      <header className="admin-bar">
        <Link href="/admin" className="wordmark">InsurTech <span>Admin</span></Link>
        <nav className="admin-tabs" aria-label="Sezioni">
          {views.map((entry) => (
            <Link key={entry.id} href={`/admin?vista=${entry.id}`} aria-current={entry.id === view ? "page" : undefined}>
              {entry.label}
            </Link>
          ))}
        </nav>
        <form action={logOut}>
          <button type="submit" className="soft-button">Esci</button>
        </form>
      </header>
      <main className="admin-main">
        {!sql ? <p className="quote-error">Database non configurato.</p>
          : view === "traffico" ? <Traffic sql={sql} params={params} />
          : view === "richieste" ? <Requests sql={sql} params={params} />
          : view === "aziende" ? <Lookups sql={sql} params={params} />
          : view === "account" ? <Accounts sql={sql} params={params} />
          : view === "chat" ? <Chats sql={sql} params={params} />
          : <Documents sql={sql} params={params} />}
      </main>
    </div>
  );
}

/* ---------- Shared pieces ---------- */

function Filters({ view, params, placeholder, children }: {
  view: View; params: Params; placeholder: string; children?: ReactNode;
}) {
  return (
    <form className="admin-filters" action="/admin">
      <input type="hidden" name="vista" value={view} />
      <label className="admin-search">
        <span className="visually-hidden">Cerca</span>
        <input type="search" name="q" defaultValue={params.q} placeholder={placeholder} maxLength={200} />
      </label>
      {children}
      <label>
        Dal
        <input type="date" name="da" defaultValue={isDay(params.da) ? params.da : undefined} />
      </label>
      <label>
        Al
        <input type="date" name="a" defaultValue={isDay(params.a) ? params.a : undefined} />
      </label>
      <button className="hero-action" type="submit">Filtra</button>
      <Link className="soft-button" href={`/admin?vista=${view}`}>Azzera</Link>
    </form>
  );
}

function Select({ name, value, options }: { name: string; value?: string; options: [string, string][] }) {
  return (
    <label>
      <span className="visually-hidden">{name}</span>
      <select name={name} defaultValue={value ?? ""}>
        {options.map(([optionValue, label]) => <option key={optionValue} value={optionValue}>{label}</option>)}
      </select>
    </label>
  );
}

function Count({ shown, total }: { shown: number; total: number }) {
  return (
    <p className="admin-count">
      {total === 0 ? "Nessun risultato." : shown < total
        ? `Mostrati i ${integer.format(shown)} più recenti su ${integer.format(total)}.`
        : `${integer.format(total)} ${total === 1 ? "risultato" : "risultati"}.`}
    </p>
  );
}

const limit = 200;

/* ---------- Traffic ---------- */

async function Traffic({ sql, params }: { sql: Sql; params: Params }) {
  const days = [7, 30, 90].includes(Number(params.giorni)) ? Number(params.giorni) : 30;
  const since = sql`now() - make_interval(days => ${days})`;

  const [[totals], daily, pages, referrers, devices, [business]] = await Promise.all([
    sql<{ views: number; visitors: number }[]>`
      SELECT count(*)::int AS views, count(DISTINCT visitor)::int AS visitors FROM page_views WHERE created_at > ${since}
    `,
    sql<{ day: Date; visitors: number; views: number }[]>`
      SELECT d.day, count(DISTINCT p.visitor)::int AS visitors, count(p.id)::int AS views
      FROM generate_series((now() AT TIME ZONE 'Europe/Rome')::date - ${days - 1}::int, (now() AT TIME ZONE 'Europe/Rome')::date, '1 day') AS d(day)
      LEFT JOIN page_views p ON (p.created_at AT TIME ZONE 'Europe/Rome')::date = d.day
      GROUP BY d.day ORDER BY d.day
    `,
    sql<{ path: string; views: number; visitors: number }[]>`
      SELECT path, count(*)::int AS views, count(DISTINCT visitor)::int AS visitors
      FROM page_views WHERE created_at > ${since} GROUP BY path ORDER BY views DESC LIMIT 10
    `,
    sql<{ origin: string; visitors: number }[]>`
      SELECT coalesce(source, referrer, 'Diretto') AS origin, count(DISTINCT visitor)::int AS visitors
      FROM page_views WHERE created_at > ${since} GROUP BY 1 ORDER BY visitors DESC LIMIT 10
    `,
    sql<{ device: string; visitors: number }[]>`
      SELECT device, count(DISTINCT visitor)::int AS visitors
      FROM page_views WHERE created_at > ${since} GROUP BY device ORDER BY visitors DESC
    `,
    sql<{ requests: number; accounts: number; documents: number; lookups: number; chats: number }[]>`
      SELECT
        (SELECT count(*)::int FROM quote_requests WHERE created_at > ${since}) AS requests,
        (SELECT count(*)::int FROM users WHERE created_at > ${since}) AS accounts,
        (SELECT count(*)::int FROM documents WHERE created_at > ${since}) AS documents,
        (SELECT count(*)::int FROM company_lookups WHERE created_at > ${since}) AS lookups,
        (SELECT count(*)::int FROM conversations WHERE created_at > ${since}) AS chats
    `,
  ]);

  const peak = Math.max(1, ...daily.map((entry) => entry.visitors));
  const conversion = totals.visitors ? (business.requests / totals.visitors) * 100 : 0;
  const deviceTotal = devices.reduce((sum, entry) => sum + entry.visitors, 0) || 1;
  const deviceNames: Record<string, string> = { desktop: "Computer", mobile: "Telefono", tablet: "Tablet" };

  return (
    <>
      <div className="admin-heading">
        <h1>Traffico</h1>
        <nav className="admin-range" aria-label="Periodo">
          {[7, 30, 90].map((option) => (
            <Link key={option} href={`/admin?vista=traffico&giorni=${option}`} aria-current={option === days ? "page" : undefined}>
              {option} giorni
            </Link>
          ))}
        </nav>
      </div>

      <dl className="admin-kpis">
        <div><dt>Visitatori</dt><dd>{integer.format(totals.visitors)}</dd></div>
        <div><dt>Pagine viste</dt><dd>{integer.format(totals.views)}</dd></div>
        <div><dt>Richieste di quotazione</dt><dd>{integer.format(business.requests)}</dd></div>
        <div><dt>Conversione</dt><dd>{conversion.toLocaleString("it-IT", { maximumFractionDigits: 1 })}%</dd></div>
        <div><dt>Nuovi account</dt><dd>{integer.format(business.accounts)}</dd></div>
        <div><dt>Aziende cercate</dt><dd>{integer.format(business.lookups)}</dd></div>
        <div><dt>Chat aperte</dt><dd>{integer.format(business.chats)}</dd></div>
        <div><dt>Documenti caricati</dt><dd>{integer.format(business.documents)}</dd></div>
      </dl>
      <p className="admin-count">Visitatori contati una volta al giorno, senza cookie. Conversione: richieste su visitatori.</p>

      <section className="admin-panel" aria-labelledby="andamento">
        <h2 id="andamento">Visitatori al giorno</h2>
        <ol className="admin-bars" role="list">
          {daily.map((entry, index) => (
            <li key={entry.day.toISOString()} title={`${dayLabel.format(entry.day)}: ${entry.visitors} visitatori, ${entry.views} pagine`}>
              <span className="admin-bar-fill" style={{ blockSize: `${(entry.visitors / peak) * 100}%` }} />
              <span className="admin-bar-label">
                {index % Math.ceil(daily.length / 8) === 0 || index === daily.length - 1 ? dayLabel.format(entry.day) : ""}
              </span>
            </li>
          ))}
        </ol>
      </section>

      <div className="admin-columns">
        <section className="admin-panel" aria-labelledby="pagine">
          <h2 id="pagine">Pagine più viste</h2>
          <table className="admin-table">
            <thead><tr><th>Pagina</th><th className="number">Viste</th><th className="number">Visitatori</th></tr></thead>
            <tbody>
              {pages.map((entry) => (
                <tr key={entry.path}><td>{entry.path}</td><td className="number">{integer.format(entry.views)}</td><td className="number">{integer.format(entry.visitors)}</td></tr>
              ))}
            </tbody>
          </table>
          {pages.length === 0 && <p className="admin-count">Ancora nessuna visita registrata.</p>}
        </section>

        <section className="admin-panel" aria-labelledby="provenienza">
          <h2 id="provenienza">Da dove arrivano</h2>
          <table className="admin-table">
            <thead><tr><th>Origine</th><th className="number">Visitatori</th></tr></thead>
            <tbody>
              {referrers.map((entry) => (
                <tr key={entry.origin}><td>{entry.origin}</td><td className="number">{integer.format(entry.visitors)}</td></tr>
              ))}
            </tbody>
          </table>
          <h2 className="admin-subheading">Dispositivi</h2>
          <ul className="admin-shares" role="list">
            {devices.map((entry) => (
              <li key={entry.device}>
                <span>{deviceNames[entry.device] ?? entry.device}</span>
                <span className="admin-share-track"><span style={{ inlineSize: `${(entry.visitors / deviceTotal) * 100}%` }} /></span>
                <span className="number">{Math.round((entry.visitors / deviceTotal) * 100)}%</span>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}

/* ---------- Quote requests ---------- */

async function Requests({ sql, params }: { sql: Sql; params: Params }) {
  const q = params.q?.trim().slice(0, 200);
  const kind = params.tipo === "quote" || params.tipo === "review" ? params.tipo : undefined;
  const where = sql`
    WHERE true
    ${q ? sql`AND (r.company->>'name' ILIKE ${like(q)} OR r.company->>'vatNumber' ILIKE ${like(q)}
      OR r.company->>'website' ILIKE ${like(q)} OR r.contact_email ILIKE ${like(q)}
      OR (r.contact->>'firstName') || ' ' || (r.contact->>'lastName') ILIKE ${like(q)})` : sql``}
    ${kind ? sql`AND r.kind = ${kind}` : sql``}
    ${dateFilter(sql, "r.created_at", params)}
  `;
  const [[{ total }], rows] = await Promise.all([
    sql<{ total: number }[]>`SELECT count(*)::int AS total FROM quote_requests r ${where}`,
    sql<{
      id: string; kind: string; createdAt: Date; email: string; hasAccount: boolean;
      company: { name?: string; vatNumber?: string | null; website?: string | null; registeredOffice?: string | null; employees?: number | null; turnover?: number | null };
      contact: { firstName?: string; lastName?: string; phone?: string };
    }[]>`
      SELECT r.id, r.kind, r.created_at AS "createdAt", r.contact_email AS email, r.company, r.contact,
        r.user_id IS NOT NULL AS "hasAccount"
      FROM quote_requests r ${where} ORDER BY r.created_at DESC LIMIT ${limit}
    `,
  ]);

  return (
    <>
      <div className="admin-heading"><h1>Richieste di quotazione</h1></div>
      <Filters view="richieste" params={params} placeholder="Azienda, P.IVA, sito, email o referente">
        <Select name="tipo" value={kind} options={[["", "Tutti i tipi"], ["quote", "Quotazione"], ["review", "Revisione polizze"]]} />
      </Filters>
      <Count shown={rows.length} total={total} />
      <div className="admin-scroll">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Data</th><th>Tipo</th><th>Azienda</th><th>P.IVA</th><th>Sito</th><th>Sede</th>
              <th className="number">Dipendenti</th><th className="number">Fatturato</th><th>Referente</th><th>Email</th><th>Telefono</th><th>Account</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="nowrap">{dateTime.format(row.createdAt)}</td>
                <td>{row.kind === "review" ? "Revisione" : "Quotazione"}</td>
                <td className="strong">{row.company.name}</td>
                <td className="nowrap">{row.company.vatNumber ?? "—"}</td>
                <td>{row.company.website ?? "—"}</td>
                <td>{row.company.registeredOffice ?? "—"}</td>
                <td className="number">{row.company.employees != null ? integer.format(row.company.employees) : "—"}</td>
                <td className="number nowrap">{row.company.turnover != null ? euro.format(row.company.turnover) : "—"}</td>
                <td>{[row.contact.firstName, row.contact.lastName].filter(Boolean).join(" ")}</td>
                <td><a href={`mailto:${row.email}`}>{row.email}</a></td>
                <td className="nowrap">{row.contact.phone ? <a href={`tel:${row.contact.phone}`}>{row.contact.phone}</a> : "—"}</td>
                <td>{row.hasAccount ? "Sì" : "No"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/* ---------- Company lookups ---------- */

async function Lookups({ sql, params }: { sql: Sql; params: Params }) {
  const q = params.q?.trim().slice(0, 200);
  const kind = params.tipo === "website" || params.tipo === "vat" ? params.tipo : undefined;
  const found = params.esito === "trovata" ? true : params.esito === "non-trovata" ? false : undefined;
  const where = sql`
    WHERE true
    ${q ? sql`AND (query ILIKE ${like(q)} OR vat_number ILIKE ${like(q)} OR company_name ILIKE ${like(q)})` : sql``}
    ${kind ? sql`AND kind = ${kind}` : sql``}
    ${found !== undefined ? sql`AND found = ${found}` : sql``}
    ${dateFilter(sql, "created_at", params)}
  `;
  const [[{ total }], rows] = await Promise.all([
    sql<{ total: number }[]>`SELECT count(*)::int AS total FROM company_lookups ${where}`,
    sql<{ id: string; kind: string; query: string; vatNumber: string | null; companyName: string | null; found: boolean; createdAt: Date }[]>`
      SELECT id::text, kind, query, vat_number AS "vatNumber", company_name AS "companyName", found, created_at AS "createdAt"
      FROM company_lookups ${where} ORDER BY created_at DESC LIMIT ${limit}
    `,
  ]);

  return (
    <>
      <div className="admin-heading"><h1>Aziende cercate</h1></div>
      <Filters view="aziende" params={params} placeholder="Sito, P.IVA o ragione sociale">
        <Select name="tipo" value={kind} options={[["", "Siti e P.IVA"], ["website", "Solo siti"], ["vat", "Solo P.IVA"]]} />
        <Select name="esito" value={params.esito} options={[["", "Tutti gli esiti"], ["trovata", "Trovata"], ["non-trovata", "Non trovata"]]} />
      </Filters>
      <Count shown={rows.length} total={total} />
      <div className="admin-scroll">
        <table className="admin-table">
          <thead><tr><th>Data</th><th>Tipo</th><th>Cercato</th><th>P.IVA trovata</th><th>Azienda</th><th>Esito</th></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="nowrap">{dateTime.format(row.createdAt)}</td>
                <td>{row.kind === "website" ? "Sito" : "P.IVA"}</td>
                <td className="strong">{row.query}</td>
                <td className="nowrap">{row.vatNumber ?? "—"}</td>
                <td>{row.companyName ?? "—"}</td>
                <td><span className="admin-status" data-found={row.found}>{row.found ? "Trovata" : "Non trovata"}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/* ---------- Accounts ---------- */

async function Accounts({ sql, params }: { sql: Sql; params: Params }) {
  const q = params.q?.trim().slice(0, 200);
  const where = sql`
    WHERE true
    ${q ? sql`AND (u.email ILIKE ${like(q)} OR coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '') ILIKE ${like(q)})` : sql``}
    ${dateFilter(sql, "u.created_at", params)}
  `;
  const [[{ total }], rows] = await Promise.all([
    sql<{ total: number }[]>`SELECT count(*)::int AS total FROM users u ${where}`,
    sql<{ id: string; email: string; name: string; createdAt: Date; requests: number; chats: number; documents: number }[]>`
      SELECT u.id, u.email, trim(coalesce(u.first_name, '') || ' ' || coalesce(u.last_name, '')) AS name, u.created_at AS "createdAt",
        (SELECT count(*)::int FROM quote_requests r WHERE r.user_id = u.id) AS requests,
        (SELECT count(*)::int FROM conversations c WHERE c.user_id = u.id) AS chats,
        (SELECT count(*)::int FROM documents d WHERE d.user_id = u.id) AS documents
      FROM users u ${where} ORDER BY u.created_at DESC LIMIT ${limit}
    `,
  ]);

  return (
    <>
      <div className="admin-heading"><h1>Account</h1></div>
      <Filters view="account" params={params} placeholder="Email o nome" />
      <Count shown={rows.length} total={total} />
      <div className="admin-scroll">
        <table className="admin-table">
          <thead>
            <tr><th>Creato</th><th>Nome</th><th>Email</th><th className="number">Richieste</th><th className="number">Chat</th><th className="number">Documenti</th></tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="nowrap">{dateTime.format(row.createdAt)}</td>
                <td className="strong">{row.name || "—"}</td>
                <td><a href={`mailto:${row.email}`}>{row.email}</a></td>
                <td className="number"><Link href={`/admin?vista=richieste&q=${encodeURIComponent(row.email)}`}>{row.requests}</Link></td>
                <td className="number"><Link href={`/admin?vista=chat&q=${encodeURIComponent(row.email)}`}>{row.chats}</Link></td>
                <td className="number"><Link href={`/admin?vista=documenti&q=${encodeURIComponent(row.email)}`}>{row.documents}</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/* ---------- Chats ---------- */

async function Chats({ sql, params }: { sql: Sql; params: Params }) {
  const q = params.q?.trim().slice(0, 200);
  const topic = topics.some((entry) => entry.id === params.argomento) ? params.argomento : undefined;
  const where = sql`
    WHERE true
    ${q ? sql`AND (u.email ILIKE ${like(q)} OR EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.body ILIKE ${like(q)}))` : sql``}
    ${topic ? sql`AND c.topic = ${topic}` : sql``}
    ${dateFilter(sql, "c.created_at", params)}
  `;
  const [[{ total }], rows] = await Promise.all([
    sql<{ total: number }[]>`SELECT count(*)::int AS total FROM conversations c JOIN users u ON u.id = c.user_id ${where}`,
    sql<{ id: string; topic: string; createdAt: Date; email: string; messages: { role: string; body: string; at: string }[] }[]>`
      SELECT c.id, c.topic, c.created_at AS "createdAt", u.email,
        coalesce((SELECT json_agg(json_build_object('role', m.role, 'body', m.body, 'at', m.created_at) ORDER BY m.id)
          FROM messages m WHERE m.conversation_id = c.id), '[]') AS messages
      FROM conversations c JOIN users u ON u.id = c.user_id ${where}
      ORDER BY c.created_at DESC LIMIT ${limit}
    `,
  ]);

  return (
    <>
      <div className="admin-heading"><h1>Chat</h1></div>
      <Filters view="chat" params={params} placeholder="Email o testo dei messaggi">
        <Select name="argomento" value={topic} options={[["", "Tutti gli argomenti"], ...topics.map((entry) => [entry.id, entry.title] as [string, string])]} />
      </Filters>
      <Count shown={rows.length} total={total} />
      <div className="admin-chats">
        {rows.map((row) => {
          const written = row.messages.filter((message) => message.role === "user").slice(1);
          return (
            <details key={row.id} className="admin-chat">
              <summary>
                <span className="strong">{topicTitle(row.topic)}</span>
                <span>{row.email}</span>
                <span className="admin-count">{dateTime.format(row.createdAt)} · {written.length} {written.length === 1 ? "messaggio scritto" : "messaggi scritti"}</span>
              </summary>
              <ol className="admin-messages" role="list">
                {row.messages.map((message, index) => (
                  <li key={index} data-role={message.role}>
                    <span className="admin-count">{message.role === "user" ? "Cliente" : "Assistente"} · {dateTime.format(new Date(message.at))}</span>
                    <p>{message.body}</p>
                  </li>
                ))}
              </ol>
            </details>
          );
        })}
      </div>
    </>
  );
}

/* ---------- Documents ---------- */

async function Documents({ sql, params }: { sql: Sql; params: Params }) {
  const q = params.q?.trim().slice(0, 200);
  const where = sql`
    WHERE true
    ${q ? sql`AND (d.file_name ILIKE ${like(q)} OR u.email ILIKE ${like(q)})` : sql``}
    ${dateFilter(sql, "d.created_at", params)}
  `;
  const [[{ total }], rows] = await Promise.all([
    sql<{ total: number }[]>`SELECT count(*)::int AS total FROM documents d JOIN users u ON u.id = d.user_id ${where}`,
    sql<{ id: string; name: string; type: string; size: number; email: string; createdAt: Date }[]>`
      SELECT d.id, d.file_name AS name, d.media_type AS type, d.size_bytes AS size, u.email, d.created_at AS "createdAt"
      FROM documents d JOIN users u ON u.id = d.user_id ${where} ORDER BY d.created_at DESC LIMIT ${limit}
    `,
  ]);

  return (
    <>
      <div className="admin-heading"><h1>Documenti</h1></div>
      <Filters view="documenti" params={params} placeholder="Nome del file o email" />
      <Count shown={rows.length} total={total} />
      <div className="admin-scroll">
        <table className="admin-table">
          <thead><tr><th>Caricato</th><th>File</th><th>Tipo</th><th className="number">Dimensione</th><th>Cliente</th><th /></tr></thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}>
                <td className="nowrap">{dateTime.format(row.createdAt)}</td>
                <td className="strong">{row.name}</td>
                <td>{row.type.split("/").pop()?.toUpperCase()}</td>
                <td className="number nowrap">{row.size < 1048576 ? `${Math.max(1, Math.round(row.size / 1024))} KB` : `${(row.size / 1048576).toLocaleString("it-IT", { maximumFractionDigits: 1 })} MB`}</td>
                <td><Link href={`/admin?vista=account&q=${encodeURIComponent(row.email)}`}>{row.email}</Link></td>
                <td><a className="soft-button" href={`/admin/documenti/${row.id}`}>Scarica</a></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
