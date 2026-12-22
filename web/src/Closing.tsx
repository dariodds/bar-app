import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, type EventRow, type HandIn, type Report } from './api';
import { useLiveUpdates } from './hooks';
import { Kpi } from './Kpi';
import { errorMessage, uuid } from './util';

type Props = { event: EventRow | undefined; workstation: string; onChanged: () => void };

const nf = (n: number) => n.toLocaleString();
const KEYS = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '⌫', '0', 'C'];
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const dateTime = (iso: string) => new Date(iso).toLocaleString([], { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

function differenceText(d: number) {
  if (d === 0) return 'Balanced: expected and handed in are equal';
  return d < 0 ? `${-d} ticket${d === -1 ? '' : 's'} missing` : `${d} ticket${d === 1 ? '' : 's'} too many`;
}

/** Closing of one event: tickets handed in, comparison with the tickets expected from the orders, close / reopen. */
export function Closing({ event, workstation, onChanged }: Props) {
  const eventId = event?.id ?? null;
  const [report, setReport] = useState<Report | null>(null);
  const [handIns, setHandIns] = useState<HandIn[]>([]);
  const [amount, setAmount] = useState('');
  const [adding, setAdding] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState<string | null>(null);
  const [dialog, setDialog] = useState<'close' | 'reopen' | null>(null);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pendingId = useRef<string | null>(null); // same id when an entry is retried: the server ignores duplicates
  const eventRef = useRef(eventId);

  useEffect(() => {
    eventRef.current = eventId;
    setReport(null);
    setHandIns([]);
    setAmount('');
    setError('');
  }, [eventId]);

  const load = useCallback(async () => {
    const wanted = eventRef.current;
    if (wanted === null) return;
    try {
      const [r, h] = await Promise.all([api.report(wanted), api.handIns(wanted)]);
      if (eventRef.current === wanted) {
        setReport(r);
        setHandIns(h);
      }
    } catch (e) {
      setError(errorMessage(e));
    }
  }, []);
  useEffect(() => {
    load();
  }, [eventId, load]);
  useLiveUpdates((msg) => {
    if (['order_created', 'order_updated', 'handin_created', 'handin_deleted', 'event_closed', 'event_reopened'].includes(msg.type)) load();
  });

  useEffect(() => {
    if (!confirmRemove) return;
    const t = setTimeout(() => setConfirmRemove(null), 4000);
    return () => clearTimeout(t);
  }, [confirmRemove]);

  if (eventId === null || !event) return <p className="muted">No event selected.</p>;
  if (!report) return error ? <div className="banner err">{error}</div> : <p className="muted">Loading...</p>;

  const s = report.summary;
  const closing = report.closing;
  const closed = closing !== null;
  // A closed event shows the figures as they were recorded at closing
  const expected = closing ? closing.expectedTickets : s.expectedTickets;
  const handedIn = closing ? closing.handedInTickets : s.handedInTickets;
  const diff = closing ? closing.difference : s.difference;
  const tone = diff === 0 ? 'good' : diff < 0 ? 'bad' : 'warn';

  const press = (k: string) => {
    if (closed) return;
    if (k === 'C') setAmount('');
    else if (k === '⌫') setAmount((a) => a.slice(0, -1));
    else setAmount((a) => (a.length >= 5 ? a : a === '0' ? k : a + k));
  };

  const addHandIn = async () => {
    const quantity = parseInt(amount, 10);
    if (!quantity || adding) return;
    setAdding(true);
    setError('');
    pendingId.current ??= uuid();
    try {
      await api.createHandIn({
        id: pendingId.current,
        eventId,
        quantity,
        workstation,
        createdAtClient: new Date().toISOString(),
      });
      pendingId.current = null;
      setAmount('');
      await load();
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 0
          ? 'NOT SAVED: server not reachable. The number is still on screen, try again.'
          : `NOT SAVED: ${errorMessage(e)}`,
      );
    } finally {
      setAdding(false);
    }
  };

  const removeHandIn = async (id: string) => {
    if (confirmRemove !== id) {
      setConfirmRemove(id);
      return;
    }
    setConfirmRemove(null);
    try {
      await api.deleteHandIn(id);
      await load();
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await action();
      setDialog(null);
      setComment('');
      await load();
      onChanged();
    } catch (e) {
      setError(errorMessage(e));
      setDialog(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="closing">
      <aside className="order-panel hand-panel">
        <div className="panel-title">
          <h2>Tickets handed in</h2>
          <span className="muted">{handIns.length} entr{handIns.length === 1 ? 'y' : 'ies'}</span>
        </div>

        <div className={`amount ${amount ? '' : 'placeholder'}`}>{amount || '0'}</div>
        <div className="keypad">
          {KEYS.map((k) => (
            <button key={k} className={k === 'C' || k === '⌫' ? 'key alt' : 'key'} onClick={() => press(k)} disabled={closed}>
              {k}
            </button>
          ))}
        </div>
        <button className="btn primary confirm-btn" onClick={addHandIn} disabled={closed || adding || !parseInt(amount, 10)}>
          {adding ? 'Saving...' : closed ? 'Event is closed' : 'Add tickets'}
        </button>

        <div className="order-lines hand-list">
          {handIns.length === 0 && <p className="muted empty">Nothing handed in yet.</p>}
          {handIns.map((h) => (
            <div key={h.id} className="order-line">
              <div className="line-name">
                <b>{nf(h.quantity)} ticket{h.quantity === 1 ? '' : 's'}</b>
                <span className="muted small-text">{time(h.createdAtClient)} · {h.workstation}</span>
              </div>
              {!closed && (
                <button
                  className={`btn small ${confirmRemove === h.id ? 'danger' : ''}`}
                  onClick={() => removeHandIn(h.id)}
                >
                  {confirmRemove === h.id ? 'Sure?' : 'Remove'}
                </button>
              )}
            </div>
          ))}
        </div>
      </aside>

      <section className="closing-main">
        {error && <div className="banner err">{error}</div>}
        <div className="kpis three">
          <Kpi label={closed ? 'Expected tickets (at closing)' : 'Expected tickets'} value={nf(expected)} icon="orders" tint="accent" sub={`${nf(s.orders)} orders · ${nf(s.drinks)} drinks`} />
          <Kpi label="Handed in" value={nf(handedIn)} icon="tickets" tint="blue" sub={`${handIns.length} entr${handIns.length === 1 ? 'y' : 'ies'}`} />
          <Kpi label="Difference" value={diff > 0 ? `+${nf(diff)}` : nf(diff)} icon="scale" tint={diff === 0 ? 'ok' : diff < 0 ? 'danger' : 'warn'} tone={tone} sub={differenceText(diff)} />
        </div>

        <div className="closing-tables">
          <div className="panel">
            <h2>Drinks per type</h2>
            <div className="scroll">
              <table className="table">
                <thead>
                  <tr><th>Drink</th><th className="num">Served</th><th className="num">Tickets</th></tr>
                </thead>
                <tbody>
                  {report.perDrink.map((d) => (
                    <tr key={d.drink}>
                      <td><b>{d.drink}</b> <span className="muted small-text">{d.category}</span></td>
                      <td className="num">{nf(d.totalDrinks)}</td>
                      <td className="num">{nf(d.tickets)}</td>
                    </tr>
                  ))}
                  {report.perDrink.length === 0 && <tr><td colSpan={3} className="muted">No orders yet.</td></tr>}
                </tbody>
                <tfoot>
                  <tr><td>Total</td><td className="num">{nf(s.drinks)}</td><td className="num">{nf(s.expectedTickets)}</td></tr>
                </tfoot>
              </table>
            </div>
          </div>
          <div className="panel">
            <h2>By workstation</h2>
            <div className="scroll">
              <table className="table">
                <thead>
                  <tr><th>Workstation</th><th className="num">Orders</th><th className="num">Drinks</th><th className="num">Tickets</th></tr>
                </thead>
                <tbody>
                  {report.perWorkstation.map((w) => (
                    <tr key={w.workstation}>
                      <td><b>{w.workstation}</b></td>
                      <td className="num">{nf(w.orders)}</td>
                      <td className="num">{nf(w.drinks)}</td>
                      <td className="num">{nf(w.tickets)}</td>
                    </tr>
                  ))}
                  {report.perWorkstation.length === 0 && <tr><td colSpan={4} className="muted">No orders yet.</td></tr>}
                </tbody>
              </table>
            </div>
            <p className="muted small-text">Cancelled orders ({nf(s.cancelledOrders)}) are not counted as served and give no tickets.</p>
          </div>
        </div>

        <div className={`close-bar ${closed ? 'is-closed' : ''}`}>
          {closed ? (
            <>
              <div className="close-info">
                <b>Event closed</b> on {dateTime(closing.closedAt)}
                {closing.comment && <span className="muted"> · "{closing.comment}"</span>}
              </div>
              <button className="btn" onClick={() => setDialog('reopen')} disabled={busy}>Reopen event</button>
            </>
          ) : (
            <>
              <div className="close-info">
                {s.openOrders > 0 ? (
                  <span className="pill warn">{s.openOrders} order{s.openOrders === 1 ? '' : 's'} still in preparation: deliver or cancel them first</span>
                ) : (
                  <span className="muted">All orders are delivered or cancelled. Check the tickets, then close the event.</span>
                )}
              </div>
              <button className="btn primary close-btn" onClick={() => setDialog('close')} disabled={busy || s.openOrders > 0}>
                Close event
              </button>
            </>
          )}
        </div>
      </section>

      {dialog === 'close' && (
        <div className="modal-back">
          <div className="modal">
            <h2>Close this event?</h2>
            <table className="table compact">
              <tbody>
                <tr><td>Expected tickets</td><td className="num"><b>{nf(s.expectedTickets)}</b></td></tr>
                <tr><td>Handed in</td><td className="num"><b>{nf(s.handedInTickets)}</b></td></tr>
                <tr><td>Difference</td><td className="num"><b>{s.difference > 0 ? `+${nf(s.difference)}` : nf(s.difference)}</b></td></tr>
              </tbody>
            </table>
            <p className="muted small-text">{differenceText(s.difference)}. Afterwards no orders, hand-ins or changes are possible. You can still reopen the event.</p>
            <input className="note" placeholder="Comment (optional)" maxLength={500} value={comment} onChange={(e) => setComment(e.target.value)} />
            <div className="modal-actions">
              <button className="btn" onClick={() => setDialog(null)} disabled={busy}>Cancel</button>
              <button className="btn primary" onClick={() => run(() => api.closeEvent(eventId, comment.trim()))} disabled={busy}>
                {busy ? 'Closing...' : 'Close event'}
              </button>
            </div>
          </div>
        </div>
      )}
      {dialog === 'reopen' && (
        <div className="modal-back">
          <div className="modal">
            <h2>Reopen this event?</h2>
            <p>
              The closing recorded on {closing ? dateTime(closing.closedAt) : ''} (expected {nf(expected)}, handed in {nf(handedIn)}) is removed.
              All orders and hand-ins are kept. Orders and hand-ins are possible again, and the event has to be closed again afterwards.
            </p>
            <div className="modal-actions">
              <button className="btn" onClick={() => setDialog(null)} disabled={busy}>Cancel</button>
              <button className="btn danger" onClick={() => run(() => api.reopenEvent(eventId))} disabled={busy}>
                {busy ? 'Reopening...' : 'Reopen event'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
