// Sample data for TESTING. Plain JavaScript on purpose, so it also runs inside the production container:
//   dev Mac:  cd server && npm run seed
//   server:   docker compose exec app node prisma/seed.js
// The event is named "TEST Event" so it can be told apart from real data (the smoke test only touches TEST events).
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

  console.log('Seed done: event "TEST Event", 5 drinks.');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
