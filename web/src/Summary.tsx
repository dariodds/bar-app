import type { ReactNode } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, isActive, type EventRow, type Report } from './api';
import { useLiveUpdates } from './hooks';
import { errorMessage } from './util';

type Props = { events: EventRow[]; currentEventId: number | null };
type Row = { name: string; detail: string; ordered: number; cancelled: number; served: number; tickets: number };

const nf = (n: number) => n.toLocaleString();

const ICONS: Record<string, ReactNode> = {
  orders: (<><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" /><rect x="8" y="2" width="8" height="4" rx="1" /></>),
  drinks: (<><path d="M18 8h1a4 4 0 0 1 0 8h-1" /><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z" /><line x1="6" y1="1" x2="6" y2="4" /><line x1="10" y1="1" x2="10" y2="4" /><line x1="14" y1="1" x2="14" y2="4" /></>),
  tickets: (<><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" /><line x1="7" y1="7" x2="7.01" y2="7" /></>),
  cancelled: (<><circle cx="12" cy="12" r="10" /><line x1="15" y1="9" x2="9" y2="15" /><line x1="9" y1="9" x2="15" y2="15" /></>),
  clock: (<><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></>),
};

function Kpi(props: { label: string; value: string; icon: string; tint: string; highlight?: boolean }) {
  return (
    <div className={`kpi ${props.highlight ? 'warn' : ''}`}>
      <div className="kpi-top">
        <span className="kpi-label">{props.label}</span>
        <span className={`kpi-icon tint-${props.tint}`}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {ICONS[props.icon]}
          </svg>
        </span>
      </div>
      <span className="kpi-value">{props.value}</span>
    </div>
  );
}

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
        <div className="seg">
          <button className={`btn ${view === 'drink' ? 'primary' : ''}`} onClick={() => setView('drink')}>By drink</button>
          <button className={`btn ${view === 'category' ? 'primary' : ''}`} onClick={() => setView('category')}>By category</button>
        </div>
      </div>

      {error && <div className="banner err">{error}</div>}
      {!report && !error && <p className="muted">Loading...</p>}

      {s && (
        <>
          <div className="kpis">
            <Kpi label="Orders" value={nf(s.orders)} icon="orders" tint="accent" />
            <Kpi label="Drinks served" value={nf(s.drinks)} icon="drinks" tint="ok" />
            <Kpi label="Tickets" value={nf(s.expectedTickets)} icon="tickets" tint="blue" />
            <Kpi label="Cancelled orders" value={nf(s.cancelledOrders)} icon="cancelled" tint="danger" />
            <Kpi label="In preparation" value={nf(s.openOrders)} icon="clock" tint="warn" highlight={s.openOrders > 0} />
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
