-- Staging only: apply before importing any catalog records. The old schema did
-- not record display order, so guessing order for pre-existing records would
-- silently change the storefront. Fail instead and require explicit review.
BEGIN;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM eliah_store.catalog_items) OR EXISTS (SELECT 1 FROM eliah_store.variants) THEN
    RAISE EXCEPTION 'catalog ordering migration requires an empty staging catalog';
  END IF;
END $$;
ALTER TABLE eliah_store.catalog_items ADD COLUMN position integer NOT NULL CHECK (position >= 0);
ALTER TABLE eliah_store.variants ADD COLUMN position integer NOT NULL CHECK (position >= 0);
CREATE UNIQUE INDEX catalog_kind_position_idx ON eliah_store.catalog_items(kind, position);
CREATE UNIQUE INDEX variants_item_position_idx ON eliah_store.variants(item_id, position);
COMMIT;
