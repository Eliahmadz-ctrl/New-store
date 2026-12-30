-- Staging only. Preserve legacy duplicate colour entries and their images in
-- original order; do not guess which inventory an old colour-only order means.
BEGIN;
LOCK TABLE eliah_store.variants IN ACCESS EXCLUSIVE MODE;
ALTER TABLE eliah_store.variants DROP CONSTRAINT variants_pkey;
ALTER TABLE eliah_store.variants ADD PRIMARY KEY (item_id, position);

CREATE OR REPLACE FUNCTION eliah_store.change_order_status(p_id text, p_status text)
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
  IF (p_status = 'Paid' AND current_order.stock_effect = 'none') OR
     (p_status = 'Cancelled' AND current_order.stock_effect = 'debited') THEN
    -- Serializes status changes and catalog writes while resolving variants.
    -- This conservative staging lock has not been performance-tested.
    LOCK TABLE eliah_store.variants IN SHARE ROW EXCLUSIVE MODE;
    FOR item IN SELECT * FROM eliah_store.order_items WHERE order_id = p_id ORDER BY item_id, color LOOP
      IF (SELECT count(*) FROM eliah_store.variants WHERE item_id = item.item_id AND lower(btrim(color)) = lower(btrim(item.color))) > 1 THEN
        RAISE EXCEPTION 'ambiguous variant requires owner review' USING ERRCODE = 'P0001';
      END IF;
    END LOOP;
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
