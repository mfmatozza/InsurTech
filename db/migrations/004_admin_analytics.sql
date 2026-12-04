-- First-party traffic analytics: no cookies, no IP. The visitor key is a salted hash that changes every day.
CREATE TABLE IF NOT EXISTS page_views (
  id bigserial PRIMARY KEY,
  path text NOT NULL CHECK (length(path) BETWEEN 1 AND 300),
  referrer text CHECK (length(referrer) <= 200),
  source text CHECK (length(source) <= 100),
  device text NOT NULL CHECK (device IN ('mobile', 'tablet', 'desktop')),
  visitor text NOT NULL CHECK (length(visitor) = 16),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS page_views_created ON page_views (created_at);

-- Every website or VAT number the company lookup was run on, with what it found.
CREATE TABLE IF NOT EXISTS company_lookups (
  id bigserial PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('website', 'vat')),
  query text NOT NULL CHECK (length(query) BETWEEN 1 AND 2048),
  vat_number text,
  company_name text,
  found boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS company_lookups_created ON company_lookups (created_at);
