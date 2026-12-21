import { Prisma } from '@prisma/client';
import { prisma } from './db';
import { HttpError } from './http';

const code = (e: unknown) => (e instanceof Prisma.PrismaClientKnownRequestError ? e.code : null);
export const isUniqueViolation = (e: unknown) => code(e) === 'P2002';
export const isForeignKeyViolation = (e: unknown) => code(e) === 'P2003';
export const isNotFound = (e: unknown) => code(e) === 'P2025';

/** Orders and drink list changes are only allowed for active events (hand-ins, pick-ups and cancels are not). */
export async function assertEventActive(eventId: number) {
  const event = await prisma.event.findUnique({ where: { id: eventId }, select: { active: true } });
  if (!event) throw new HttpError(404, 'Event not found');
  if (!event.active) throw new HttpError(409, 'This event is not active');
}

/** Once an event is closed, nothing may change in it any more. */
export async function assertEventOpen(eventId: number) {
  const closing = await prisma.closing.findUnique({ where: { eventId } });
  if (closing) throw new HttpError(409, 'This event is already closed');
}
