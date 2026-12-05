import { db } from "@/lib/db";
import { DEFAULT_GO_MODEL } from "@/lib/go-model";

export async function getHouseholdModel(householdId: string): Promise<string> {
  const household = await db.household.findUniqueOrThrow({
    where: { id: householdId }, select: { goDecisionModel: true },
  });
  return household.goDecisionModel ?? DEFAULT_GO_MODEL;
}

export async function setHouseholdModel(householdId: string, modelId: string): Promise<void> {
  await db.household.update({
    where: { id: householdId }, data: { goDecisionModel: modelId }, select: { id: true },
  });
}
