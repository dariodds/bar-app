export type Waiter = { id: number; name: string };
export type EventRow = { id: number; name: string; date: string };
export type MenuRow = {
  id: number;
  drinkId: number;
  ticketCost: number;
  available: boolean;
  drink: { name: string; category: string };
};
export type OrderStatus = 'IN_PREPARATION' | 'DELIVERED' | 'CANCELLED';
export type OrderType = 'NORMAL' | 'FREE';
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
  type: OrderType;
  status: OrderStatus;
  tableNumber: string | null;
  createdAtClient: string;
  waiter: Waiter;
  items: { id: number; drinkId: number; quantity: number; ticketCost: number; drink: { name: string; category: string } }[];
};
export type CreateOrderBody = {
  id: string;
  eventId: number;
  waiterId: number;
  workstation: string;
  orderNumber: string;
  type: OrderType;
  tableNumber?: string;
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
  waiters: () => request<Waiter[]>('GET', '/api/waiters'),
  menu: (eventId: number) => request<MenuRow[]>('GET', `/api/events/${eventId}/menu`),
  orders: (eventId: number, q: { status?: OrderStatus; workstation?: string; sort?: 'asc' | 'desc'; limit?: number }) => {
    const params = new URLSearchParams();
    if (q.status) params.set('status', q.status);
    if (q.workstation) params.set('workstation', q.workstation);
    if (q.sort) params.set('sort', q.sort);
    if (q.limit) params.set('limit', String(q.limit));
    return request<OrderRow[]>('GET', `/api/events/${eventId}/orders?${params}`);
  },
  createOrder: (body: CreateOrderBody) =>
    request<{ id: string; orderNumber: string; status: OrderStatus; duplicate: boolean }>('POST', '/api/orders', body),
  deliver: (id: string, workstation: string) =>
    request<{ changed: boolean }>('POST', `/api/orders/${id}/deliver`, { workstation }),
  cancel: (id: string, workstation: string, reason: CancelReason, note?: string) =>
    request<{ changed: boolean }>('POST', `/api/orders/${id}/cancel`, { workstation, reason, note }),
};
