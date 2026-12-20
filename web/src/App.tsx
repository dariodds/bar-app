import { useEffect, useState } from 'react';

type Waiter = { id: number; name: string };
type EventRow = { id: number; name: string; date: string };
type MenuRow = { id: number; ticketCost: number; drink: { name: string; category: string } };

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: ${res.status}`);
  return res.json();
}

/** Green/red connection indicator, driven by /api/health every 3 seconds. */
function useServerStatus() {
  const [online, setOnline] = useState<boolean | null>(null);
  useEffect(() => {
    let stop = false;
    const check = async () => {
      try {
        const res = await fetch('/api/health', { cache: 'no-store' });
        if (!stop) setOnline(res.ok);
      } catch {
        if (!stop) setOnline(false);
      }
    };
    check();
    const timer = setInterval(check, 3000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, []);
  return online;
}

export function App() {
  const online = useServerStatus();
  const [events, setEvents] = useState<EventRow[]>([]);
  const [waiters, setWaiters] = useState<Waiter[]>([]);
  const [menu, setMenu] = useState<MenuRow[]>([]);

  useEffect(() => {
    if (!online) return;
    (async () => {
      try {
        const ev = await getJson<EventRow[]>('/api/events');
        setEvents(ev);
        setWaiters(await getJson<Waiter[]>('/api/waiters'));
        if (ev[0]) setMenu(await getJson<MenuRow[]>(`/api/events/${ev[0].id}/menu`));
      } catch (e) {
        console.error(e);
      }
    })();
  }, [online]);

  return (
    <>
      <header>
        <h1>Bar orders</h1>
        <span className={`status ${online ? 'ok' : 'down'}`}>
          {online === null ? 'Checking...' : online ? 'Connected' : 'OFFLINE'}
        </span>
      </header>
      <main>
        <section>
          <h2>Events</h2>
          {events.length === 0 ? <p className="muted">None yet</p> : (
            <ul>{events.map((e) => <li key={e.id}>{e.name} ({e.date.slice(0, 10)})</li>)}</ul>
          )}
        </section>
        <section>
          <h2>Waiters</h2>
          {waiters.length === 0 ? <p className="muted">None yet</p> : (
            <ul>{waiters.map((w) => <li key={w.id}>{w.name}</li>)}</ul>
          )}
        </section>
        <section>
          <h2>Menu of the latest event</h2>
          {menu.length === 0 ? <p className="muted">None yet</p> : (
            <ul>{menu.map((m) => <li key={m.id}>{m.drink.name}: {m.ticketCost} ticket(s)</li>)}</ul>
          )}
        </section>
      </main>
    </>
  );
}
