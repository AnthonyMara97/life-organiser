import { randomBytes } from "node:crypto";
import { appendFileSync, chmodSync } from "node:fs";
import { isLocalTestDatabase, localEmail, localUsername } from "../src/lib/local-login.ts";

if (process.env.NODE_ENV === "production" || !isLocalTestDatabase(process.env.DATABASE_URL)) {
  throw new Error("Local seeding requires a loopback PostgreSQL URL without query parameters and a non-production environment.");
}

const { db } = await import("../src/lib/db.ts");
try {
  await db.$transaction(async (tx) => {
    const households = await tx.household.findMany({ select: { id: true }, take: 2 });
    if (households.length > 1) throw new Error("Expected at most one local household.");
    const household = households[0] ?? await tx.household.create({ data: { name: "Local household" } });
    await tx.user.upsert({
      where: { email: localEmail }, update: {},
      create: { email: localEmail, name: "Local Tester", householdId: household.id },
    });
  });
  if (!process.env.LOCAL_TEST_PASSWORD) {
    chmodSync(".env.local", 0o600);
    appendFileSync(".env.local", `\nLOCAL_TEST_PASSWORD=${randomBytes(18).toString("base64url")}\n`);
  }
  console.log(`Local account ready. Username: ${localUsername}. Password: LOCAL_TEST_PASSWORD in .env.local.`);
} finally {
  await db.$disconnect();
}
