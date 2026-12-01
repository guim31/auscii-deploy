-- CreateEnum
CREATE TYPE "ExpensePeriod" AS ENUM ('monthly', 'yearly');

-- AlterTable
ALTER TABLE "Site" ADD COLUMN     "monthlyFee" DOUBLE PRECISION;

-- CreateTable
CREATE TABLE "Expense" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "period" "ExpensePeriod" NOT NULL DEFAULT 'monthly',
    "note" TEXT,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);
