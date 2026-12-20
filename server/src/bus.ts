import { EventEmitter } from 'node:events';

/** In-process event bus used to push "something changed" messages to the browsers (SSE). */
export const bus = new EventEmitter();
bus.setMaxListeners(50);

export type ChangeMessage =
  | { type: 'order_created'; eventId: number; orderId: string }
  | { type: 'order_updated'; eventId: number; orderId: string; status: string }
  | { type: 'handin_created'; eventId: number; waiterId: number }
  | { type: 'waiter_closed'; eventId: number; waiterId: number };

export function publish(msg: ChangeMessage) {
  bus.emit('change', msg);
}
