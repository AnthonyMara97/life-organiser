import { db } from "@/lib/db";
import { liveTransactionWhere } from "@/server/transactions";

export type AccountListRow = {
  id: string;
  name: string;
  type: "transaction" | "savings" | "cash" | "credit";
  bankRef: string | null;
  archived: boolean;
};

export type AccountBalanceRow = AccountListRow & {
  /** Opening balance plus every live transaction on the account (D4). */
  balanceCents: number;
};

/**
 * Every account, in the order the filters and the import mapping use.
 *
 * Archived accounts are included with a flag: an imported row may point at an
 * account archived since, and it must still be readable and re-filed. The
 * create form is the one caller that filters them out.
 */
export async function listAccounts(
  householdId: string,
): Promise<AccountListRow[]> {
  const accounts = await db.account.findMany({
    where: { householdId },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      type: true,
      bankRef: true,
      archivedAt: true,
    },
  });

  return accounts.map((account) => ({
    id: account.id,
    name: account.name,
    type: account.type,
    bankRef: account.bankRef,
    archived: account.archivedAt !== null,
  }));
}

/**
 * The account list with a computed balance, for the accounts screen.
 *
 * The balance is derived, never stored (D4): `openingBalanceCents` plus the sum
 * of every live transaction on the account, both tiers counted (the Week 4
 * ledger decision — a row that has landed is real money, reviewed or not). One
 * grouped query supplies every account's sum rather than a query per account.
 */
export async function listAccountsWithBalances(
  householdId: string,
): Promise<AccountBalanceRow[]> {
  const [accounts, sums] = await Promise.all([
    db.account.findMany({
      where: { householdId },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        type: true,
        bankRef: true,
        archivedAt: true,
        openingBalanceCents: true,
      },
    }),
    db.transaction.groupBy({
      by: ["accountId"],
      where: liveTransactionWhere(householdId),
      _sum: { amountCents: true },
    }),
  ]);

  const sumByAccount = new Map(
    sums.map((row) => [row.accountId, row._sum.amountCents ?? 0]),
  );

  return accounts.map((account) => ({
    id: account.id,
    name: account.name,
    type: account.type,
    bankRef: account.bankRef,
    archived: account.archivedAt !== null,
    balanceCents:
      account.openingBalanceCents + (sumByAccount.get(account.id) ?? 0),
  }));
}
