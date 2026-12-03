import postgres from "postgres";
import type { CompanyProfile } from "../../quote-company";

type Snapshot = { profile: CompanyProfile; retrievedAt: string };
let database: ReturnType<typeof postgres> | undefined;

export async function lookupAdvancedProfile(
  environment: "production" | "sandbox",
  identifier: string,
  load: () => Promise<Snapshot | null>,
): Promise<Snapshot | null> {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) return load();

  let liveRequest: Promise<Snapshot | null> | undefined;
  try {
    const sql = database ??= postgres(connectionString, {
      connect_timeout: 2,
      idle_timeout: 20,
      max: 5,
      prepare: false,
    });
    return await sql.begin(async (transaction) => {
      await transaction`set local statement_timeout = '6s'`;
      await transaction`
        select pg_advisory_xact_lock(hashtextextended(
          ${`openapi-advanced:${environment}:${identifier}`}, 0
        ))
      `;
      await transaction`
        delete from openapi_advanced_cache where expires_at <= clock_timestamp()
      `;
      const [cached] = await transaction<{ profile: CompanyProfile; fetched_at: Date }[]>`
        select profile, fetched_at
        from openapi_advanced_cache
        where environment = ${environment} and identifier = ${identifier}
          and expires_at > clock_timestamp()
      `;
      if (cached) return { profile: cached.profile, retrievedAt: cached.fetched_at.toISOString() };

      liveRequest = load();
      const snapshot = await liveRequest;
      if (snapshot) {
        await transaction`
          insert into openapi_advanced_cache (
            environment, identifier, profile, fetched_at, expires_at
          )
          values (
            ${environment}, ${identifier}, ${transaction.json(snapshot.profile)},
            ${snapshot.retrievedAt}::timestamptz, ${snapshot.retrievedAt}::timestamptz + interval '336 hours'
          )
          on conflict (environment, identifier) do update
          set profile = excluded.profile,
              fetched_at = excluded.fetched_at,
              expires_at = excluded.expires_at
        `;
      }
      return snapshot;
    });
  } catch {
    // A failed cache write must not trigger a second paid request.
    const snapshot = await liveRequest;
    console.warn("Openapi Advanced cache unavailable.");
    return snapshot === undefined ? load() : snapshot;
  }
}
