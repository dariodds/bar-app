import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, isActive, type EventRow, type Report } from './api';
import { useLiveUpdates } from './hooks';
import { errorMessage } from './util';

type Props = { events: EventRow[]; currentEventId: number | null };
type Row = { name: string; detail: string; ordered: number; cancelled: number; served: number; tickets: number };

const nf = (n: number) => n.toLocaleString();

function eventLabel(e: EventRow) {
  return `${e.name} (${e.date.slice(0, 10)})${e.closing ? ' · closed' : ''}${isActive(e) ? '' : ' · inactive'}`;
}

/** Analytics of one event (any event, also inactive or closed ones), aggregated by drink or by category. */
export function Summary({ events, currentEventId }: Props) {
  const [selected, setSelected] = useState<number | null>(currentEventId ?? events[0]?.id ?? null);
  const [view, setView] = useState<'drink' | 'category'>('drink');
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState('');
  const selectedRef = useRef(selected);

  // If the chosen event disappears (deleted) or none was known yet, fall back to a valid one
  useEffect(() => {
    if (events.length > 0 && !events.some((e) => e.id === selected)) {
      setSelected(currentEventId ?? events[0].id);
    }
  }, [events, currentEventId, selected]);

  const load = useCallback(async () => {
    const wanted = selectedRef.current;
    if (wanted === null) return;
    try {
      const r = await api.report(wanted);
      if (selectedRef.current === wanted) {
        setReport(r);
        setError('');
      }
    } catch (e) {
      if (selectedRef.current === wanted) setError(errorMessage(e));
    }
  }, []);

  useEffect(() => {
    selectedRef.current = selected;
    setReport(null);
    load();
    const timer = setInterval(load, 10000); // safety net next to the live updates
    return () => clearInterval(timer);
  }, [selected, load]);

  useLiveUpdates((msg) => {
    if (['order_created', 'order_updated', 'handin_created', 'event_closed'].includes(msg.type)) load();
  });

  const rows: Row[] = useMemo(() => {
    if (!report) return [];
    const perDrink = report.perDrink.map((d) => ({
      name: d.drink,
      detail: d.category,
      ordered: d.orderedDrinks,
      cancelled: d.cancelledDrinks,
      served: d.totalDrinks,
      tickets: d.tickets,
    }));
    if (view === 'drink') return perDrink;
    const groups = new Map<string, Row>();
    for (const r of perDrink) {
      const g = groups.get(r.detail) ?? { name: r.detail, detail: '', ordered: 0, cancelled: 0, served: 0, tickets: 0 };
      g.ordered += r.ordered;
      g.cancelled += r.cancelled;
      g.served += r.served;
      g.tickets += r.tickets;
      groups.set(r.detail, g);
    }
    return [...groups.values()].sort((a, b) => b.served - a.served || a.name.localeCompare(b.name));
  }, [report, view]);

  const totals = rows.reduce(
    (t, r) => ({ ordered: t.ordered + r.ordered, cancelled: t.cancelled + r.cancelled, served: t.served + r.served, tickets: t.tickets + r.tickets }),
    { ordered: 0, cancelled: 0, served: 0, tickets: 0 },
  );
  const s = report?.summary;

  if (events.length === 0) return <p className="muted">No events yet.</p>;

  return (
    <div className="summary">
      <div className="summary-head">
        <label className="picker">
          Event
          <select value={selected ?? ''} onChange={(e) => setSelected(Number(e.target.value))}>
            {events.map((e) => <option key={e.id} value={e.id}>{eventLabel(e)}</option>)}
          </select>
        </label>
        <div className="switch">
          <button className={`btn ${view === 'drink' ? 'primary' : ''}`} onClick={() => setView('drink')}>By drink</button>
          <button className={`btn ${view === 'category' ? 'primary' : ''}`} onClick={() => setView('category')}>By category</button>
        </div>
      </div>

      {error && <div className="banner err">{error}</div>}
      {!report && !error && <p className="muted">Loading...</p>}

      {s && (
        <>
          <div className="kpis">
            <div className="kpi"><span className="kpi-value">{nf(s.orders)}</span><span className="kpi-label">Orders</span></div>
            <div className="kpi"><span className="kpi-value">{nf(s.drinks)}</span><span className="kpi-label">Drinks served</span></div>
            <div className="kpi"><span className="kpi-value">{nf(s.expectedTickets)}</span><span className="kpi-label">Tickets</span></div>
            <div className="kpi"><span className="kpi-value">{nf(s.cancelledOrders)}</span><span className="kpi-label">Cancelled orders</span></div>
            <div className={`kpi ${s.openOrders > 0 ? 'warn' : ''}`}><span className="kpi-value">{nf(s.openOrders)}</span><span className="kpi-label">In preparation</span></div>
          </div>
          <p className="muted small-text">
            Tickets handed in so far: {nf(s.handedInTickets)} · difference with the tickets above: {s.difference > 0 ? '+' : ''}{nf(s.difference)}
            {s.closed ? ' · event closed' : ''}. Cancelled orders are not counted as served and give no tickets.
          </p>

          <section className="panel">
            <h2>{view === 'drink' ? 'By drink' : 'By category'}</h2>
            {rows.length === 0 ? (
              <p className="muted">No orders for this event yet.</p>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>{view === 'drink' ? 'Drink' : 'Category'}</th>
                    {view === 'drink' && <th>Category</th>}
                    <th className="num">Ordered</th>
                    <th className="num">Cancelled</th>
                    <th className="num">Served</th>
                    <th className="num">Tickets</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.name}>
                      <td><b>{r.name}</b></td>
                      {view === 'drink' && <td className="muted">{r.detail}</td>}
                      <td className="num">{nf(r.ordered)}</td>
                      <td className="num muted">{r.cancelled > 0 ? nf(r.cancelled) : '-'}</td>
                      <td className="num"><b>{nf(r.served)}</b></td>
                      <td className="num">{nf(r.tickets)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={view === 'drink' ? 2 : 1}>Total</td>
                    <td className="num">{nf(totals.ordered)}</td>
                    <td className="num">{nf(totals.cancelled)}</td>
                    <td className="num">{nf(totals.served)}</td>
                    <td className="num">{nf(totals.tickets)}</td>
                  </tr>
                </tfoot>
              </table>
            )}
          </section>

          {report && report.perWorkstation.length > 0 && (
            <section className="panel">
              <h2>By workstation</h2>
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
                </tbody>
              </table>
            </section>
          )}
        </>
      )}
    </div>
  );
}
