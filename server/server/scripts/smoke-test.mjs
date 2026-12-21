// End-to-end API check. Only touches TEST data (an event whose name starts with "TEST").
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
const menu = (await call('GET', `/api/events/${event.id}/menu`)).json ?? [];
check('menu loaded', menu.length > 0);

const beer = menu[0];
const orderId = randomUUID();
const order = {
  id: orderId, eventId: event.id, workstation: 'T',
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

const closeEarly = await call('POST', `/api/events/${event.id}/close`, {});
check('closing the event is refused while an order is in preparation (409)', closeEarly.status === 409, JSON.stringify(closeEarly));

const deact = await call('PATCH', `/api/events/${event.id}`, { active: false });
if (deact.status !== 409) await call('PATCH', `/api/events/${event.id}`, { active: true }); // undo, in case of a bug
check('an event with an order in preparation cannot be deactivated (409)', deact.status === 409, JSON.stringify(deact));

const d1 = await call('POST', `/api/orders/${orderId}/deliver`, { workstation: 'T' });
check('deliver works', d1.status === 200 && d1.json?.changed === true, JSON.stringify(d1));
const d2 = await call('POST', `/api/orders/${orderId}/deliver`, { workstation: 'T' });
check('deliver repeated is harmless', d2.status === 200 && d2.json?.changed === false, JSON.stringify(d2));

const handId = randomUUID();
const hand = { id: handId, eventId: event.id, quantity: 4, workstation: 'T', createdAtClient: now() };
const h1 = await call('POST', '/api/hand-ins', hand);
const h2 = await call('POST', '/api/hand-ins', hand);
check('hand-in created, repeat is a duplicate', h1.status === 201 && h2.status === 200 && h2.json?.duplicate === true, JSON.stringify([h1, h2]));

const report = (await call('GET', `/api/events/${event.id}/report`)).json;
const sum = report?.summary;
check('report summary has expected and handed-in tickets', typeof sum?.expectedTickets === 'number' && sum?.handedInTickets >= 4, JSON.stringify(report));
if (sum) console.log('      summary:', JSON.stringify(sum));

const c1 = await call('POST', `/api/orders/${orderId}/cancel`, { reason: 'ENTRY_ERROR', note: 'smoke test', workstation: 'T' });
check('cancel works', c1.status === 200 && c1.json?.changed === true, JSON.stringify(c1));
const c2 = await call('POST', `/api/orders/${orderId}/cancel`, { reason: 'ENTRY_ERROR', workstation: 'T' });
check('cancel repeated is harmless', c2.status === 200 && c2.json?.changed === false, JSON.stringify(c2));

const bad = await call('POST', '/api/orders', { ...order, id: randomUUID(), orderNumber: 'X', items: [{ drinkId: 999999, quantity: 1 }] });
check('unknown drink is rejected (422)', bad.status === 422, JSON.stringify(bad));


// ---------- events, drinks and menu management (works on its own TEST event, removed again at the end) ----------
const stamp = Date.now();
const newEvent = (await call('POST', '/api/events', { name: `TEST smoke ${stamp}`, date: '2026-12-31' })).json;
check('event created', typeof newEvent?.id === 'number', JSON.stringify(newEvent));
const badDate = await call('POST', '/api/events', { name: 'TEST x', date: 'not-a-date' });
check('invalid event date is rejected (400)', badDate.status === 400);

const drink = await call('POST', '/api/drinks', { name: `TEST drink ${stamp}`, category: 'TEST' });
check('drink created', drink.status === 201, JSON.stringify(drink));
const dupDrink = await call('POST', '/api/drinks', { name: `TEST drink ${stamp}`, category: 'TEST' });
check('duplicate drink name is refused (409)', dupDrink.status === 409);

const add = await call('POST', `/api/events/${newEvent.id}/menu`, { drinkId: drink.json.id, ticketCost: 4 });
check('drink added to event menu', add.status === 201 && add.json?.ticketCost === 4, JSON.stringify(add));
const inactive = await call('PATCH', `/api/events/${newEvent.id}`, { active: false });
check('an empty event can be deactivated', inactive.status === 200 && inactive.json?.active === false, JSON.stringify(inactive));
const menuInactive = await call('POST', `/api/events/${newEvent.id}/menu`, { drinkId: drink.json.id, ticketCost: 9 });
check('drink list of an inactive event cannot be changed (409)', menuInactive.status === 409, JSON.stringify(menuInactive));
const orderInactive = await call('POST', '/api/orders', { ...order, id: randomUUID(), orderNumber: `T-${stamp}-i`, eventId: newEvent.id });
check('orders for an inactive event are refused (409)', orderInactive.status === 409, JSON.stringify(orderInactive));
const reactivated = await call('PATCH', `/api/events/${newEvent.id}`, { active: true });
check('event can be activated again', reactivated.status === 200 && reactivated.json?.active === true);

const addAgain = await call('POST', `/api/events/${newEvent.id}/menu`, { drinkId: drink.json.id, ticketCost: 4 });
check('same drink twice on a menu is refused (409)', addAgain.status === 409);
const upd = await call('PATCH', `/api/events/${newEvent.id}/menu/${drink.json.id}`, { ticketCost: 5, available: false });
check('ticket cost and availability changed', upd.status === 200 && upd.json?.ticketCost === 5 && upd.json?.available === false, JSON.stringify(upd));

const copy = await call('POST', `/api/events/${newEvent.id}/menu/copy`, { fromEventId: event.id });
check('menu copied from another event', copy.status === 200 && copy.json?.added === menu.length, JSON.stringify(copy));
const newMenu = (await call('GET', `/api/events/${newEvent.id}/menu`)).json ?? [];
check('copied menu has the right size', newMenu.length === menu.length + 1, `got ${newMenu.length}`);
const reorder = await call('PUT', `/api/events/${newEvent.id}/menu/order`, { drinkIds: newMenu.map((m) => m.drinkId).reverse() });
const reordered = (await call('GET', `/api/events/${newEvent.id}/menu`)).json ?? [];
check('menu order changed', reorder.status === 200 && reordered[0]?.drinkId === newMenu.at(-1)?.drinkId, JSON.stringify(reordered.map((m) => m.drinkId)));

const used = await call('DELETE', `/api/events/${event.id}/menu/${beer.drinkId}`);
check('a drink that was already ordered cannot be removed from the menu (409)', used.status === 409, JSON.stringify(used));
const removed = await call('DELETE', `/api/events/${newEvent.id}/menu/${drink.json.id}`);
check('an unused drink can be removed from the menu', removed.status === 200, JSON.stringify(removed));

const delBusy = await call('DELETE', `/api/events/${event.id}`);
check('an event with orders cannot be deleted (409)', delBusy.status === 409);
const delNew = await call('DELETE', `/api/events/${newEvent.id}`);
check('an empty test event can be deleted', delNew.status === 200, JSON.stringify(delNew));
await call('PATCH', `/api/drinks/${drink.json.id}`, { active: false }); // keep the catalogue tidy

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
