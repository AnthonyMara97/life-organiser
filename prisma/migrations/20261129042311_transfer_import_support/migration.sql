-- DropIndex
DROP INDEX "Transaction_householdId_fingerprint_key";

-- AlterTable
ALTER TABLE "Account" ADD COLUMN     "bankRef" TEXT;

-- AlterTable
ALTER TABLE "Transaction" ALTER COLUMN "categoryId" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "Transaction_householdId_fingerprint_idx" ON "Transaction"("householdId", "fingerprint");
