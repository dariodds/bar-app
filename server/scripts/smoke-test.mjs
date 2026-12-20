// End-to-end API check. Only touches TEST data (event/waiters whose name starts with "TEST").
// Usage: node scripts/smoke-test.mjs [baseUrl]      (default http://localhost:3000)
import { randomUUID } from 'node:crypto';

const base = process.argv[2] ?? 'http://localhost:3000';
let failures = 0;

const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  ' + extra}`);
  if (!ok) failures++;
};
const call = async (method, path, body) => {
  const res = await fetch(base + path, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch {}
  return { status: res.status, json };
};
const now = () => new Date().toISOString();

const health = await call('GET', '/api/health');
check('health ok', health.status === 200, JSON.stringify(health));

const events = (await call('GET', '/api/events')).json ?? [];
const event = events.find((e) => e.name.startsWith('TEST'));
if (!event) { console.log('No TEST event found. Run the seed first (npm run seed).'); process.exit(1); }
const waiters = ((await call('GET', '/api/waiters')).json ?? []).filter((w) => w.name.startsWith('TEST'));
const waiter = waiters[0];
const menu = (await call('GET', `/api/events/${event.id}/menu`)).json ?? [];
check('menu loaded', menu.length > 0 && !!waiter);

const beer = menu[0];
const orderId = randomUUID();
const order = {
  id: orderId, eventId: event.id, waiterId: waiter.id, workstation: 'T',
  orderNumber: `T-${Date.now()}`, createdAtClient: now(),
  items: [{ drinkId: beer.drinkId, quantity: 2 }, { drinkId: beer.drinkId, quantity: 1 }], // repeated drink gets merged
};

const first = await call('POST', '/api/orders', order);
check('order created (201)', first.status === 201 && first.json?.duplicate === false, JSON.stringify(first));
const second = await call('POST', '/api/orders', order);
check('same order again is accepted as duplicate (200)', second.status === 200 && second.json?.duplicate === true, JSON.stringify(second));

const open = (await call('GET', `/api/events/${event.id}/orders?status=IN_PREPARATION`)).json ?? [];
const mine = open.filter((o) => o.id === orderId);
check('exactly one copy stored', mine.length === 1);
check('lines merged and cost copied from menu', mine[0]?.items.length === 1 && mine[0].items[0].quantity === 3 && mine[0].items[0].ticketCost === beer.ticketCost, JSON.stringify(mine[0]?.items));

const closeEarly = await call('POST', `/api/events/${event.id}/waiters/${waiter.id}/close`, {});
check('closing is refused while an order is in preparation (409)', closeEarly.status === 409, JSON.stringify(closeEarly));

const d1 = await call('POST', `/api/orders/${orderId}/deliver`, { workstation: 'T' });
check('deliver works', d1.status === 200 && d1.json?.changed === true, JSON.stringify(d1));
const d2 = await call('POST', `/api/orders/${orderId}/deliver`, { workstation: 'T' });
check('deliver repeated is harmless', d2.status === 200 && d2.json?.changed === false, JSON.stringify(d2));

const handId = randomUUID();
const hand = { id: handId, eventId: event.id, waiterId: waiter.id, quantity: 4, workstation: 'T', createdAtClient: now() };
const h1 = await call('POST', '/api/hand-ins', hand);
const h2 = await call('POST', '/api/hand-ins', hand);
check('hand-in created, repeat is a duplicate', h1.status === 201 && h2.status === 200 && h2.json?.duplicate === true, JSON.stringify([h1, h2]));

const report = (await call('GET', `/api/events/${event.id}/report`)).json;
const row = report?.waiters?.find((w) => w.waiterId === waiter.id);
check('report has the waiter row', !!row, JSON.stringify(report));
if (row) console.log('      report row:', JSON.stringify(row));

const c1 = await call('POST', `/api/orders/${orderId}/cancel`, { reason: 'ENTRY_ERROR', note: 'smoke test', workstation: 'T' });
check('cancel works', c1.status === 200 && c1.json?.changed === true, JSON.stringify(c1));
const c2 = await call('POST', `/api/orders/${orderId}/cancel`, { reason: 'ENTRY_ERROR', workstation: 'T' });
check('cancel repeated is harmless', c2.status === 200 && c2.json?.changed === false, JSON.stringify(c2));

const bad = await call('POST', '/api/orders', { ...order, id: randomUUID(), orderNumber: 'X', items: [{ drinkId: 999999, quantity: 1 }] });
check('unknown drink is rejected (422)', bad.status === 422, JSON.stringify(bad));

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
