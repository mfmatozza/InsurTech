CREATE TABLE IF NOT EXISTS openapi_advanced_cache (
  environment text NOT NULL CHECK (environment IN ('production', 'sandbox')),
  identifier text NOT NULL,
  profile jsonb NOT NULL,
  fetched_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (environment, identifier)
);

CREATE INDEX IF NOT EXISTS openapi_advanced_cache_expiry
ON openapi_advanced_cache (expires_at);
