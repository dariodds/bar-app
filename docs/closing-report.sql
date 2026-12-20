-- Closing report queries. Table/column names follow Prisma's defaults (quoted, PascalCase / camelCase).
-- Replace :event_id with the event number (in Prisma $queryRaw use a parameter instead).
--
-- Rules:
--   * Cancelled orders count for nothing.
--   * NORMAL orders expect tickets (quantity x ticketCost); FREE orders count as drinks served, 0 tickets expected.
--   * A waiter can only be closed when open_orders = 0 (and no workstation has unsynced orders - checked in the app).

-- 1) Reconciliation per waiter: expected vs handed in
SELECT
  w."id"                                   AS waiter_id,
  w."name"                                 AS waiter,
  COALESCE(o.expected, 0)::int             AS expected_tickets,
  COALESCE(h.handed_in, 0)::int            AS handed_in_tickets,
  (COALESCE(h.handed_in, 0) - COALESCE(o.expected, 0))::int AS difference,   -- negative = tickets missing
  COALESCE(o.open_orders, 0)::int          AS open_orders,
  (c."id" IS NOT NULL)                     AS closed
FROM "Waiter" w
LEFT JOIN (
  SELECT od."waiterId",
         SUM(CASE WHEN od."type" = 'NORMAL' AND od."status" <> 'CANCELLED'
                  THEN i."quantity" * i."ticketCost" ELSE 0 END) AS expected,
         COUNT(DISTINCT od."id") FILTER (WHERE od."status" = 'IN_PREPARATION') AS open_orders
  FROM "Order" od
  LEFT JOIN "OrderItem" i ON i."orderId" = od."id"
  WHERE od."eventId" = :event_id
  GROUP BY od."waiterId"
) o ON o."waiterId" = w."id"
LEFT JOIN (
  SELECT "waiterId", SUM("quantity") AS handed_in
  FROM "TicketHandIn"
  WHERE "eventId" = :event_id
  GROUP BY "waiterId"
) h ON h."waiterId" = w."id"
LEFT JOIN "Closing" c ON c."waiterId" = w."id" AND c."eventId" = :event_id
WHERE o."waiterId" IS NOT NULL OR h."waiterId" IS NOT NULL
ORDER BY w."name";

-- 2) Drinks served per waiter and per drink (cancelled excluded; paid and free shown separately)
SELECT
  w."name"  AS waiter,
  d."name"  AS drink,
  SUM(CASE WHEN od."type" = 'NORMAL' THEN i."quantity" ELSE 0 END)::int AS paid_drinks,
  SUM(CASE WHEN od."type" = 'FREE'   THEN i."quantity" ELSE 0 END)::int AS free_drinks,
  SUM(i."quantity")::int                                                AS total_drinks
FROM "Order" od
JOIN "OrderItem" i ON i."orderId" = od."id"
JOIN "Drink" d     ON d."id" = i."drinkId"
JOIN "Waiter" w    ON w."id" = od."waiterId"
WHERE od."eventId" = :event_id AND od."status" <> 'CANCELLED'
GROUP BY w."name", d."name"
ORDER BY w."name", d."name";

-- 3) Event-wide summary per drink
SELECT
  d."name" AS drink,
  SUM(i."quantity")::int AS total_drinks,
  SUM(CASE WHEN od."type" = 'NORMAL' THEN i."quantity" * i."ticketCost" ELSE 0 END)::int AS tickets
FROM "Order" od
JOIN "OrderItem" i ON i."orderId" = od."id"
JOIN "Drink" d     ON d."id" = i."drinkId"
WHERE od."eventId" = :event_id AND od."status" <> 'CANCELLED'
GROUP BY d."name"
ORDER BY total_drinks DESC;
