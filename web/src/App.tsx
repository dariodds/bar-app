import { useCallback, useEffect, useState } from 'react';
import { api, isActive, type EventRow, type MenuRow } from './api';
import { useLiveUpdates, useServerStatus } from './hooks';
import { Manage } from './Manage';
import { OpenOrders } from './OpenOrders';
import { OrderEntry } from './OrderEntry';
import { store } from './util';

type Tab = 'order' | 'open' | 'manage';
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
  const [menu, setMenu] = useState<MenuRow[]>([]);
  const [tab, setTab] = useState<Tab>('order');

  // Reference data: refreshed when the server is reachable, otherwise the last copy is used
  const loadEvents = useCallback(async () => {
    try {
      const ev = await api.events();
      setEvents(ev);
      store.set('bar.events', JSON.stringify(ev));
      // Only an active event can be the current one
      setEventId((current) =>
        current && ev.some((e) => e.id === current && isActive(e)) ? current : (ev.find(isActive)?.id ?? null),
      );
    } catch (e) {
      console.error(e);
    }
  }, []);

  const loadMenu = useCallback(async () => {
    if (eventId === null) return;
    try {
      const m = await api.menu(eventId);
      setMenu(m);
      store.set(`bar.menu.${eventId}`, JSON.stringify(m));
    } catch (e) {
      console.error(e);
    }
  }, [eventId]);

  useEffect(() => {
    if (online) loadEvents();
  }, [online, loadEvents]);

  useEffect(() => {
    if (eventId === null) return;
    store.set('bar.eventId', String(eventId));
    setMenu(loadCached<MenuRow[]>(`bar.menu.${eventId}`, [])); // last known copy first
  }, [eventId]);

  useEffect(() => {
    if (online) loadMenu();
  }, [online, loadMenu]);

  // Someone changed the drink list or the events on another workstation: reload
  useLiveUpdates((msg) => {
    if (msg.type === 'menu_changed' || msg.type === 'events_changed' || msg.type === 'event_closed') {
      loadEvents();
      loadMenu();
    }
  });
  const refreshAll = useCallback(() => {
    loadEvents();
    loadMenu();
  }, [loadEvents, loadMenu]);

  const pickWorkstation = (w: string) => {
    store.set('bar.workstation', w);
    setWorkstation(w);
  };

  if (!workstation) {
    return (
      <div className="center">
        <h1>Which workstation is this?</h1>
        <div className="grid stations">
          {WORKSTATIONS.map((w) => (
            <button key={w} className="tile" onClick={() => pickWorkstation(w)}>{w}</button>
          ))}
        </div>
      </div>
    );
  }

  const event = events.find((e) => e.id === eventId);
  const activeEvents = events.filter(isActive);
  const closed = !!event?.closing;

  return (
    <>
      <header>
        <div className="head-left">
          <h1>Bar orders</h1>
          {activeEvents.length > 1 ? (
            <select value={eventId ?? ''} onChange={(e) => setEventId(Number(e.target.value))}>
              {activeEvents.map((e) => <option key={e.id} value={e.id}>{e.name}{e.closing ? ' (closed)' : ''}</option>)}
            </select>
          ) : (
            <span className="muted-light">{event?.name ?? 'No active event'}</span>
          )}
        </div>
        <nav>
          <button className={`btn ${tab === 'order' ? 'primary' : ''}`} onClick={() => setTab('order')}>New order</button>
          <button className={`btn ${tab === 'open' ? 'primary' : ''}`} onClick={() => setTab('open')}>Open orders</button>
          <button className={`btn ${tab === 'manage' ? 'primary' : ''}`} onClick={() => setTab('manage')}>Manage</button>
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
        {closed && tab !== 'manage' && <div className="banner err">This event is closed: no more orders can be entered.</div>}
        {tab === 'manage' ? (
          <Manage events={events} eventId={eventId} onSelectEvent={setEventId} onChanged={refreshAll} />
        ) : eventId === null ? (
          <p className="muted">No active event. Create or activate one under "Manage", then "Events".</p>
        ) : tab === 'order' ? (
          <OrderEntry key={eventId} eventId={eventId} workstation={workstation} menu={menu} />
        ) : (
          <OpenOrders eventId={eventId} workstation={workstation} />
        )}
      </main>
    </>
  );
}
