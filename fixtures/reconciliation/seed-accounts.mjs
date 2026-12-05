// Run from the repo root: node --env-file=.env.local fixtures/reconciliation/seed-accounts.mjs
// Then upload the three neighbouring CSVs in a single import, matching filenames to accounts.
import { accountNumberHash } from '../../src/lib/account-ref.ts';
import { isLocalTestDatabase, localEmail } from '../../src/lib/local-login.ts';

if (process.env.NODE_ENV === 'production' || !isLocalTestDatabase(process.env.DATABASE_URL)) {
  throw new Error('These fictional accounts are for a local test database only.');
}
const { db } = await import('../../src/lib/db.ts');
try {
  const { householdId } = await db.user.findUniqueOrThrow({ where: { email: localEmail }, select: { householdId: true } });
  await db.$transaction(async (tx) => {
    for (const [slug, name, type, number, openingBalanceCents] of [
      ['westpac-everyday', 'Westpac Everyday', 'transaction', '000990101', 285032],
      ['gsb-reserve', 'GSB Reserve', 'savings', '000990202', 642081],
      ['westpac-bills', 'Westpac Bills', 'transaction', '000990303', 135000],
    ]) {
      const id = `${householdId}-fixture-${slug}`;
      await tx.account.upsert({ where: { id }, update: {}, create: {
        id, householdId, name, type, openingBalanceCents, bankRef: accountNumberHash(number),
      } });
    }
  });
} finally {
  await db.$disconnect();
}
