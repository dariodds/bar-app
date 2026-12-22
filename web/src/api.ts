export type EventRow = {
  id: number;
  name: string;
  date: string;
  active?: boolean; // missing in copies saved by older versions: counts as active
  _count?: { orders: number; handIns: number };
  closing?: { closedAt: string } | null;
};
/** Only active events can be chosen on the order screens and in drink list management. */
export const isActive = (e: EventRow) => e.active !== false;
export type Report = {
  summary: {
    expectedTickets: number;
    handedInTickets: number;
    openOrders: number;
    orders: number;
    cancelledOrders: number;
    drinks: number;
    difference: number;
    closed: boolean;
  };
  closing: { closedAt: string; expectedTickets: number; handedInTickets: number; difference: number; comment: string | null } | null;
  perDrink: { drink: string; category: string; orderedDrinks: number; cancelledDrinks: number; totalDrinks: number; tickets: number }[];
  perWorkstation: { workstation: string; orders: number; drinks: number; tickets: number }[];
};
export type HandIn = {
  id: string;
  eventId: number;
  quantity: number;
  workstation: string;
  createdAtClient: string;
  note: string | null;
};
export type OrderListRow = { id: string; orderNumber: string; workstation: string; status: OrderStatus; createdAtClient: string; drinks: number };
export type Drink = { id: number; name: string; category: string; active: boolean };
export type MenuRow = {
  id: number;
  drinkId: number;
  ticketCost: number;
  available: boolean;
  sortOrder: number;
  drink: { name: string; category: string };
};
export type OrderStatus = 'IN_PREPARATION' | 'DELIVERED' | 'CANCELLED';
export type CancelReason =
  | 'CUSTOMER_REQUEST'
  | 'DRINK_UNAVAILABLE'
  | 'ENTRY_ERROR'
  | 'NEVER_COLLECTED'
  | 'OTHER';
export type OrderRow = {
  id: string;
  orderNumber: string;
  workstation: string;
  status: OrderStatus;
  createdAtClient: string;
  items: { id: number; drinkId: number; quantity: number; ticketCost: number; drink: { name: string; category: string } }[];
};
export type CreateOrderBody = {
  id: string;
  eventId: number;
  workstation: string;
  orderNumber: string;
  createdAtClient: string;
  items: { drinkId: number; quantity: number }[];
};

/** status 0 = the server could not be reached at all */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'Server not reachable');
  }
  let json: any = null;
  try {
    json = await res.json();
  } catch {
    /* no body */
  }
  if (!res.ok) throw new ApiError(res.status, json?.error ?? `Error ${res.status}`);
  return json as T;
}

export const api = {
  events: () => request<EventRow[]>('GET', '/api/events'),
  menu: (eventId: number) => request<MenuRow[]>('GET', `/api/events/${eventId}/menu`),

  handIns: (eventId: number) => request<HandIn[]>('GET', `/api/events/${eventId}/hand-ins`),
  createHandIn: (b: { id: string; eventId: number; quantity: number; workstation: string; createdAtClient: string }) =>
    request<{ id: string; duplicate: boolean }>('POST', '/api/hand-ins', b),
  deleteHandIn: (id: string) => request<{ ok: true }>('DELETE', `/api/hand-ins/${id}`),
  closeEvent: (eventId: number, comment?: string) =>
    request<{ closedAt: string }>('POST', `/api/events/${eventId}/close`, { comment: comment || undefined }),
  reopenEvent: (eventId: number) => request<{ ok: true }>('POST', `/api/events/${eventId}/reopen`),

  report: (eventId: number) => request<Report>('GET', `/api/events/${eventId}/report`),

  // management
  createEvent: (b: { name: string; date: string }) => request<EventRow>('POST', '/api/events', b),
  updateEvent: (id: number, b: { name?: string; date?: string; active?: boolean }) => request<EventRow>('PATCH', `/api/events/${id}`, b),
  deleteEvent: (id: number) => request<{ ok: true }>('DELETE', `/api/events/${id}`),
  drinks: () => request<Drink[]>('GET', '/api/drinks'),
  createDrink: (b: { name: string; category: string }) => request<Drink>('POST', '/api/drinks', b),
  updateDrink: (id: number, b: { name?: string; category?: string; active?: boolean }) =>
    request<Drink>('PATCH', `/api/drinks/${id}`, b),
  addToMenu: (eventId: number, b: { drinkId: number; ticketCost: number; available?: boolean }) =>
    request<MenuRow>('POST', `/api/events/${eventId}/menu`, b),
  updateMenuItem: (eventId: number, drinkId: number, b: { ticketCost?: number; available?: boolean }) =>
    request<MenuRow>('PATCH', `/api/events/${eventId}/menu/${drinkId}`, b),
  removeFromMenu: (eventId: number, drinkId: number) =>
    request<{ ok: true }>('DELETE', `/api/events/${eventId}/menu/${drinkId}`),
  reorderMenu: (eventId: number, drinkIds: number[]) =>
    request<{ ok: true }>('PUT', `/api/events/${eventId}/menu/order`, { drinkIds }),
  copyMenu: (eventId: number, fromEventId: number) =>
    request<{ added: number }>('POST', `/api/events/${eventId}/menu/copy`, { fromEventId }),

  orders: (eventId: number, q: { status?: OrderStatus; workstation?: string; sort?: 'asc' | 'desc'; limit?: number }) => {
    const params = new URLSearchParams();
    if (q.status) params.set('status', q.status);
    if (q.workstation) params.set('workstation', q.workstation);
    if (q.sort) params.set('sort', q.sort);
    if (q.limit) params.set('limit', String(q.limit));
    return request<OrderRow[]>('GET', `/api/events/${eventId}/orders?${params}`);
  },
  orderList: (eventId: number) => request<OrderListRow[]>('GET', `/api/events/${eventId}/order-list`),
  createOrder: (body: CreateOrderBody) =>
    request<{ id: string; orderNumber: string; status: OrderStatus; duplicate: boolean }>('POST', '/api/orders', body),
  deliver: (id: string, workstation: string) =>
    request<{ changed: boolean }>('POST', `/api/orders/${id}/deliver`, { workstation }),
  cancel: (id: string, workstation: string, reason: CancelReason, note?: string) =>
    request<{ changed: boolean }>('POST', `/api/orders/${id}/cancel`, { workstation, reason, note }),
};
