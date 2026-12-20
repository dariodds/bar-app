import { useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError, type MenuRow, type OrderType, type Waiter } from './api';
import { errorMessage, store, uuid } from './util';

type Props = { eventId: number; workstation: string; waiters: Waiter[]; menu: MenuRow[] };
type Saved = { id: string; orderNumber: string; waiterName: string; tickets: number; at: number };
type LastOrder = { waiterId: number; counts: Record<number, number> };

const UNDO_SECONDS = 60;

function counterKey(eventId: number, ws: string) {
  return `bar.counter.${eventId}.${ws}`;
}
function formatNumber(ws: string, n: number) {
  return `${ws}-${String(n).padStart(3, '0')}`;
}

export function OrderEntry({ eventId, workstation, waiters, menu }: Props) {
  const [waiterId, setWaiterId] = useState<number | null>(null);
  const [counts, setCounts] = useState<Record<number, number>>({});
  const [table, setTable] = useState('');
  const [type, setType] = useState<OrderType>('NORMAL');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<Saved | null>(null);
  const [now, setNow] = useState(Date.now());
  const lastOrder = useRef<LastOrder | null>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const byCategory = useMemo(() => {
    const groups = new Map<string, MenuRow[]>();
    for (const row of menu) {
      const list = groups.get(row.drink.category) ?? [];
      list.push(row);
      groups.set(row.drink.category, list);
    }
    return [...groups];
  }, [menu]);

  const lines = menu.filter((m) => (counts[m.drinkId] ?? 0) > 0);
  const totalDrinks = lines.reduce((s, m) => s + counts[m.drinkId], 0);
  const totalTickets = type === 'FREE' ? 0 : lines.reduce((s, m) => s + counts[m.drinkId] * m.ticketCost, 0);
  const waiter = waiters.find((w) => w.id === waiterId);

  const change = (drinkId: number, delta: number) =>
    setCounts((c) => {
      const next = Math.max(0, Math.min(50, (c[drinkId] ?? 0) + delta));
      const copy = { ...c };
      if (next === 0) delete copy[drinkId];
      else copy[drinkId] = next;
      return copy;
    });

  const reset = () => {
    setWaiterId(null);
    setCounts({});
    setTable('');
    setType('NORMAL');
    setError('');
  };

  const confirm = async () => {
    if (!waiter || totalDrinks === 0 || sending) return;
    setSending(true);
    setError('');
    const id = uuid();
    const key = counterKey(eventId, workstation);
    let n = parseInt(store.get(key) ?? '0', 10) + 1;
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          const res = await api.createOrder({
            id,
            eventId,
            waiterId: waiter.id,
            workstation,
            orderNumber: formatNumber(workstation, n),
            type,
            tableNumber: table.trim() || undefined,
            createdAtClient: new Date().toISOString(),
            items: lines.map((m) => ({ drinkId: m.drinkId, quantity: counts[m.drinkId] })),
          });
          store.set(key, String(n));
          lastOrder.current = { waiterId: waiter.id, counts: { ...counts } };
          setSaved({ id: res.id, orderNumber: res.orderNumber, waiterName: waiter.name, tickets: totalTickets, at: Date.now() });
          reset();
          break;
        } catch (e) {
          // Order number already used (e.g. browser data was cleared): take the next one
          if (e instanceof ApiError && e.status === 409 && attempt < 20) {
            n += 1;
            continue;
          }
          throw e;
        }
      }
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 0
          ? 'NOT SAVED: server not reachable. The order is still on screen, try again.'
          : `NOT SAVED: ${errorMessage(e)}`,
      );
    } finally {
      setSending(false);
    }
  };

  const undo = async () => {
    if (!saved) return;
    try {
      await api.cancel(saved.id, workstation, 'ENTRY_ERROR', 'undo');
      setSaved(null);
    } catch (e) {
      setError(`Undo failed: ${errorMessage(e)}`);
    }
  };

  const repeat = () => {
    if (!lastOrder.current) return;
    setWaiterId(lastOrder.current.waiterId);
    setCounts({ ...lastOrder.current.counts });
  };

  const undoLeft = saved ? UNDO_SECONDS - Math.floor((now - saved.at) / 1000) : 0;

  return (
    <div className="entry">
      {saved && undoLeft > 0 && (
        <div className="banner ok">
          <span>
            Saved <b>{saved.orderNumber}</b> for {saved.waiterName} ({saved.tickets} tickets)
          </span>
          <button className="btn small" onClick={undo}>
            Undo ({undoLeft}s)
          </button>
        </div>
      )}
      {error && <div className="banner err">{error}</div>}

      <h2>1. Waiter</h2>
      <div className="grid waiters">
        {waiters.map((w) => (
          <button key={w.id} className={`tile ${w.id === waiterId ? 'selected' : ''}`} onClick={() => setWaiterId(w.id)}>
            {w.name}
          </button>
        ))}
      </div>

      <h2>2. Drinks</h2>
      {byCategory.map(([category, rows]) => (
        <div key={category}>
          <h3>{category}</h3>
          <div className="grid drinks">
            {rows.map((m) => {
              const qty = counts[m.drinkId] ?? 0;
              return (
                <div key={m.id} className={`drink ${qty > 0 ? 'active' : ''} ${m.available ? '' : 'unavailable'}`}>
                  <button className="drink-main" disabled={!m.available} onClick={() => change(m.drinkId, 1)}>
                    <span className="drink-name">{m.drink.name}</span>
                    <span className="drink-cost">{m.ticketCost} ticket{m.ticketCost === 1 ? '' : 's'}</span>
                    {qty > 0 && <span className="qty">{qty}</span>}
                  </button>
                  {qty > 0 && (
                    <button className="minus" onClick={() => change(m.drinkId, -1)} aria-label={`Remove one ${m.drink.name}`}>
                      −
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ))}

      <div className="bar">
        <div className="bar-info">
          <input className="table-input" placeholder="Table (optional)" value={table} onChange={(e) => setTable(e.target.value)} maxLength={20} />
          <label className="free">
            <input type="checkbox" checked={type === 'FREE'} onChange={(e) => setType(e.target.checked ? 'FREE' : 'NORMAL')} />
            Free (no tickets)
          </label>
          <span className="total">
            {totalDrinks} drink{totalDrinks === 1 ? '' : 's'} · <b>{totalTickets}</b> tickets
          </span>
        </div>
        <div className="bar-actions">
          <button className="btn" onClick={repeat} disabled={!lastOrder.current}>Repeat last</button>
          <button className="btn" onClick={reset} disabled={sending}>Clear</button>
          <button className="btn primary" onClick={confirm} disabled={!waiter || totalDrinks === 0 || sending}>
            {sending ? 'Saving...' : waiter ? `Confirm for ${waiter.name}` : 'Pick a waiter'}
          </button>
        </div>
      </div>
    </div>
  );
}
