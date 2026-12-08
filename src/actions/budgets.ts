"use server";

import { revalidatePath } from "next/cache";

import { auth } from "@/lib/auth";
import { db } from "@/lib/db";
import { addMonthsClamped, formatMonthLabel, monthBounds } from "@/lib/dates";
import { parseCents } from "@/lib/money";
import {
  budgetLineInputSchema,
  budgetMonthSchema,
} from "@/lib/validation/budgets";

export type BudgetActionResult =
  | { ok: true; message?: string }
  | { ok: false; message: string };

/**
 * Starts an empty budget month.
 *
 * Idempotent: creating a period that already exists is a no-op, so a double
 * click cannot fail or duplicate. The period is keyed by `startsOn`, which the
 * schema enforces as unique per household.
 */
export async function createBudgetMonth(
  month: string,
): Promise<BudgetActionResult> {
  const session = await auth();
  const householdId = session?.user?.householdId;

  if (!householdId) {
    return { ok: false, message: "Your session expired. Sign in again." };
  }

  const parsed = budgetMonthSchema.safeParse(month);
  if (!parsed.success) {
    return { ok: false, message: "That is not a valid month." };
  }

  const { start, end } = monthBounds(parsed.data);
  const startsOn = new Date(`${start}T00:00:00.000Z`);

  await db.budgetPeriod.upsert({
    where: { householdId_startsOn: { householdId, startsOn } },
    create: {
      householdId,
      label: formatMonthLabel(parsed.data),
      startsOn,
      endsOn: new Date(`${end}T00:00:00.000Z`),
    },
    update: {},
  });

  revalidatePath("/budgets");
  return { ok: true };
}

/**
 * Copies the previous month's lines into the current month, creating the period.
 *
 * Archived categories are skipped: a line cannot be copied onto a category that
 * is no longer budgetable. The create-plus-copy is one transaction, so a month
 * is never left with a period but no lines from a half-finished copy.
 */
export async function copyPreviousBudget(
  month: string,
): Promise<BudgetActionResult> {
  const session = await auth();
  const householdId = session?.user?.householdId;

  if (!householdId) {
    return { ok: false, message: "Your session expired. Sign in again." };
  }

  const parsed = budgetMonthSchema.safeParse(month);
  if (!parsed.success) {
    return { ok: false, message: "That is not a valid month." };
  }

  const { start, end } = monthBounds(parsed.data);
  const prevStart = addMonthsClamped(start, -1);
  const startsOn = new Date(`${start}T00:00:00.000Z`);
  const endsOn = new Date(`${end}T00:00:00.000Z`);
  const prevStartsOn = new Date(`${prevStart}T00:00:00.000Z`);

  const result = await db.$transaction(async (tx) => {
    const existing = await tx.budgetPeriod.findUnique({
      where: { householdId_startsOn: { householdId, startsOn } },
      select: { id: true },
    });
    if (existing) {
      return { ok: false as const, message: "This month already has a budget." };
    }

    const previous = await tx.budgetPeriod.findFirst({
      where: { householdId, startsOn: prevStartsOn },
      include: {
        lines: { select: { categoryId: true, allocatedCents: true } },
      },
    });
    if (!previous) {
      return {
        ok: false as const,
        message: "There is no budget last month to copy.",
      };
    }

    const categoryIds = [
      ...new Set(previous.lines.map((line) => line.categoryId)),
    ];
    const active = await tx.category.findMany({
      where: { householdId, id: { in: categoryIds }, archivedAt: null },
      select: { id: true },
    });
    const activeIds = new Set(active.map((category) => category.id));
    const toCopy = previous.lines.filter((line) =>
      activeIds.has(line.categoryId),
    );

    const period = await tx.budgetPeriod.create({
      data: {
        householdId,
        label: formatMonthLabel(parsed.data),
        startsOn,
        endsOn,
      },
    });

    if (toCopy.length > 0) {
      await tx.budgetLine.createMany({
        data: toCopy.map((line) => ({
          budgetPeriodId: period.id,
          categoryId: line.categoryId,
          allocatedCents: line.allocatedCents,
        })),
      });
    }

    return { ok: true as const, copiedCount: toCopy.length };
  });

  if (!result.ok) {
    return result;
  }

  revalidatePath("/budgets");
  return {
    ok: true,
    message: `Copied ${result.copiedCount} line${
      result.copiedCount === 1 ? "" : "s"
    } from last month.`,
  };
}

/**
 * Adds or updates a line's allocation.
 *
 * The one-level-per-tree convention is enforced here, not only in the UI: a
 * line may not sit on a category whose parent or a child already has a line,
 * because both would count the same money. The amount is parsed from dollars to
 * cents at this boundary.
 */
export async function setBudgetLine(
  periodId: string,
  categoryId: string,
  amount: string,
): Promise<BudgetActionResult> {
  const session = await auth();
  const householdId = session?.user?.householdId;

  if (!householdId) {
    return { ok: false, message: "Your session expired. Sign in again." };
  }

  const parsed = budgetLineInputSchema.safeParse({ periodId, categoryId, amount });
  if (!parsed.success) {
    return { ok: false, message: "Check the category and amount." };
  }

  let amountCents: number;
  try {
    amountCents = parseCents(parsed.data.amount);
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "Enter a valid amount",
    };
  }

  const period = await db.budgetPeriod.findFirst({
    where: { id: parsed.data.periodId, householdId },
    select: { id: true },
  });
  if (!period) {
    return { ok: false, message: "That budget month no longer exists." };
  }

  const category = await db.category.findFirst({
    where: {
      id: parsed.data.categoryId,
      householdId,
      kind: "expense",
      archivedAt: null,
    },
    select: { id: true, parentId: true },
  });
  if (!category) {
    return {
      ok: false,
      message: "Choose one of the household's active expense categories.",
    };
  }

  const [existingLines, childIds] = await Promise.all([
    db.budgetLine.findMany({
      where: { budgetPeriodId: period.id },
      select: { categoryId: true },
    }),
    db.category.findMany({
      where: { householdId, parentId: category.id },
      select: { id: true },
    }),
  ]);

  const lined = new Set(existingLines.map((line) => line.categoryId));
  if (category.parentId && lined.has(category.parentId)) {
    return {
      ok: false,
      message: "That category's parent already has a line — budget at one level.",
    };
  }
  if (childIds.some((child) => lined.has(child.id))) {
    return {
      ok: false,
      message: "A subcategory already has a line — budget at one level.",
    };
  }

  await db.budgetLine.upsert({
    where: {
      budgetPeriodId_categoryId: {
        budgetPeriodId: period.id,
        categoryId: category.id,
      },
    },
    create: {
      budgetPeriodId: period.id,
      categoryId: category.id,
      allocatedCents: amountCents,
    },
    update: { allocatedCents: amountCents },
  });

  revalidatePath("/budgets");
  return { ok: true };
}

/**
 * Removes a line. A budget line is a plan, so a hard delete is right — there is
 * nothing historical to preserve, unlike a transaction.
 */
export async function removeBudgetLine(
  lineId: string,
): Promise<BudgetActionResult> {
  const session = await auth();
  const householdId = session?.user?.householdId;

  if (!householdId) {
    return { ok: false, message: "Your session expired. Sign in again." };
  }

  const line = await db.budgetLine.findFirst({
    where: { id: lineId, budgetPeriod: { householdId } },
    select: { id: true },
  });
  if (!line) {
    return { ok: false, message: "That line no longer exists." };
  }

  await db.budgetLine.delete({ where: { id: line.id } });
  revalidatePath("/budgets");
  return { ok: true };
}
