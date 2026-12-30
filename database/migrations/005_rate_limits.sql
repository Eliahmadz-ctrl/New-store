-- Server-side request limits, replacing Redis rate-limit counters after cutover.
BEGIN;
CREATE TABLE eliah_store.request_limits (
  key text PRIMARY KEY,
  count integer NOT NULL,
  expires_at timestamptz NOT NULL
);
ALTER TABLE eliah_store.request_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE eliah_store.request_limits FROM PUBLIC;
COMMIT;
