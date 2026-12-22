import { useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError, type MenuRow } from './api';
import { errorMessage, store, uuid } from './util';

type Props = { eventId: number; workstation: string; menu: MenuRow[] };
type Saved = { id: string; orderNumber: string; tickets: number; at: number };
type LastOrder = { counts: Record<number, number> };

const UNDO_SECONDS = 60;

function counterKey(eventId: number, ws: string) {
  return `bar.counter.${eventId}.${ws}`;
}
function formatNumber(ws: string, n: number) {
  return `${ws}-${String(n).padStart(3, '0')}`;
}

export function OrderEntry({ eventId, workstation, menu }: Props) {
  const [category, setCategory] = useState('');
  const [counts, setCounts] = useState<Record<number, number>>({});
  const [sending, setSending] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState<Saved | null>(null);
  const [now, setNow] = useState(Date.now());
  const lastOrder = useRef<LastOrder | null>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // "Really clear?" is only valid for 4 seconds, and not any more once the order changes
  useEffect(() => {
    if (!confirmClear) return;
    const t = setTimeout(() => setConfirmClear(false), 4000);
    return () => clearTimeout(t);
  }, [confirmClear]);
  useEffect(() => {
    setConfirmClear(false);
  }, [counts]);

  const byCategory = useMemo(() => {
    const groups = new Map<string, MenuRow[]>();
    for (const row of menu) {
      const list = groups.get(row.drink.category) ?? [];
      list.push(row);
      groups.set(row.drink.category, list);
    }
    return [...groups];
  }, [menu]);

  const current = byCategory.find(([c]) => c === category) ?? byCategory[0];
  const currentRows = current ? current[1] : [];
  const countIn = (rows: MenuRow[]) => rows.reduce((sum, m) => sum + (counts[m.drinkId] ?? 0), 0);

  const lines = menu.filter((m) => (counts[m.drinkId] ?? 0) > 0);
  const totalDrinks = lines.reduce((s, m) => s + counts[m.drinkId], 0);
  const totalTickets = lines.reduce((s, m) => s + counts[m.drinkId] * m.ticketCost, 0);

  const change = (drinkId: number, delta: number) =>
    setCounts((c) => {
      const next = Math.max(0, Math.min(50, (c[drinkId] ?? 0) + delta));
      const copy = { ...c };
      if (next === 0) delete copy[drinkId];
      else copy[drinkId] = next;
      return copy;
    });

  const reset = () => {
    setCounts({});
    setError('');
  };

  const confirm = async () => {
    if (totalDrinks === 0 || sending) return;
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
            workstation,
            orderNumber: formatNumber(workstation, n),
            createdAtClient: new Date().toISOString(),
            items: lines.map((m) => ({ drinkId: m.drinkId, quantity: counts[m.drinkId] })),
          });
          store.set(key, String(n));
          lastOrder.current = { counts: { ...counts } };
          setSaved({ id: res.id, orderNumber: res.orderNumber, tickets: totalTickets, at: Date.now() });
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
    setCounts({ ...lastOrder.current.counts });
  };

  const undoLeft = saved ? UNDO_SECONDS - Math.floor((now - saved.at) / 1000) : 0;

  return (
    <div className="entry">
      <aside className="order-panel">
        <div className="panel-title">
          <h2>Order</h2>
          <span className="muted">
            {totalDrinks} drink{totalDrinks === 1 ? '' : 's'}
          </span>
        </div>

        <div className="order-lines">
          {lines.length === 0 && <p className="muted empty">Tap a drink to add it.</p>}
          {lines.map((m) => (
            <div key={m.drinkId} className="order-line">
              <div className="line-name">
                <b>{m.drink.name}</b>
                <span className="muted small-text">{counts[m.drinkId] * m.ticketCost} ticket{counts[m.drinkId] * m.ticketCost === 1 ? "" : "s"}</span>
              </div>
              <div className="stepper">
                <button onClick={() => change(m.drinkId, -1)} aria-label={`One less ${m.drink.name}`}>−</button>
                <span className="step-qty">{counts[m.drinkId]}</span>
                <button onClick={() => change(m.drinkId, 1)} aria-label={`One more ${m.drink.name}`}>+</button>
              </div>
            </div>
          ))}
        </div>

        {saved && undoLeft > 0 && (
          <div className="banner ok">
            <span>
              Saved <b>{saved.orderNumber}</b> ({saved.tickets} tickets)
            </span>
            <button className="btn small" onClick={undo}>
              Undo ({undoLeft}s)
            </button>
          </div>
        )}
        {error && <div className="banner err">{error}</div>}

        <div className="order-total">
          <span>Tickets</span>
          <b>{totalTickets}</b>
        </div>
        <button className="btn primary confirm-btn" onClick={confirm} disabled={totalDrinks === 0 || sending}>
          {sending ? 'Saving...' : totalDrinks === 0 ? 'Add drinks' : 'Confirm order'}
        </button>
        <div className="panel-actions">
          <button className="btn" onClick={repeat} disabled={!lastOrder.current}>Repeat last</button>
          <button
            className={`btn clear-btn ${confirmClear ? 'danger' : ''}`}
            onClick={() => {
              if (confirmClear) reset();
              else setConfirmClear(true);
            }}
            disabled={sending || totalDrinks === 0}
          >
            {confirmClear ? 'Really clear?' : 'Clear'}
          </button>
        </div>
      </aside>

      <section className="picker-area">
        <div className="cat-bar seg">
          {byCategory.map(([c, rows]) => {
            const n = countIn(rows);
            return (
              <button key={c} className={`btn ${current && current[0] === c ? 'primary' : ''}`} onClick={() => setCategory(c)}>
                {c}
                {n > 0 && <span className="cat-badge">{n}</span>}
              </button>
            );
          })}
        </div>
        <div className="drink-grid">
          {currentRows.map((m) => {
            const qty = counts[m.drinkId] ?? 0;
            return (
              <button
                key={m.id}
                className={`drink ${qty > 0 ? 'active' : ''} ${m.available ? '' : 'unavailable'}`}
                disabled={!m.available}
                onClick={() => change(m.drinkId, 1)}
              >
                <span className="drink-name">{m.drink.name}</span>
                <span className="drink-cost">{m.ticketCost} ticket{m.ticketCost === 1 ? '' : 's'}</span>
                {qty > 0 && <span className="qty">{qty}</span>}
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
