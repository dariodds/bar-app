/*
  Warnings:

  - You are about to drop the column `waiterId` on the `Closing` table. All the data in the column will be lost.
  - You are about to drop the column `waiterId` on the `Order` table. All the data in the column will be lost.
  - You are about to drop the column `waiterId` on the `TicketHandIn` table. All the data in the column will be lost.
  - You are about to drop the `Waiter` table. If the table is not empty, all the data it contains will be lost.
  - A unique constraint covering the columns `[eventId]` on the table `Closing` will be added. If there are existing duplicate values, this will fail.

*/
-- DropForeignKey
ALTER TABLE "Closing" DROP CONSTRAINT "Closing_waiterId_fkey";

-- DropForeignKey
ALTER TABLE "Order" DROP CONSTRAINT "Order_waiterId_fkey";

-- DropForeignKey
ALTER TABLE "TicketHandIn" DROP CONSTRAINT "TicketHandIn_waiterId_fkey";

-- DropIndex
DROP INDEX "Closing_eventId_waiterId_key";

-- DropIndex
DROP INDEX "Order_eventId_waiterId_status_idx";

-- DropIndex
DROP INDEX "TicketHandIn_eventId_waiterId_idx";

-- AlterTable
ALTER TABLE "Closing" DROP COLUMN "waiterId";

-- AlterTable
ALTER TABLE "Order" DROP COLUMN "waiterId";

-- AlterTable
ALTER TABLE "TicketHandIn" DROP COLUMN "waiterId";

-- DropTable
DROP TABLE "Waiter";

-- CreateIndex
CREATE UNIQUE INDEX "Closing_eventId_key" ON "Closing"("eventId");

-- CreateIndex
CREATE INDEX "TicketHandIn_eventId_idx" ON "TicketHandIn"("eventId");
