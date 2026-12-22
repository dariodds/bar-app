import { useCallback, useEffect, useState } from 'react';
import { api, type OrderListRow } from './api';
import { useLiveUpdates } from './hooks';
import { errorMessage } from './util';

const formatTime = (iso: string) =>
  new Date(iso).toLocaleString([], { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** Verification screen: every order of the event, workstation, order id, date time and number of drinks, newest first. */
export function AllOrders({ eventId }: { eventId: number }) {
  const [rows, setRows] = useState<OrderListRow[] | null>(null);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const list = await api.orderList(eventId);
      list.sort((a, b) => Date.parse(b.createdAtClient) - Date.parse(a.createdAtClient)); // newest first
      setRows(list);
      setError('');
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [eventId]);

  useEffect(() => {
    setRows(null);
    load();
  }, [load]);
  useLiveUpdates((msg) => {
    if (msg.type === 'order_created' || msg.type === 'order_updated') load();
  });

  if (!rows) return error ? <div className="banner err">{error}</div> : <p className="muted">Loading...</p>;

  const counted = rows.filter((r) => r.status !== 'CANCELLED');
  const drinks = counted.reduce((n, r) => n + r.drinks, 0);

  return (
    <div>
      {error && <div className="banner err">{error}</div>}
      <p className="list-total">
        <b>{counted.length.toLocaleString()}</b> orders · <b>{drinks.toLocaleString()}</b> drinks
        {rows.length > counted.length && (
          <span className="muted"> · {rows.length - counted.length} cancelled (not counted)</span>
        )}
      </p>
      {rows.length === 0 && <p className="muted">No orders yet.</p>}
      <table className="table order-table">
        <thead>
          <tr>
            <th>Workstation</th>
            <th>Order id</th>
            <th>Date time</th>
            <th className="num">Drinks</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className={r.status === 'CANCELLED' ? 'cancelled' : ''}>
              <td>{r.workstation}</td>
              <td className="order-id">{r.orderNumber}</td>
              <td>{formatTime(r.createdAtClient)}</td>
              <td className="num order-drinks">{r.drinks}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
