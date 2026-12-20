import { useEffect, useState } from 'react';
import { api, type EventRow, type MenuRow, type Waiter } from './api';
import { useServerStatus } from './hooks';
import { OpenOrders } from './OpenOrders';
import { OrderEntry } from './OrderEntry';
import { store } from './util';

type Tab = 'order' | 'open';
const WORKSTATIONS = ['A', 'B', 'C'];

function loadCached<T>(key: string, fallback: T): T {
  try {
    const raw = store.get(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function App() {
  const online = useServerStatus();
  const [workstation, setWorkstation] = useState<string | null>(store.get('bar.workstation'));
  const [events, setEvents] = useState<EventRow[]>(loadCached('bar.events', []));
  const [eventId, setEventId] = useState<number | null>(Number(store.get('bar.eventId')) || null);
  const [waiters, setWaiters] = useState<Waiter[]>(loadCached('bar.waiters', []));
  const [menu, setMenu] = useState<MenuRow[]>([]);
  const [tab, setTab] = useState<Tab>('order');

  // Reference data: refreshed when the server is reachable, otherwise the last copy is used
  useEffect(() => {
    if (!online) return;
    (async () => {
      try {
        const ev = await api.events();
        setEvents(ev);
        store.set('bar.events', JSON.stringify(ev));
        setEventId((current) => (current && ev.some((e) => e.id === current) ? current : (ev[0]?.id ?? null)));
        const w = await api.waiters();
        setWaiters(w);
        store.set('bar.waiters', JSON.stringify(w));
      } catch (e) {
        console.error(e);
      }
    })();
  }, [online]);

  useEffect(() => {
    if (eventId === null) return;
    store.set('bar.eventId', String(eventId));
    const key = `bar.menu.${eventId}`;
    setMenu(loadCached<MenuRow[]>(key, []));
    if (!online) return;
    api
      .menu(eventId)
      .then((m) => {
        setMenu(m);
        store.set(key, JSON.stringify(m));
      })
      .catch(console.error);
  }, [eventId, online]);

  const pickWorkstation = (w: string) => {
    store.set('bar.workstation', w);
    setWorkstation(w);
  };

  if (!workstation) {
    return (
      <div className="center">
        <h1>Which workstation is this?</h1>
        <div className="grid waiters">
          {WORKSTATIONS.map((w) => (
            <button key={w} className="tile" onClick={() => pickWorkstation(w)}>{w}</button>
          ))}
        </div>
      </div>
    );
  }

  const event = events.find((e) => e.id === eventId);

  return (
    <>
      <header>
        <div className="head-left">
          <h1>Bar orders</h1>
          {events.length > 1 ? (
            <select value={eventId ?? ''} onChange={(e) => setEventId(Number(e.target.value))}>
              {events.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          ) : (
            <span className="muted-light">{event?.name ?? 'No event'}</span>
          )}
        </div>
        <nav>
          <button className={`btn ${tab === 'order' ? 'primary' : ''}`} onClick={() => setTab('order')}>New order</button>
          <button className={`btn ${tab === 'open' ? 'primary' : ''}`} onClick={() => setTab('open')}>Open orders</button>
        </nav>
        <div className="head-right">
          <button className="btn small" onClick={() => { store.set('bar.workstation', ''); setWorkstation(null); }} title="Change workstation">
            WS {workstation}
          </button>
          <span className={`status ${online ? 'ok' : 'down'}`}>
            {online === null ? 'Checking...' : online ? 'Connected' : 'OFFLINE'}
          </span>
        </div>
      </header>
      <main>
        {eventId === null ? (
          <p className="muted">No event yet. Create one first (Prisma Studio or seed).</p>
        ) : tab === 'order' ? (
          <OrderEntry key={eventId} eventId={eventId} workstation={workstation} waiters={waiters} menu={menu} />
        ) : (
          <OpenOrders eventId={eventId} workstation={workstation} />
        )}
      </main>
    </>
  );
}
