import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { suggestImportRow } from "@/actions/ai-review";

const { session, pending, assess, householdModel } = vi.hoisted(() => ({ session: vi.fn(), pending: vi.fn(), assess: vi.fn(), householdModel: vi.fn() }));
vi.mock("@/lib/auth", () => ({ auth: session }));
vi.mock("@/server/import", () => ({ listImportReview: pending }));
vi.mock("@/server/household-model", () => ({ getHouseholdModel: householdModel }));
vi.mock("@/server/ai-reconcile", () => ({ assessImportRow: assess, AiReviewError: class extends Error {} }));

const row = { id: "candidate", classification: { kind: "outgoing" } };
const suggestion = { action: "outgoing", counterpartId: null, counterpartyAccountId: null, confidence: 75, reason: "No offsetting credit." };

describe("AI review action", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv("OPENCODE_GO_API_KEY", "test-only");
    session.mockResolvedValue({ user: { id: "member", householdId: "own-household" } });
    pending.mockResolvedValue([row]);
    assess.mockResolvedValue(suggestion);
    householdModel.mockResolvedValue("gpt-6-luna-decision");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("sends the authorized household's saved model with the row", async () => {
    expect(await suggestImportRow("batch", row.id)).toEqual({ ok: true, suggestion });
    expect(householdModel).toHaveBeenCalledWith("own-household");
    expect(assess).toHaveBeenCalledWith(row, [row], "test-only", "gpt-6-luna-decision");
  });

  it("does not read a model preference for an unauthorized row", async () => {
    pending.mockResolvedValue([]);
    await suggestImportRow("batch", "other-household-row");
    expect(householdModel).not.toHaveBeenCalled();
  });

  it("refuses a missing session before loading financial data", async () => {
    session.mockResolvedValue(null);
    expect((await suggestImportRow("batch", row.id)).ok).toBe(false);
    expect(pending).not.toHaveBeenCalled();
    expect(assess).not.toHaveBeenCalled();
  });

  it("does not charge for an absent or ordinary row", async () => {
    pending.mockResolvedValue([{ id: "ordinary", classification: { kind: "ordinary" } }]);
    expect((await suggestImportRow("batch", "not-in-household")).ok).toBe(false);
    expect((await suggestImportRow("batch", "ordinary")).ok).toBe(false);
    expect(pending).toHaveBeenCalledWith("own-household", "batch");
    expect(assess).not.toHaveBeenCalled();
  });

  it("offers manual review when no subscription key is configured", async () => {
    vi.stubEnv("OPENCODE_GO_API_KEY", "");
    expect(await suggestImportRow("batch", row.id)).toMatchObject({ok: false, message: expect.stringContaining("manually")});
    expect(assess).not.toHaveBeenCalled();
  });

  it("does not double-charge overlapping calls and releases the lock after provider failure", async () => {
    const { promise, reject } = Promise.withResolvers<unknown>();
    assess.mockReturnValueOnce(promise);
    const first = suggestImportRow("batch", row.id);
    await vi.waitFor(() => expect(assess).toHaveBeenCalledOnce());
    expect((await suggestImportRow("batch", row.id)).ok).toBe(false);
    expect(assess).toHaveBeenCalledOnce();
    reject(new Error("private provider details"));
    const failure = await first;
    expect(failure.ok).toBe(false);
    expect(JSON.stringify(failure)).not.toContain("private provider details");
    expect(await suggestImportRow("batch", row.id)).toEqual({ ok: true, suggestion });
  });
});
