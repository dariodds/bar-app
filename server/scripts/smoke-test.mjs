// End-to-end API check. Every run creates its OWN fresh "TEST run ..." event, so it never depends on (or damages)
// the state of your other test data. It only copies the drink list from an existing TEST event.
// Usage: node scripts/smoke-test.mjs [baseUrl]      (default http://localhost:3000)
import { randomUUID } from 'node:crypto';

const base = process.argv[2] ?? 'http://localhost:3000';
let failures = 0;

const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  ' + extra}`);
  if (!ok) failures++;
};
/** A prerequisite: if it fails, the steps after it would only produce confusing follow-up failures. */
const need = (name, ok, extra = '') => {
  check(name, ok, extra);
  if (!ok) {
    console.log('\nStopping here: the next steps depend on this one.');
    process.exit(1);
  }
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
const stamp = Date.now();

// ---------- setup: health, a fresh event with a copied drink list ----------
const health = await call('GET', '/api/health');
need('health ok', health.status === 200, JSON.stringify(health));

const events = (await call('GET', '/api/events')).json ?? [];
const candidates = events
  .filter((e) => e.name.startsWith('TEST'))
  .sort((a, b) => (b.name === 'TEST Event') - (a.name === 'TEST Event')); // prefer the seeded one
let source = null;
for (const e of candidates) {
  const m = (await call('GET', `/api/events/${e.id}/menu`)).json ?? [];
  if (m.length > 0) { source = e; break; }
}
if (!source) { console.log('No TEST event with drinks found. Run the seed first (npm run seed).'); process.exit(1); }

const ev = (await call('POST', '/api/events', { name: `TEST run ${stamp}`, date: new Date().toISOString().slice(0, 10) })).json;
need('fresh test event created', typeof ev?.id === 'number' && ev.active === true, JSON.stringify(ev));
const copied = await call('POST', `/api/events/${ev.id}/menu/copy`, { fromEventId: source.id });
const menu = (await call('GET', `/api/events/${ev.id}/menu`)).json ?? [];
need(`drink list copied from "${source.name}"`, copied.status === 200 && menu.length > 0, JSON.stringify(copied));

const beer = menu[0];
const other = menu.find((m) => m.drinkId !== beer.drinkId) ?? beer;

// ---------- orders ----------
const orderId = randomUUID();
const order = {
  id: orderId, eventId: ev.id, workstation: 'T',
  orderNumber: `T-${stamp}`, createdAtClient: now(),
  items: [{ drinkId: beer.drinkId, quantity: 2 }, { drinkId: beer.drinkId, quantity: 1 }], // repeated drink gets merged
};
const first = await call('POST', '/api/orders', order);
need('order created (201)', first.status === 201 && first.json?.duplicate === false, JSON.stringify(first));
const second = await call('POST', '/api/orders', order);
check('same order again is accepted as duplicate (200)', second.status === 200 && second.json?.duplicate === true, JSON.stringify(second));

const open = (await call('GET', `/api/events/${ev.id}/orders?status=IN_PREPARATION`)).json ?? [];
const mine = open.filter((o) => o.id === orderId);
check('exactly one copy stored', mine.length === 1, `found ${mine.length}`);
check('lines merged and cost copied from the menu', mine[0]?.items.length === 1 && mine[0].items[0].quantity === 3 && mine[0].items[0].ticketCost === beer.ticketCost, JSON.stringify(mine[0]?.items));

const closeEarly = await call('POST', `/api/events/${ev.id}/close`, {});
check('closing the event is refused while an order is in preparation (409)', closeEarly.status === 409, JSON.stringify(closeEarly));
const deact = await call('PATCH', `/api/events/${ev.id}`, { active: false });
if (deact.status !== 409) await call('PATCH', `/api/events/${ev.id}`, { active: true }); // undo, in case of a bug
check('an event with an order in preparation cannot be deactivated (409)', deact.status === 409, JSON.stringify(deact));

const d1 = await call('POST', `/api/orders/${orderId}/deliver`, { workstation: 'T' });
check('deliver works', d1.status === 200 && d1.json?.changed === true, JSON.stringify(d1));
const d2 = await call('POST', `/api/orders/${orderId}/deliver`, { workstation: 'T' });
check('deliver repeated is harmless', d2.status === 200 && d2.json?.changed === false, JSON.stringify(d2));

// a second order that stays valid, so the closing has something to count
const order2 = { id: randomUUID(), eventId: ev.id, workstation: 'T', orderNumber: `T-${stamp}-2`, createdAtClient: now(), items: [{ drinkId: other.drinkId, quantity: 2 }] };
const o2 = await call('POST', '/api/orders', order2);
const o2d = await call('POST', `/api/orders/${order2.id}/deliver`, { workstation: 'T' });
check('second order created and delivered', o2.status === 201 && o2d.json?.changed === true, JSON.stringify([o2, o2d]));
const expected = 2 * other.ticketCost;

const hand = { id: randomUUID(), eventId: ev.id, quantity: 4, workstation: 'T', createdAtClient: now() };
const h1 = await call('POST', '/api/hand-ins', hand);
const h2 = await call('POST', '/api/hand-ins', hand);
check('hand-in created, repeat is a duplicate', h1.status === 201 && h2.status === 200 && h2.json?.duplicate === true, JSON.stringify([h1, h2]));

const c1 = await call('POST', `/api/orders/${orderId}/cancel`, { reason: 'ENTRY_ERROR', note: 'smoke test', workstation: 'T' });
check('cancel works', c1.status === 200 && c1.json?.changed === true, JSON.stringify(c1));
const c2 = await call('POST', `/api/orders/${orderId}/cancel`, { reason: 'ENTRY_ERROR', workstation: 'T' });
check('cancel repeated is harmless', c2.status === 200 && c2.json?.changed === false, JSON.stringify(c2));

const sum = (await call('GET', `/api/events/${ev.id}/report`)).json?.summary;
check('report: expected tickets only count the order that was not cancelled', sum?.expectedTickets === expected, JSON.stringify(sum));
check('report: hand-ins, order counts and difference', sum?.handedInTickets === 4 && sum?.orders === 1 && sum?.cancelledOrders === 1 && sum?.openOrders === 0 && sum?.difference === 4 - expected, JSON.stringify(sum));

if (other.drinkId !== beer.drinkId) {
  const perDrink = (await call('GET', `/api/events/${ev.id}/report`)).json?.perDrink ?? [];
  const beerRow = perDrink.find((r) => r.drink === beer.drink.name);
  const otherRow = perDrink.find((r) => r.drink === other.drink.name);
  check('per drink: a fully cancelled drink shows ordered 3, cancelled 3, served 0, 0 tickets', beerRow?.orderedDrinks === 3 && beerRow?.cancelledDrinks === 3 && beerRow?.totalDrinks === 0 && beerRow?.tickets === 0, JSON.stringify(beerRow));
  check('per drink: a delivered drink shows ordered 2, served 2 and its tickets', otherRow?.orderedDrinks === 2 && otherRow?.cancelledDrinks === 0 && otherRow?.totalDrinks === 2 && otherRow?.tickets === expected, JSON.stringify(otherRow));
}

const bad = await call('POST', '/api/orders', { ...order, id: randomUUID(), orderNumber: `T-${stamp}-x`, items: [{ drinkId: 999999, quantity: 1 }] });
check('unknown drink is rejected (422)', bad.status === 422, JSON.stringify(bad));

// ---------- events, drinks and menu management ----------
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

const copy = await call('POST', `/api/events/${newEvent.id}/menu/copy`, { fromEventId: ev.id });
check('menu copied from another event', copy.status === 200 && copy.json?.added === menu.length, JSON.stringify(copy));
const newMenu = (await call('GET', `/api/events/${newEvent.id}/menu`)).json ?? [];
check('copied menu has the right size', newMenu.length === menu.length + 1, `got ${newMenu.length}`);
const reorder = await call('PUT', `/api/events/${newEvent.id}/menu/order`, { drinkIds: newMenu.map((m) => m.drinkId).reverse() });
const reordered = (await call('GET', `/api/events/${newEvent.id}/menu`)).json ?? [];
check('menu order changed', reorder.status === 200 && reordered[0]?.drinkId === newMenu.at(-1)?.drinkId, JSON.stringify(reordered.map((m) => m.drinkId)));

const used = await call('DELETE', `/api/events/${ev.id}/menu/${beer.drinkId}`);
check('a drink that was already ordered cannot be removed from the menu (409)', used.status === 409 && /already ordered/.test(used.json?.error ?? ''), JSON.stringify(used));
const removed = await call('DELETE', `/api/events/${newEvent.id}/menu/${drink.json.id}`);
check('an unused drink can be removed from the menu', removed.status === 200, JSON.stringify(removed));

const delBusy = await call('DELETE', `/api/events/${ev.id}`);
check('an event with orders cannot be deleted (409)', delBusy.status === 409);
const delNew = await call('DELETE', `/api/events/${newEvent.id}`);
check('an empty test event can be deleted', delNew.status === 200, JSON.stringify(delNew));
await call('PATCH', `/api/drinks/${drink.json.id}`, { active: false }); // keep the catalogue tidy

// ---------- order list (verification screen) ----------
const listRes = await call('GET', `/api/events/${ev.id}/order-list`);
const orderList = Array.isArray(listRes.json) ? listRes.json : [];
const listReport = (await call('GET', `/api/events/${ev.id}/report`)).json?.summary;
check('order list: every order of the event is listed', listRes.status === 200 && orderList.length === listReport?.orders + listReport?.cancelledOrders, `${orderList.length} listed, report ${listReport?.orders}+${listReport?.cancelledOrders}`);
check('order list: drink counts of the orders that count add up to the report', orderList.filter((o) => o.status !== 'CANCELLED').reduce((n, o) => n + o.drinks, 0) === listReport?.drinks, JSON.stringify(orderList));
check('order list: cancelled orders are marked', orderList.some((o) => o.status === 'CANCELLED') && orderList.every((o) => typeof o.orderNumber === 'string'));
check('order list: workstation and date time are present, newest first', orderList.every((o) => typeof o.workstation === 'string' && !Number.isNaN(Date.parse(o.createdAtClient))) && orderList.every((o, i) => i === 0 || Date.parse(orderList[i - 1].createdAtClient) >= Date.parse(o.createdAtClient)), JSON.stringify(orderList.map((o) => [o.workstation, o.createdAtClient])));

// ---------- hand-in correction ----------
const extraHand = { ...hand, id: randomUUID(), quantity: 7 };
const extraRes = await call('POST', '/api/hand-ins', extraHand);
check('extra hand-in created', extraRes.status === 201, JSON.stringify(extraRes));
const delHand = await call('DELETE', `/api/hand-ins/${extraHand.id}`);
check('a hand-in can be removed again', delHand.status === 200, JSON.stringify(delHand));
const afterDel = (await call('GET', `/api/events/${ev.id}/report`)).json?.summary;
check('removing a hand-in changes the total back', afterDel?.handedInTickets === 4, JSON.stringify(afterDel));
const delUnknown = await call('DELETE', `/api/hand-ins/${randomUUID()}`);
check('removing an unknown hand-in gives 404', delUnknown.status === 404);

// ---------- closing the event (last, because nothing can change afterwards) ----------
const closed = await call('POST', `/api/events/${ev.id}/close`, { comment: 'smoke test' });
check('event closes with the right figures', closed.status === 201 && closed.json?.expectedTickets === expected && closed.json?.handedInTickets === 4 && closed.json?.difference === 4 - expected, JSON.stringify(closed));
const closedAgain = await call('POST', `/api/events/${ev.id}/close`, {});
check('closing twice is refused (409)', closedAgain.status === 409);
const afterHand = await call('POST', '/api/hand-ins', { ...hand, id: randomUUID() });
check('no hand-ins after closing (409)', afterHand.status === 409, JSON.stringify(afterHand));
const afterOrder = await call('POST', '/api/orders', { ...order, id: randomUUID(), orderNumber: `T-${stamp}-c` });
check('no orders after closing (409)', afterOrder.status === 409, JSON.stringify(afterOrder));
const afterCancel = await call('POST', `/api/orders/${order2.id}/cancel`, { reason: 'OTHER', workstation: 'T' });
check('no cancelling after closing (409)', afterCancel.status === 409, JSON.stringify(afterCancel));
const afterMenu = await call('PATCH', `/api/events/${ev.id}/menu/${beer.drinkId}`, { ticketCost: 9 });
check('no drink list changes after closing (409)', afterMenu.status === 409, JSON.stringify(afterMenu));
const closedSum = (await call('GET', `/api/events/${ev.id}/report`)).json?.summary;
check('report shows the event as closed', closedSum?.closed === true, JSON.stringify(closedSum));
const delClosed = await call('DELETE', `/api/hand-ins/${hand.id}`);
check('no removing hand-ins after closing (409)', delClosed.status === 409, JSON.stringify(delClosed));

// ---------- reopen ----------
const notClosed = await call('POST', `/api/events/${newEvent.id}/reopen`);
check('reopening an event that is not closed is refused (409)', notClosed.status === 409 || notClosed.status === 404, JSON.stringify(notClosed));
const reopened = await call('POST', `/api/events/${ev.id}/reopen`);
check('reopen works', reopened.status === 200 && reopened.json?.ok === true, JSON.stringify(reopened));
const reopenedSum = (await call('GET', `/api/events/${ev.id}/report`)).json;
check('after reopening the event is open again and keeps its orders and hand-ins', reopenedSum?.summary?.closed === false && reopenedSum?.closing === null && reopenedSum?.summary?.handedInTickets === 4 && reopenedSum?.summary?.expectedTickets === expected, JSON.stringify(reopenedSum?.summary));
const reopenedAgain = await call('POST', `/api/events/${ev.id}/reopen`);
check('reopening twice is refused (409)', reopenedAgain.status === 409);
const lateHand = await call('POST', '/api/hand-ins', { ...hand, id: randomUUID(), quantity: 2 });
check('hand-ins are possible again after reopening', lateHand.status === 201, JSON.stringify(lateHand));
const closedTwice = await call('POST', `/api/events/${ev.id}/close`, { comment: 'closed again' });
check('the event can be closed again with the new figures', closedTwice.status === 201 && closedTwice.json?.handedInTickets === 6 && closedTwice.json?.difference === 6 - expected, JSON.stringify(closedTwice));

await call('PATCH', `/api/events/${ev.id}`, { active: false }); // tidy: finished test events leave the pickers

console.log(failures === 0 ? '\nALL CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
