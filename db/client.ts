import postgres from "postgres";

let database: ReturnType<typeof postgres> | undefined;

export function getDatabase() {
  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) return null;

  return database ??= postgres(connectionString, {
    connect_timeout: 2,
    idle_timeout: 20,
    max: 5,
    prepare: false,
  });
}
