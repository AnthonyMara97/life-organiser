-- CreateTable
CREATE TABLE "MerchantRule" (
    "id" TEXT NOT NULL,
    "householdId" TEXT NOT NULL,
    "merchantKey" TEXT NOT NULL,
    "merchant" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "MerchantRule_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "MerchantRule_householdId_idx" ON "MerchantRule"("householdId");

-- CreateIndex
CREATE INDEX "MerchantRule_categoryId_idx" ON "MerchantRule"("categoryId");

-- CreateIndex
CREATE UNIQUE INDEX "MerchantRule_householdId_merchantKey_key" ON "MerchantRule"("householdId", "merchantKey");

-- AddForeignKey
ALTER TABLE "MerchantRule" ADD CONSTRAINT "MerchantRule_householdId_fkey" FOREIGN KEY ("householdId") REFERENCES "Household"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MerchantRule" ADD CONSTRAINT "MerchantRule_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
