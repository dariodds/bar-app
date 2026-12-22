import { useCallback, useEffect, useState } from 'react';
import { api, isActive, type Drink, type EventRow, type MenuRow } from './api';
import { errorMessage } from './util';

type Props = {
  events: EventRow[];
  eventId: number | null;
  onSelectEvent: (id: number) => void;
  onChanged: () => void;
};

/** Runs an action, shows its error, and calls onDone afterwards. */
function useRunner(onDone?: () => void | Promise<void>) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
      await onDone?.();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return { error, busy, run };
}

/** A text/number field that saves when you leave it (or press Enter), and ignores invalid input. */
function CommitInput(props: {
  value: string | number;
  disabled?: boolean;
  type?: 'text' | 'number';
  className?: string;
  maxLength?: number;
  onCommit: (value: string) => void;
}) {
  const [text, setText] = useState(String(props.value));
  useEffect(() => setText(String(props.value)), [props.value]);
  const commit = () => {
    const v = text.trim();
    if (v === '' || v === String(props.value)) {
      setText(String(props.value));
      return;
    }
    props.onCommit(v);
  };
  return (
    <input
      className={props.className}
      type={props.type ?? 'text'}
      min={props.type === 'number' ? 0 : undefined}
      max={props.type === 'number' ? 50 : undefined}
      maxLength={props.maxLength}
      value={text}
      disabled={props.disabled}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

const today = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD in local time

export function Manage(props: Props) {
  const [sub, setSub] = useState<'menu' | 'events' | 'drinks'>('menu');
  return (
    <div className="manage">
      <div className="switch">
        <div className="seg">
          <button className={`btn ${sub === 'menu' ? 'primary' : ''}`} onClick={() => setSub('menu')}>Drink list of the event</button>
          <button className={`btn ${sub === 'events' ? 'primary' : ''}`} onClick={() => setSub('events')}>Events</button>
          <button className={`btn ${sub === 'drinks' ? 'primary' : ''}`} onClick={() => setSub('drinks')}>All drinks</button>
        </div>
      </div>
      {sub === 'menu' && <MenuAdmin {...props} />}
      {sub === 'events' && <EventsAdmin {...props} />}
      {sub === 'drinks' && <DrinksAdmin onChanged={props.onChanged} />}
    </div>
  );
}

// ---------------------------------------------------------------- events

function EventsAdmin({ events, eventId, onSelectEvent, onChanged }: Props) {
  const { error, busy, run } = useRunner(onChanged);
  const [name, setName] = useState('');
  const [date, setDate] = useState(today());
  const [editing, setEditing] = useState<EventRow | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);

  const create = () =>
    run(async () => {
      const ev = await api.createEvent({ name: name.trim(), date });
      setName('');
      onSelectEvent(ev.id);
    });

  return (
    <section className="panel">
      <h2>Events</h2>
      {error && <div className="banner err">{error}</div>}
      <table className="table">
        <thead>
          <tr><th>Name</th><th>Date</th><th>Active</th><th>Status</th><th /></tr>
        </thead>
        <tbody>
          {events.map((e) => {
            const closed = !!e.closing;
            const used = (e._count?.orders ?? 0) + (e._count?.handIns ?? 0) > 0 || closed;
            const isEditing = editing?.id === e.id;
            return (
              <tr key={e.id} className={`${e.id === eventId ? 'current' : ''} ${isActive(e) ? '' : 'off'}`}>
                <td>
                  {isEditing ? (
                    <input value={editing.name} onChange={(ev) => setEditing({ ...editing, name: ev.target.value })} maxLength={100} />
                  ) : (
                    <b>{e.name}</b>
                  )}
                </td>
                <td>
                  {isEditing ? (
                    <input type="date" value={editing.date.slice(0, 10)} onChange={(ev) => setEditing({ ...editing, date: ev.target.value })} />
                  ) : (
                    e.date.slice(0, 10)
                  )}
                </td>
                <td>
                  <label className="free">
                    <input type="checkbox" checked={isActive(e)} disabled={busy} onChange={(ev) => run(() => api.updateEvent(e.id, { active: ev.target.checked }))} />
                    {isActive(e) ? 'yes' : 'no'}
                  </label>
                </td>
                <td className="muted small-text">
                  {closed ? 'Closed' : 'Open'} · {e._count?.orders ?? 0} orders
                  {e.id === eventId ? ' · in use on this screen' : ''}
                </td>
                <td className="row-actions">
                  {isEditing ? (
                    <>
                      <button className="btn small primary" disabled={busy} onClick={() => run(async () => { await api.updateEvent(e.id, { name: editing.name.trim(), date: editing.date.slice(0, 10) }); setEditing(null); })}>Save</button>
                      <button className="btn small" onClick={() => setEditing(null)}>Cancel</button>
                    </>
                  ) : (
                    <>
                      {e.id !== eventId && isActive(e) && <button className="btn small" onClick={() => onSelectEvent(e.id)}>Use</button>}
                      <button className="btn small" onClick={() => setEditing(e)}>Edit</button>
                      <button
                        className={`btn small ${confirmDelete === e.id ? 'danger' : ''}`}
                        disabled={busy || used}
                        title={used ? 'Events with orders, hand-ins or a closing cannot be deleted' : 'Delete this empty event'}
                        onClick={() => {
                          if (confirmDelete === e.id) {
                            setConfirmDelete(null);
                            run(() => api.deleteEvent(e.id));
                          } else setConfirmDelete(e.id);
                        }}
                      >
                        {confirmDelete === e.id ? 'Really delete?' : 'Delete'}
                      </button>
                    </>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <h3>New event</h3>
      <div className="form-row">
        <input placeholder="Event name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <button className="btn primary" disabled={busy || name.trim() === '' || date === ''} onClick={create}>Create event</button>
      </div>
      <p className="muted small-text">A new event is active and becomes the one in use on this screen. Only active events can be chosen for orders and drink lists: switch an event to "no" when it is over or not yet in use. An event with orders still in preparation cannot be deactivated.</p>
    </section>
  );
}

// ---------------------------------------------------------------- menu of one event

function MenuAdmin({ events, eventId, onChanged }: Props) {
  const [menu, setMenu] = useState<MenuRow[]>([]);
  const [drinks, setDrinks] = useState<Drink[]>([]);
  const [loadError, setLoadError] = useState('');
  const event = events.find((e) => e.id === eventId);
  const closed = !!event?.closing;

  const reload = useCallback(async () => {
    if (eventId === null) return;
    try {
      const [m, d] = await Promise.all([api.menu(eventId), api.drinks()]);
      setMenu(m);
      setDrinks(d);
      setLoadError('');
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  }, [eventId]);
  useEffect(() => {
    reload();
  }, [reload]);

  const { error, busy, run } = useRunner(async () => {
    await reload();
    onChanged();
  });

  const [addId, setAddId] = useState('');
  const [addCost, setAddCost] = useState('2');
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [newCost, setNewCost] = useState('2');
  const [copyFrom, setCopyFrom] = useState('');
  const [confirmRemove, setConfirmRemove] = useState<number | null>(null);
  const [notice, setNotice] = useState('');

  if (eventId === null) return <p className="muted">No active event. Create or activate one first (tab "Events").</p>;

  const onMenu = new Set(menu.map((m) => m.drinkId));
  const addable = drinks.filter((d) => d.active && !onMenu.has(d.id));
  const categories = [...new Set(drinks.map((d) => d.category))].sort();
  const costOk = (v: string) => /^\d{1,2}$/.test(v) && Number(v) <= 50;

  const move = (index: number, delta: number) => {
    const ids = menu.map((m) => m.drinkId);
    const j = index + delta;
    if (j < 0 || j >= ids.length) return;
    [ids[index], ids[j]] = [ids[j], ids[index]];
    run(() => api.reorderMenu(eventId, ids));
  };

  return (
    <section className="panel">
      <h2>Drink list: {event?.name}</h2>
      {closed && <div className="banner err">This event is closed, its drink list can no longer be changed.</div>}
      {(error || loadError) && <div className="banner err">{error || loadError}</div>}
      {notice && <div className="banner ok">{notice}</div>}
      <p className="muted small-text">A new ticket cost only applies to orders placed afterwards. Orders already entered keep the cost they were entered with.</p>

      <table className="table">
        <thead>
          <tr><th>Drink</th><th>Category</th><th>Tickets</th><th>Available</th><th>Order</th><th /></tr>
        </thead>
        <tbody>
          {menu.length === 0 && (
            <tr><td colSpan={6} className="muted">No drinks yet. Add some below, or copy the list of another event.</td></tr>
          )}
          {menu.map((m, i) => (
            <tr key={m.id} className={m.available ? '' : 'off'}>
              <td><b>{m.drink.name}</b></td>
              <td className="muted">{m.drink.category}</td>
              <td>
                <CommitInput
                  className="cost"
                  type="number"
                  value={m.ticketCost}
                  disabled={busy || closed}
                  onCommit={(v) => costOk(v) ? run(() => api.updateMenuItem(eventId, m.drinkId, { ticketCost: Number(v) })) : undefined}
                />
              </td>
              <td>
                <label className="free">
                  <input type="checkbox" checked={m.available} disabled={busy || closed} onChange={(e) => run(() => api.updateMenuItem(eventId, m.drinkId, { available: e.target.checked }))} />
                  {m.available ? 'yes' : 'no'}
                </label>
              </td>
              <td className="row-actions">
                <button className="btn small" disabled={busy || closed || i === 0} onClick={() => move(i, -1)} aria-label="Move up">▲</button>
                <button className="btn small" disabled={busy || closed || i === menu.length - 1} onClick={() => move(i, 1)} aria-label="Move down">▼</button>
              </td>
              <td className="row-actions">
                <button
                  className={`btn small ${confirmRemove === m.drinkId ? 'danger' : ''}`}
                  disabled={busy || closed}
                  onClick={() => {
                    if (confirmRemove === m.drinkId) {
                      setConfirmRemove(null);
                      run(() => api.removeFromMenu(eventId, m.drinkId));
                    } else setConfirmRemove(m.drinkId);
                  }}
                >
                  {confirmRemove === m.drinkId ? 'Really remove?' : 'Remove'}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>Add a drink from the list of all drinks</h3>
      <div className="form-row">
        <select value={addId} onChange={(e) => setAddId(e.target.value)}>
          <option value="">Choose a drink...</option>
          {addable.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.category})</option>)}
        </select>
        <input className="cost" type="number" min={0} max={50} value={addCost} onChange={(e) => setAddCost(e.target.value)} aria-label="Tickets" />
        <span className="muted">tickets</span>
        <button className="btn primary" disabled={busy || closed || !addId || !costOk(addCost)} onClick={() => run(async () => { await api.addToMenu(eventId, { drinkId: Number(addId), ticketCost: Number(addCost) }); setAddId(''); })}>Add</button>
      </div>

      <h3>Create a new drink and add it</h3>
      <div className="form-row">
        <input placeholder="Drink name" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={60} />
        <input placeholder="Category" list="categories" value={newCategory} onChange={(e) => setNewCategory(e.target.value)} maxLength={40} />
        <datalist id="categories">{categories.map((c) => <option key={c} value={c} />)}</datalist>
        <input className="cost" type="number" min={0} max={50} value={newCost} onChange={(e) => setNewCost(e.target.value)} aria-label="Tickets" />
        <span className="muted">tickets</span>
        <button className="btn primary" disabled={busy || closed || !newName.trim() || !newCategory.trim() || !costOk(newCost)} onClick={() => run(async () => {
          const d = await api.createDrink({ name: newName.trim(), category: newCategory.trim() });
          await api.addToMenu(eventId, { drinkId: d.id, ticketCost: Number(newCost) });
          setNewName('');
        })}>Create and add</button>
      </div>

      <h3>Copy the drink list of another event</h3>
      <div className="form-row">
        <select value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
          <option value="">Choose an event...</option>
          {events.filter((e) => e.id !== eventId).map((e) => <option key={e.id} value={e.id}>{e.name} ({e.date.slice(0, 10)})</option>)}
        </select>
        <button className="btn" disabled={busy || closed || !copyFrom} onClick={() => run(async () => {
          const r = await api.copyMenu(eventId, Number(copyFrom));
          setNotice(`${r.added} drink(s) copied, with their ticket costs.`);
          setTimeout(() => setNotice(''), 5000);
          setCopyFrom('');
        })}>Copy</button>
        <span className="muted small-text">Drinks already on this list are left as they are.</span>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- all drinks

function DrinksAdmin({ onChanged }: { onChanged: () => void }) {
  const [drinks, setDrinks] = useState<Drink[]>([]);
  const [loadError, setLoadError] = useState('');
  const reload = useCallback(async () => {
    try {
      setDrinks(await api.drinks());
      setLoadError('');
    } catch (e) {
      setLoadError(errorMessage(e));
    }
  }, []);
  useEffect(() => {
    reload();
  }, [reload]);
  const { error, busy, run } = useRunner(async () => {
    await reload();
    onChanged();
  });
  const [name, setName] = useState('');
  const [category, setCategory] = useState('');
  const categories = [...new Set(drinks.map((d) => d.category))].sort();

  return (
    <section className="panel">
      <h2>All drinks</h2>
      <p className="muted small-text">The catalogue shared by all events. Ticket costs are set per event, under "Drink list of the event". Drinks are never deleted, only switched off, so old orders stay readable.</p>
      {(error || loadError) && <div className="banner err">{error || loadError}</div>}
      <table className="table">
        <thead>
          <tr><th>Name</th><th>Category</th><th>In use</th></tr>
        </thead>
        <tbody>
          {drinks.map((d) => (
            <tr key={d.id} className={d.active ? '' : 'off'}>
              <td><CommitInput value={d.name} maxLength={60} disabled={busy} onCommit={(v) => run(() => api.updateDrink(d.id, { name: v }))} /></td>
              <td><CommitInput value={d.category} maxLength={40} disabled={busy} onCommit={(v) => run(() => api.updateDrink(d.id, { category: v }))} /></td>
              <td>
                <label className="free">
                  <input type="checkbox" checked={d.active} disabled={busy} onChange={(e) => run(() => api.updateDrink(d.id, { active: e.target.checked }))} />
                  {d.active ? 'active' : 'switched off'}
                </label>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>New drink</h3>
      <div className="form-row">
        <input placeholder="Drink name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
        <input placeholder="Category" list="categories2" value={category} onChange={(e) => setCategory(e.target.value)} maxLength={40} />
        <datalist id="categories2">{categories.map((c) => <option key={c} value={c} />)}</datalist>
        <button className="btn primary" disabled={busy || !name.trim() || !category.trim()} onClick={() => run(async () => { await api.createDrink({ name: name.trim(), category: category.trim() }); setName(''); })}>Create drink</button>
      </div>
    </section>
  );
}
