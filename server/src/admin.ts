import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from './db';
import { publish } from './bus';
import { HttpError, parse, id } from './http';
import { assertEventActive, assertEventOpen, isForeignKeyViolation, isNotFound, isUniqueViolation } from './guards';
import { OrderStatus } from '@prisma/client';

const text = (max: number) => z.string().trim().min(1).max(max);
const dateOnly = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => !Number.isNaN(new Date(`${s}T00:00:00.000Z`).getTime()), 'Invalid date');
const toDate = (s: string) => new Date(`${s}T00:00:00.000Z`);
const ticketCost = z.number().int().min(0).max(50);

const eventParam = z.object({ eventId: id });
const menuParam = z.object({ eventId: id, drinkId: id });

/** Events, the drink catalogue and the per-event menu (drink list with ticket costs). */
export async function registerAdminRoutes(app: FastifyInstance) {
  // ---------- events ----------
  app.post('/api/events', async (req, reply) => {
    const b = parse(z.object({ name: text(100), date: dateOnly, active: z.boolean().default(true) }), req.body);
    const event = await prisma.event.create({ data: { name: b.name, date: toDate(b.date), active: b.active } });
    publish({ type: 'events_changed' });
    return reply.code(201).send(event);
  });

  app.patch('/api/events/:eventId', async (req) => {
    const { eventId } = parse(eventParam, req.params);
    const b = parse(
      z.object({ name: text(100).optional(), date: dateOnly.optional(), active: z.boolean().optional() }),
      req.body,
    );
    if (b.active === false) {
      // An open order of an inactive event would be invisible on the order screens
      const open = await prisma.order.count({ where: { eventId, status: OrderStatus.IN_PREPARATION } });
      if (open > 0) throw new HttpError(409, `${open} order(s) still in preparation: pick them up or cancel them first`, { open });
    }
    try {
      const event = await prisma.event.update({
        where: { id: eventId },
        data: {
          ...(b.name ? { name: b.name } : {}),
          ...(b.date ? { date: toDate(b.date) } : {}),
          ...(b.active !== undefined ? { active: b.active } : {}),
        },
      });
      publish({ type: 'events_changed' });
      return event;
    } catch (e) {
      if (isNotFound(e)) throw new HttpError(404, 'Event not found');
      throw e;
    }
  });

  /** Only an event without any orders, hand-ins or closing can be deleted (for example a test event). */
  app.delete('/api/events/:eventId', async (req) => {
    const { eventId } = parse(eventParam, req.params);
    await prisma.$transaction(async (tx) => {
      const [orders, handIns, closing] = await Promise.all([
        tx.order.count({ where: { eventId } }),
        tx.ticketHandIn.count({ where: { eventId } }),
        tx.closing.count({ where: { eventId } }),
      ]);
      if (orders + handIns + closing > 0) {
        throw new HttpError(409, 'This event already has orders, hand-ins or a closing and cannot be deleted');
      }
      await tx.eventDrink.deleteMany({ where: { eventId } });
      const r = await tx.event.deleteMany({ where: { id: eventId } });
      if (r.count === 0) throw new HttpError(404, 'Event not found');
    });
    publish({ type: 'events_changed' });
    return { ok: true };
  });

  // ---------- drink catalogue (no prices here: ticket costs belong to the event menu) ----------
  app.get('/api/drinks', async () =>
    prisma.drink.findMany({ orderBy: [{ category: 'asc' }, { name: 'asc' }] }),
  );

  app.post('/api/drinks', async (req, reply) => {
    const b = parse(z.object({ name: text(60), category: text(40) }), req.body);
    try {
      const drink = await prisma.drink.create({ data: b });
      return reply.code(201).send(drink);
    } catch (e) {
      if (isUniqueViolation(e)) throw new HttpError(409, 'A drink with this name already exists');
      throw e;
    }
  });

  app.patch('/api/drinks/:drinkId', async (req) => {
    const { drinkId } = parse(z.object({ drinkId: id }), req.params);
    const b = parse(
      z.object({ name: text(60).optional(), category: text(40).optional(), active: z.boolean().optional() }),
      req.body,
    );
    try {
      const drink = await prisma.drink.update({ where: { id: drinkId }, data: b });
      publish({ type: 'menu_changed' });
      return drink;
    } catch (e) {
      if (isUniqueViolation(e)) throw new HttpError(409, 'A drink with this name already exists');
      if (isNotFound(e)) throw new HttpError(404, 'Drink not found');
      throw e;
    }
  });

  // ---------- event menu ----------
  app.post('/api/events/:eventId/menu', async (req, reply) => {
    const { eventId } = parse(eventParam, req.params);
    const b = parse(z.object({ drinkId: id, ticketCost, available: z.boolean().default(true) }), req.body);
    await assertEventOpen(eventId);
    await assertEventActive(eventId);
    const last = await prisma.eventDrink.aggregate({ where: { eventId }, _max: { sortOrder: true } });
    try {
      const row = await prisma.eventDrink.create({
        data: { eventId, drinkId: b.drinkId, ticketCost: b.ticketCost, available: b.available, sortOrder: (last._max.sortOrder ?? -1) + 1 },
        include: { drink: { select: { name: true, category: true } } },
      });
      publish({ type: 'menu_changed' });
      return reply.code(201).send(row);
    } catch (e) {
      if (isUniqueViolation(e)) throw new HttpError(409, 'This drink is already on the menu');
      if (isForeignKeyViolation(e)) throw new HttpError(422, 'Unknown event or drink');
      throw e;
    }
  });

  /** A new ticket cost only applies to orders placed afterwards: existing order lines keep their own copy. */
  app.patch('/api/events/:eventId/menu/:drinkId', async (req) => {
    const { eventId, drinkId } = parse(menuParam, req.params);
    const b = parse(z.object({ ticketCost: ticketCost.optional(), available: z.boolean().optional() }), req.body);
    await assertEventOpen(eventId);
    await assertEventActive(eventId);
    try {
      const row = await prisma.eventDrink.update({
        where: { eventId_drinkId: { eventId, drinkId } },
        data: b,
        include: { drink: { select: { name: true, category: true } } },
      });
      publish({ type: 'menu_changed' });
      return row;
    } catch (e) {
      if (isNotFound(e)) throw new HttpError(404, 'This drink is not on the menu');
      throw e;
    }
  });

  app.delete('/api/events/:eventId/menu/:drinkId', async (req) => {
    const { eventId, drinkId } = parse(menuParam, req.params);
    await assertEventOpen(eventId);
    await assertEventActive(eventId);
    const used = await prisma.orderItem.count({ where: { drinkId, order: { eventId } } });
    if (used > 0) {
      throw new HttpError(409, 'This drink was already ordered in this event: mark it unavailable instead of removing it');
    }
    const r = await prisma.eventDrink.deleteMany({ where: { eventId, drinkId } });
    if (r.count === 0) throw new HttpError(404, 'This drink is not on the menu');
    publish({ type: 'menu_changed' });
    return { ok: true };
  });

  /** Sets the display order: the list of drink ids, first to last. */
  app.put('/api/events/:eventId/menu/order', async (req) => {
    const { eventId } = parse(eventParam, req.params);
    const b = parse(z.object({ drinkIds: z.array(id).min(1).max(200) }), req.body);
    await assertEventOpen(eventId);
    await assertEventActive(eventId);
    await prisma.$transaction(
      b.drinkIds.map((drinkId, index) =>
        prisma.eventDrink.updateMany({ where: { eventId, drinkId }, data: { sortOrder: index } }),
      ),
    );
    publish({ type: 'menu_changed' });
    return { ok: true };
  });

  /** Copy the menu (drinks and ticket costs) of another event, for example the first event for the second. */
  app.post('/api/events/:eventId/menu/copy', async (req) => {
    const { eventId } = parse(eventParam, req.params);
    const { fromEventId } = parse(z.object({ fromEventId: id }), req.body);
    if (fromEventId === eventId) throw new HttpError(400, 'Choose another event to copy from');
    await assertEventOpen(eventId);
    await assertEventActive(eventId);
    const source = await prisma.eventDrink.findMany({ where: { eventId: fromEventId }, orderBy: { sortOrder: 'asc' } });
    const last = await prisma.eventDrink.aggregate({ where: { eventId }, _max: { sortOrder: true } });
    const start = (last._max.sortOrder ?? -1) + 1;
    try {
      const r = await prisma.eventDrink.createMany({
        data: source.map((m, i) => ({ eventId, drinkId: m.drinkId, ticketCost: m.ticketCost, available: m.available, sortOrder: start + i })),
        skipDuplicates: true,
      });
      publish({ type: 'menu_changed' });
      return { added: r.count };
    } catch (e) {
      if (isForeignKeyViolation(e)) throw new HttpError(422, 'Unknown event');
      throw e;
    }
  });
}
