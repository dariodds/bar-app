// Sample data for TESTING. Plain JavaScript on purpose, so it also runs inside the production container:
//   dev Mac:  cd server && npm run seed
//   server:   docker compose exec app node prisma/seed.js
// Everything is prefixed "TEST" so it can be told apart from real data (the smoke test only touches TEST data).
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

const DRINKS = [
  { name: 'Beer', category: 'Beer', cost: 2 },
  { name: 'Wine (glass)', category: 'Wine', cost: 2 },
  { name: 'Soft drink', category: 'Soft', cost: 1 },
  { name: 'Water', category: 'Soft', cost: 1 },
  { name: 'Cocktail', category: 'Cocktail', cost: 3 },
];

async function main() {
  let event = await prisma.event.findFirst({ where: { name: 'TEST Event' } });
  if (!event) {
    event = await prisma.event.create({ data: { name: 'TEST Event', date: new Date() } });
  }

  let sort = 0;
  for (const d of DRINKS) {
    const drink = await prisma.drink.upsert({
      where: { name: d.name },
      update: {},
      create: { name: d.name, category: d.category },
    });
    await prisma.eventDrink.upsert({
      where: { eventId_drinkId: { eventId: event.id, drinkId: drink.id } },
      update: {},
      create: { eventId: event.id, drinkId: drink.id, ticketCost: d.cost, sortOrder: sort++ },
    });
  }

  for (const name of ['TEST Waiter 1', 'TEST Waiter 2', 'TEST Waiter 3']) {
    await prisma.waiter.upsert({ where: { name }, update: {}, create: { name } });
  }
  console.log('Seed done: event "TEST Event", 5 drinks, 3 waiters.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
