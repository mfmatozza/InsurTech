CREATE TABLE IF NOT EXISTS quote_requests (
  id uuid PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('quote', 'review')),
  company jsonb NOT NULL CHECK (jsonb_typeof(company) = 'object'),
  contact_email text NOT NULL CHECK (contact_email <> '' AND contact_email = lower(contact_email)),
  contact jsonb NOT NULL CHECK (jsonb_typeof(contact) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);
