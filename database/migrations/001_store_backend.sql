-- Staged PostgreSQL schema. Do not point the live store at this schema until
-- the adapter, data migration, reconciliation and rollback plan are complete.
BEGIN;
CREATE SCHEMA eliah_store;
REVOKE ALL ON SCHEMA eliah_store FROM PUBLIC;

-- Private server-side data. The JSON documents preserve existing owner fields
-- while orders and inventory are stored independently.
CREATE TABLE eliah_store.documents (
  key text PRIMARY KEY CHECK (key IN ('settings', 'deliveryLocations', 'sales')),
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE eliah_store.catalog_items (
  id text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('product', 'phone')),
  data jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE eliah_store.variants (
  item_id text NOT NULL REFERENCES eliah_store.catalog_items(id) ON DELETE RESTRICT,
  color text NOT NULL CHECK (btrim(color) <> ''),
  stock integer NOT NULL CHECK (stock >= 0),
  image text NOT NULL DEFAULT '',
  PRIMARY KEY (item_id, color)
);
CREATE TABLE eliah_store.orders (
  id text PRIMARY KEY,
  status text NOT NULL CHECK (status IN ('New', 'Contacted', 'Paid', 'Delivered', 'Cancelled')),
  -- legacy: an old paid/delivered order whose historical stock effect is unknown.
  stock_effect text NOT NULL DEFAULT 'none' CHECK (stock_effect IN ('none', 'debited', 'legacy')),
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE eliah_store.order_items (
  order_id text NOT NULL REFERENCES eliah_store.orders(id) ON DELETE CASCADE,
  item_id text NOT NULL,
  color text NOT NULL CHECK (btrim(color) <> ''),
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 100),
  snapshot jsonb NOT NULL,
  PRIMARY KEY (order_id, item_id, color)
);
CREATE TABLE eliah_store.order_retries (
  retry_key text PRIMARY KEY,
  digest text NOT NULL,
  order_id text NOT NULL REFERENCES eliah_store.orders(id) ON DELETE RESTRICT,
  expires_at timestamptz NOT NULL
);
CREATE INDEX orders_created_at_idx ON eliah_store.orders (created_at DESC, id DESC);
CREATE INDEX order_retries_expiry_idx ON eliah_store.order_retries (expires_at);
CREATE TABLE eliah_store.stock_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id text NOT NULL REFERENCES eliah_store.orders(id) ON DELETE RESTRICT,
  item_id text NOT NULL,
  color text NOT NULL,
  quantity_change integer NOT NULL CHECK (quantity_change <> 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Defense in depth: this private schema is not a browser API. Only a trusted
-- server role with explicit privileges may access it; do not expose service keys.
ALTER TABLE eliah_store.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE eliah_store.catalog_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE eliah_store.variants ENABLE ROW LEVEL SECURITY;
ALTER TABLE eliah_store.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE eliah_store.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE eliah_store.order_retries ENABLE ROW LEVEL SECURITY;
ALTER TABLE eliah_store.stock_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA eliah_store FROM PUBLIC;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA eliah_store FROM PUBLIC;

-- The whole transition is one transaction. Concurrent updates serialize on the
-- order and variant rows. Stable item ordering prevents inventory deadlocks.
CREATE FUNCTION eliah_store.change_order_status(p_id text, p_status text)
RETURNS void LANGUAGE plpgsql AS $$
DECLARE
  current_order eliah_store.orders%ROWTYPE;
  item record;
  changed integer;
BEGIN
  IF p_status NOT IN ('New', 'Contacted', 'Paid', 'Delivered', 'Cancelled') OR p_status IS NULL THEN
    RAISE EXCEPTION 'invalid order status' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO current_order FROM eliah_store.orders WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'order not found' USING ERRCODE = 'P0002'; END IF;
  IF p_status = current_order.status THEN RETURN; END IF;
  IF p_status = 'Delivered' AND current_order.stock_effect = 'none' THEN
    RAISE EXCEPTION 'mark the order paid before delivering' USING ERRCODE = 'P0001';
  END IF;
  IF p_status = 'Paid' AND current_order.stock_effect = 'none' THEN
    IF NOT EXISTS (SELECT 1 FROM eliah_store.order_items WHERE order_id = p_id) THEN
      RAISE EXCEPTION 'order has no items' USING ERRCODE = 'P0001';
    END IF;
    FOR item IN SELECT * FROM eliah_store.order_items WHERE order_id = p_id ORDER BY item_id, color LOOP
      UPDATE eliah_store.variants SET stock = stock - item.quantity
        WHERE item_id = item.item_id AND color = item.color AND stock >= item.quantity;
      GET DIAGNOSTICS changed = ROW_COUNT;
      IF changed <> 1 THEN RAISE EXCEPTION 'insufficient or missing stock' USING ERRCODE = 'P0001'; END IF;
      INSERT INTO eliah_store.stock_events(order_id, item_id, color, quantity_change)
        VALUES (p_id, item.item_id, item.color, -item.quantity);
    END LOOP;
    current_order.stock_effect := 'debited';
  ELSIF p_status = 'Cancelled' AND current_order.stock_effect = 'debited' THEN
    FOR item IN SELECT * FROM eliah_store.order_items WHERE order_id = p_id ORDER BY item_id, color LOOP
      UPDATE eliah_store.variants SET stock = stock + item.quantity
        WHERE item_id = item.item_id AND color = item.color;
      GET DIAGNOSTICS changed = ROW_COUNT;
      IF changed <> 1 THEN RAISE EXCEPTION 'cannot restore missing variant' USING ERRCODE = 'P0001'; END IF;
      INSERT INTO eliah_store.stock_events(order_id, item_id, color, quantity_change)
        VALUES (p_id, item.item_id, item.color, item.quantity);
    END LOOP;
    current_order.stock_effect := 'none';
  END IF;
  UPDATE eliah_store.orders SET status = p_status, stock_effect = current_order.stock_effect, updated_at = now()
    WHERE id = p_id;
END;
$$;
REVOKE ALL ON FUNCTION eliah_store.change_order_status(text, text) FROM PUBLIC;
COMMIT;
