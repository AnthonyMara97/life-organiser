/**
 * A tiny in-memory stand-in for the Prisma client, just wide enough for the
 * import review: it never touches a real database.
 *
 * Two behaviours matter for what the tests prove. `$transaction` snapshots the
 * rows and restores them if the callback throws, so a half-written settlement
 * is visible as one. And a write made outside a transaction throws, so settling
 * through anything but `$transaction` cannot pass unnoticed.
 */

export type FakeRow = {
  id: string;
  householdId: string;
  accountId: string;
  categoryId: string | null;
  amountCents: number;
  occurredOn: Date;
  description: string;
  status: "needs_review" | "confirmed";
  transferGroupId: string | null;
  importBatchId: string | null;
  deletedAt: Date | null;
};

type FakeAccount = {
  id: string;
  householdId: string;
  name: string;
  bankRef: string | null;
};

type Condition = null | string | number | Date | { in: string[] };
type Where = Record<string, Condition>;

export const store = {
  rows: [] as FakeRow[],
  accounts: [] as FakeAccount[],
  batches: [] as Array<{ id: string; householdId: string }>,
  /** Runs before the nth write of a transaction: simulates a concurrent edit. */
  beforeWrite: null as ((call: number) => void) | null,
  writes: 0,
};

export function resetStore(): void {
  store.rows = [];
  store.accounts = [];
  store.batches = [];
  store.beforeWrite = null;
  store.writes = 0;
}

function matches(row: FakeRow, where: Where): boolean {
  return Object.entries(where).every(([key, condition]) => {
    const value = (row as Record<string, unknown>)[key];
    if (
      condition !== null &&
      typeof condition === "object" &&
      "in" in condition
    ) {
      return condition.in.includes(String(value));
    }
    return value === condition;
  });
}

function withAccount(row: FakeRow) {
  const account = store.accounts.find((candidate) => candidate.id === row.accountId);
  return { ...row, account: { name: account?.name ?? "" } };
}

const client = {
  importBatch: {
    findFirst: async ({ where }: { where: { id: string; householdId: string } }) =>
      store.batches.find(
        (batch) => batch.id === where.id && batch.householdId === where.householdId,
      ) ?? null,
  },
  transaction: {
    findMany: async ({ where }: { where: Where }) =>
      store.rows.filter((row) => matches(row, where)).map(withAccount),
    updateMany: async ({
      where,
      data,
    }: {
      where: Where;
      data: Partial<FakeRow>;
    }) => {
      store.writes += 1;
      store.beforeWrite?.(store.writes);
      const hit = store.rows.filter((row) => matches(row, where));
      for (const row of hit) Object.assign(row, data);
      return { count: hit.length };
    },
  },
  account: {
    findMany: async ({ where }: { where: { householdId: string } }) =>
      store.accounts.filter((account) => account.householdId === where.householdId),
  },
  user: {
    findMany: async () => [] as Array<{ name: string | null }>,
  },
};

export const fakeDb = {
  ...client,
  // Outside a transaction the row writes are refused.
  transaction: {
    findMany: client.transaction.findMany,
    updateMany: async () => {
      throw new Error("Row writes must happen inside a transaction.");
    },
  },
  $transaction: async <T>(run: (tx: typeof client) => Promise<T>): Promise<T> => {
    const snapshot = structuredClone(store.rows);
    try {
      return await run(client);
    } catch (error) {
      store.rows = snapshot;
      throw error;
    }
  },
};
