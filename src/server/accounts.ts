import { db } from "@/lib/db";

export type AccountListRow = {
  id: string;
  name: string;
  type: "transaction" | "savings" | "cash" | "credit";
  bankRef: string | null;
  archived: boolean;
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
