import { useCallback, useEffect, useState } from 'react';
import { api, type CancelReason, type OrderRow } from './api';
import { useLiveUpdates } from './hooks';
import { errorMessage, minutesSince, store } from './util';

const REASONS: [CancelReason, string][] = [
  ['CUSTOMER_REQUEST', 'Customer changed their mind'],
  ['DRINK_UNAVAILABLE', 'Drink not available'],
  ['ENTRY_ERROR', 'Entry error'],
  ['NEVER_COLLECTED', 'Never collected'],
  ['OTHER', 'Other'],
];

type Props = { eventId: number; workstation: string };

export function OpenOrders({ eventId, workstation }: Props) {
  const [view, setView] = useState<'open' | 'delivered'>('open');
  const [onlyMine, setOnlyMine] = useState(store.get('bar.onlyMine') === '1');
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState<OrderRow | null>(null);
  const [reason, setReason] = useState<CancelReason>('CUSTOMER_REQUEST');
  const [note, setNote] = useState('');

  const load = useCallback(async () => {
    try {
      const ws = onlyMine ? workstation : undefined;
      const rows =
        view === 'open'
          ? await api.orders(eventId, { status: 'IN_PREPARATION', workstation: ws, sort: 'asc', limit: 300 })
          : await api.orders(eventId, { status: 'DELIVERED', workstation: ws, sort: 'desc', limit: 30 });
      setOrders(rows);
      setError('');
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [eventId, view, onlyMine, workstation]);

  useEffect(() => {
    load();
    const t = setInterval(load, 5000); // safety net next to the live updates
    return () => clearInterval(t);
  }, [load]);
  useLiveUpdates(load);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, []);

  const chooseScope = (mine: boolean) => {
    setOnlyMine(mine);
    store.set('bar.onlyMine', mine ? '1' : '0');
  };

  const deliver = async (o: OrderRow) => {
    setBusy(o.id);
    try {
      await api.deliver(o.id, workstation);
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  const doCancel = async () => {
    if (!cancelling) return;
    setBusy(cancelling.id);
    try {
      await api.cancel(cancelling.id, workstation, reason, note.trim() || undefined);
      setCancelling(null);
      setNote('');
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="open">
      <div className="switch">
        <div className="seg">
          <button className={`btn ${view === 'open' ? 'primary' : ''}`} onClick={() => setView('open')}>
            In preparation {view === 'open' ? `(${orders.length})` : ''}
          </button>
          <button className={`btn ${view === 'delivered' ? 'primary' : ''}`} onClick={() => setView('delivered')}>
            Last delivered
          </button>
        </div>
        <span className="spacer" />
        <div className="seg">
          <button className={`btn ${!onlyMine ? 'primary' : ''}`} onClick={() => chooseScope(false)}>
            All workstations
          </button>
          <button className={`btn ${onlyMine ? 'primary' : ''}`} onClick={() => chooseScope(true)}>
            Only mine ({workstation})
          </button>
        </div>
      </div>
      {error && <div className="banner err">{error}</div>}
      {orders.length === 0 && <p className="muted">{view === 'open' ? 'Nothing waiting.' : 'No delivered orders yet.'}</p>}

      <div className="cards">
        {orders.map((o) => {
          const waiting = minutesSince(o.createdAtClient, now);
          const level = view === 'open' ? (waiting >= 10 ? 'late' : waiting >= 5 ? 'warn' : '') : '';
          return (
            <div key={o.id} className={`card ${level}`}>
              <div className="card-head">
                <b>{o.orderNumber}</b>
                {view === 'open' ? (
                  <span className={`pill ${level || ''}`}>{waiting} min</span>
                ) : (
                  <span className="pill muted">{new Date(o.createdAtClient).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                )}
              </div>
              <ul>
                {o.items.map((i) => (
                  <li key={i.id}>
                    <b>{i.quantity} ×</b> {i.drink.name}
                  </li>
                ))}
              </ul>
              <div className="muted small-text">
                WS {o.workstation}
              </div>
              <div className="card-actions">
                {view === 'open' && (
                  <button className="btn primary big" disabled={busy === o.id} onClick={() => deliver(o)}>
                    Picked up
                  </button>
                )}
                <button className="btn small" disabled={busy === o.id} onClick={() => setCancelling(o)}>
                  Cancel
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {cancelling && (
        <div className="modal-back">
          <div className="modal">
            <h2>Cancel {cancelling.orderNumber}?</h2>
            <p className="muted">{cancelling.items.map((i) => `${i.quantity} × ${i.drink.name}`).join(', ')}</p>
            {REASONS.map(([value, label]) => (
              <label key={value} className="radio">
                <input type="radio" name="reason" checked={reason === value} onChange={() => setReason(value)} />
                {label}
              </label>
            ))}
            <input className="note" placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
            <div className="modal-actions">
              <button className="btn" onClick={() => setCancelling(null)}>Keep order</button>
              <button className="btn danger" disabled={busy === cancelling.id} onClick={doCancel}>Cancel order</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
