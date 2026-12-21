-- Closing report queries (whole event). Table/column names follow Prisma's defaults (quoted).
-- Replace :event_id with the event number (the server runs the same queries with a parameter).
--
-- Rules:
--   * Cancelled orders count for nothing.
--   * NORMAL orders expect tickets (quantity x ticketCost); FREE orders count as drinks served, 0 tickets expected.
--   * The event can only be closed when no order is still IN_PREPARATION.

-- 1) Reconciliation for the event: expected vs handed in
SELECT
  COALESCE(SUM(CASE WHEN od."type" = 'NORMAL' AND od."status" <> 'CANCELLED'
                    THEN i."quantity" * i."ticketCost" ELSE 0 END), 0)::int AS expected_tickets,
  (SELECT COALESCE(SUM("quantity"), 0) FROM "TicketHandIn" WHERE "eventId" = :event_id)::int AS handed_in_tickets,
  COUNT(DISTINCT od."id") FILTER (WHERE od."status" = 'IN_PREPARATION')::int AS open_orders,
  COUNT(DISTINCT od."id") FILTER (WHERE od."status" <> 'CANCELLED')::int AS orders,
  COUNT(DISTINCT od."id") FILTER (WHERE od."status" = 'CANCELLED')::int AS cancelled_orders,
  COALESCE(SUM(CASE WHEN od."status" <> 'CANCELLED' THEN i."quantity" ELSE 0 END), 0)::int AS drinks
FROM "Order" od
LEFT JOIN "OrderItem" i ON i."orderId" = od."id"
WHERE od."eventId" = :event_id;
-- difference = handed_in_tickets - expected_tickets   (negative = tickets missing)

-- 2) Drinks served per drink (paid and free shown separately)
SELECT d."name" AS drink, d."category" AS category,
  SUM(CASE WHEN od."type" = 'NORMAL' THEN i."quantity" ELSE 0 END)::int AS paid_drinks,
  SUM(CASE WHEN od."type" = 'FREE'   THEN i."quantity" ELSE 0 END)::int AS free_drinks,
  SUM(i."quantity")::int AS total_drinks,
  SUM(CASE WHEN od."type" = 'NORMAL' THEN i."quantity" * i."ticketCost" ELSE 0 END)::int AS tickets
FROM "Order" od
JOIN "OrderItem" i ON i."orderId" = od."id"
JOIN "Drink" d     ON d."id" = i."drinkId"
WHERE od."eventId" = :event_id AND od."status" <> 'CANCELLED'
GROUP BY d."name", d."category"
ORDER BY total_drinks DESC, d."name";

-- 3) Per workstation
SELECT od."workstation" AS workstation,
  COUNT(DISTINCT od."id")::int AS orders,
  SUM(i."quantity")::int AS drinks,
  SUM(CASE WHEN od."type" = 'NORMAL' THEN i."quantity" * i."ticketCost" ELSE 0 END)::int AS tickets
FROM "Order" od
JOIN "OrderItem" i ON i."orderId" = od."id"
WHERE od."eventId" = :event_id AND od."status" <> 'CANCELLED'
GROUP BY od."workstation"
ORDER BY od."workstation";
