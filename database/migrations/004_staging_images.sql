-- Staging-only image table. Do not apply as a production cutover by itself.
-- Image data remains private; the application must validate and serve it.
BEGIN;
CREATE TABLE eliah_store.images (
  id text PRIMARY KEY CHECK (id ~ '^[a-f0-9]{64}$'),
  content_type text NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp', 'image/gif')),
  data bytea NOT NULL CHECK (octet_length(data) BETWEEN 1 AND 307200),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE eliah_store.images ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE eliah_store.images FROM PUBLIC;
COMMIT;
