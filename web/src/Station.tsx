import { useCallback, useEffect, useState } from 'react';
import { api, isActive, type EventRow, type MenuRow } from './api';
import { useLiveUpdates, useServerStatus } from './hooks';
import { OpenOrders } from './OpenOrders';
import { OrderEntry } from './OrderEntry';
import { store } from './util';

/**
 * Single-purpose screens, each on its own address:
 *   /order   only the order intake screen (where the orders are entered)
 *   /pickup  only the open orders screen (where the delivery is confirmed)
 * The complete application stays on /. The workstation and event choices are the same as in the complete application.
 */
export type StationMode = 'order' | 'pickup';

const WORKSTATIONS = ['A', 'B', 'C'];
const NAMES: Record<StationMode, string> = { order: 'New order', pickup: 'Open orders' };

function loadCached<T>(key: string, fallback: T): T {
  try {
    const raw = store.get(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function Station({ mode }: { mode: StationMode }) {
  const online = useServerStatus();
  const [workstation, setWorkstation] = useState<string | null>(store.get('bar.workstation'));
  const [events, setEvents] = useState<EventRow[]>(loadCached('bar.events', []));
  const [eventId, setEventId] = useState<number | null>(Number(store.get('bar.eventId')) || null);
  const [menu, setMenu] = useState<MenuRow[]>([]);

  useEffect(() => {
    document.title = `Bar - ${NAMES[mode]}`;
  }, [mode]);

  const loadEvents = useCallback(async () => {
    try {
      const ev = await api.events();
      setEvents(ev);
      store.set('bar.events', JSON.stringify(ev));
      setEventId((current) =>
        current && ev.some((e) => e.id === current && isActive(e)) ? current : (ev.find(isActive)?.id ?? null),
      );
    } catch (e) {
      console.error(e);
    }
  }, []);

  const loadMenu = useCallback(async () => {
    if (eventId === null || mode !== 'order') return; // only the intake screen needs the drink list
    try {
      const m = await api.menu(eventId);
      setMenu(m);
      store.set(`bar.menu.${eventId}`, JSON.stringify(m));
    } catch (e) {
      console.error(e);
    }
  }, [eventId, mode]);

  useEffect(() => {
    if (online) loadEvents();
  }, [online, loadEvents]);

  useEffect(() => {
    if (eventId === null) return;
    store.set('bar.eventId', String(eventId));
    if (mode === 'order') setMenu(loadCached<MenuRow[]>(`bar.menu.${eventId}`, []));
  }, [eventId, mode]);

  useEffect(() => {
    if (online) loadMenu();
  }, [online, loadMenu]);

  useLiveUpdates((msg) => {
    if (msg.type === 'menu_changed' || msg.type === 'events_changed' || msg.type === 'event_closed' || msg.type === 'event_reopened') {
      loadEvents();
      loadMenu();
    }
  });

  const pickWorkstation = (w: string) => {
    store.set('bar.workstation', w);
    setWorkstation(w);
  };

  if (!workstation) {
    return (
      <div className="shell center">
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
    <div className={`shell ${mode === 'order' ? 'fit' : ''}`}>
      <header className="topbar">
        <div className="titleblock">
          <div className="eyebrow">
            <span>Bar orders</span>
            <span className={`live ${online ? '' : 'down'}`}>
              {online === null ? 'Checking...' : online ? 'Connected' : 'OFFLINE'}
            </span>
          </div>
        </div>
        <h1 className="screen-name">{NAMES[mode]}</h1>
        <div className="top-actions">
          {activeEvents.length > 1 ? (
            <select value={eventId ?? ''} onChange={(e) => setEventId(Number(e.target.value))} aria-label="Event">
              {activeEvents.map((e) => <option key={e.id} value={e.id}>{e.name}{e.closing ? ' (closed)' : ''}</option>)}
            </select>
          ) : (
            <span className="event-chip">{event?.name ?? 'No active event'}</span>
          )}
          <button className="btn small" onClick={() => { store.set('bar.workstation', ''); setWorkstation(null); }} title="Change workstation">
            WS {workstation}
          </button>
        </div>
      </header>
      <main>
        {closed && mode === 'order' && <div className="banner err">This event is closed: no more orders can be entered.</div>}
        {eventId === null ? (
          <p className="muted">No active event. Ask the person who manages the events to activate one.</p>
        ) : mode === 'order' ? (
          <OrderEntry key={eventId} eventId={eventId} workstation={workstation} menu={menu} />
        ) : (
          <OpenOrders eventId={eventId} workstation={workstation} />
        )}
      </main>
    </div>
  );
}
