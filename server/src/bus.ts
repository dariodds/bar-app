import { EventEmitter } from 'node:events';

/** In-process event bus used to push "something changed" messages to the browsers (SSE). */
export const bus = new EventEmitter();
bus.setMaxListeners(50);

export type ChangeMessage =
  | { type: 'order_created'; eventId: number; orderId: string }
  | { type: 'order_updated'; eventId: number; orderId: string; status: string }
  | { type: 'handin_created'; eventId: number }
  | { type: 'handin_deleted'; eventId: number }
  | { type: 'event_closed'; eventId: number }
  | { type: 'event_reopened'; eventId: number }
  | { type: 'menu_changed' }
  | { type: 'events_changed' };

export function publish(msg: ChangeMessage) {
  bus.emit('change', msg);
}
