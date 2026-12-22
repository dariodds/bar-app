import { useCallback, useEffect, useState } from 'react';
import { api, isActive, type EventRow, type MenuRow } from './api';
import { useLiveUpdates, useServerStatus } from './hooks';
import { Manage } from './Manage';
import { OpenOrders } from './OpenOrders';
import { OrderEntry } from './OrderEntry';
import { AllOrders } from './AllOrders';
import { Closing } from './Closing';
import { Summary } from './Summary';
import { store } from './util';

type Tab = 'order' | 'open' | 'list' | 'summary' | 'closing' | 'manage';
const WORKSTATIONS = ['A', 'B', 'C'];

function loadCached<T>(key: string, fallback: T): T {
  try {
    const raw = store.get(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function GearIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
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
    if (msg.type === 'menu_changed' || msg.type === 'events_changed' || msg.type === 'event_closed' || msg.type === 'event_reopened') {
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
  const titles: Record<Tab, [string, string]> = {
    order: ['New order', 'Tap the drinks, then confirm. The order goes straight to the bar queue.'],
    open: ['Open orders', 'Orders in preparation and the latest delivered, from all workstations.'],
    list: ['All orders', 'Every order of the event: number and drinks.'],
    summary: ['Summary', 'Ordered drinks and tickets for any event.'],
    closing: ['Closing', 'Tickets handed in against tickets expected.'],
    manage: ['Manage', 'Events, drink lists and ticket costs.'],
  };
  const [title, subtitle] = titles[tab];

  return (
    <div className={`shell ${tab === 'order' || tab === 'closing' ? 'fit' : ''}`}>
      <header className="topbar">
        <div className="titleblock">
          <div className="eyebrow">
            <span>Bar orders</span>
            <span className={`live ${online ? '' : 'down'}`}>
              {online === null ? 'Checking...' : online ? 'Connected' : 'OFFLINE'}
            </span>
          </div>
          {tab === 'manage' && (
            <>
              <h1>{title}</h1>
              <p className="subtitle">{subtitle}</p>
            </>
          )}
        </div>
        <nav className="seg main-nav">
          <button className={`btn ${tab === 'order' ? 'primary' : ''}`} onClick={() => setTab('order')}>New order</button>
          <button className={`btn ${tab === 'open' ? 'primary' : ''}`} onClick={() => setTab('open')}>Open orders</button>
          <button className={`btn ${tab === 'list' ? 'primary' : ''}`} onClick={() => setTab('list')}>All orders</button>
          <button className={`btn ${tab === 'summary' ? 'primary' : ''}`} onClick={() => setTab('summary')}>Summary</button>
          <button className={`btn ${tab === 'closing' ? 'primary' : ''}`} onClick={() => setTab('closing')}>Closing</button>
        </nav>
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
          <button
            className={`icon-btn ${tab === 'manage' ? 'active' : ''}`}
            onClick={() => setTab(tab === 'manage' ? 'order' : 'manage')}
            title="Manage events and drink lists"
            aria-label="Manage"
          >
            <GearIcon />
          </button>
        </div>
      </header>
      <main className={tab === 'list' ? 'wide' : ''}>
        {closed && tab !== 'manage' && tab !== 'closing' && <div className="banner err">This event is closed: no more orders can be entered.</div>}
        {tab === 'manage' ? (
          <Manage events={events} eventId={eventId} onSelectEvent={setEventId} onChanged={refreshAll} />
        ) : tab === 'summary' ? (
          <Summary events={events} currentEventId={eventId} />
        ) : tab === 'list' && eventId !== null ? (
          <AllOrders key={eventId} eventId={eventId} />
        ) : tab === 'closing' ? (
          <Closing event={event} workstation={workstation} onChanged={refreshAll} />
        ) : eventId === null ? (
          <p className="muted">No active event. Create or activate one under the gear icon, then "Events".</p>
        ) : tab === 'order' ? (
          <OrderEntry key={eventId} eventId={eventId} workstation={workstation} menu={menu} />
        ) : (
          <OpenOrders eventId={eventId} workstation={workstation} />
        )}
      </main>
    </div>
  );
}
