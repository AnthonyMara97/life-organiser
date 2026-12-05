import { beforeEach, describe, expect, it, vi } from "vitest";

import { saveHouseholdModel } from "@/actions/settings";

const { session, catalog, setModel, revalidate } = vi.hoisted(() => ({
  session: vi.fn(),
  catalog: vi.fn(),
  setModel: vi.fn(),
  revalidate: vi.fn(),
}));
vi.mock("@/lib/auth", () => ({ auth: session }));
vi.mock("@/server/household-model", () => ({ setHouseholdModel: setModel }));
vi.mock("next/cache", () => ({ revalidatePath: revalidate }));
vi.mock("@/server/decision-models", async (original) => ({
  ...(await original<typeof import("@/server/decision-models")>()),
  listDecisionModels: catalog,
}));

const idle = { status: "idle" as const };
const form = (modelId?: string | File) => {
  const data = new FormData();
  if (modelId !== undefined) data.set("modelId", modelId);
  return data;
};
const models = [
  { id: "jev-1.14", name: "Jev", description: null },
  { id: "brand-new-decision-9", name: "New", description: null },
];

describe("saveHouseholdModel", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    session.mockResolvedValue({ user: { householdId: "own-household" } });
    catalog.mockResolvedValue({ ok: true, models });
    setModel.mockResolvedValue(undefined);
  });

  it("saves a model that the live catalogue offers, for the session's household only", async () => {
    const result = await saveHouseholdModel(idle, form("brand-new-decision-9"));
    expect(result.status).toBe("success");
    expect(setModel).toHaveBeenCalledWith("own-household", "brand-new-decision-9");
    expect(revalidate).toHaveBeenCalledWith("/settings");
  });

  it("ignores any household id the client sends", async () => {
    const data = form("jev-1.14");
    data.set("householdId", "someone-else");
    await saveHouseholdModel(idle, data);
    expect(setModel).toHaveBeenCalledWith("own-household", "jev-1.14");
  });

  it("rejects incompatible, retired and malformed ids without writing", async () => {
    for (const bad of ["deepseek-v4-pro", "text-embedding-3-small", "retired-1", "../x", "", " jev-1.14"]) {
      expect((await saveHouseholdModel(idle, form(bad))).status).toBe("error");
    }
    expect((await saveHouseholdModel(idle, form())).status).toBe("error");
    expect((await saveHouseholdModel(idle, form(new File(["x"], "x")))).status).toBe("error");
    expect(setModel).not.toHaveBeenCalled();
  });

  it("leaves the stored choice alone when the catalogue is unavailable", async () => {
    catalog.mockResolvedValue({ ok: false, message: "down" });
    const result = await saveHouseholdModel(idle, form("jev-1.14"));
    expect(result).toMatchObject({ status: "error", message: expect.stringContaining("nothing was changed") });
    expect(setModel).not.toHaveBeenCalled();
  });

  it("refuses a missing session before touching the catalogue or storage", async () => {
    session.mockResolvedValue(null);
    expect((await saveHouseholdModel(idle, form("jev-1.14"))).status).toBe("error");
    expect(catalog).not.toHaveBeenCalled();
    expect(setModel).not.toHaveBeenCalled();
  });

  it("reports a storage failure without leaking details or claiming success", async () => {
    setModel.mockRejectedValue(new Error("db password leaked"));
    const result = await saveHouseholdModel(idle, form("jev-1.14"));
    expect(result.status).toBe("error");
    expect(JSON.stringify(result)).not.toContain("leaked");
    expect(revalidate).not.toHaveBeenCalled();
  });
});
