import { describe, expect, it } from "vitest";

import {
  summariseTransferPairs,
  type TransferLeg,
} from "../src/lib/transfer-pairs";

describe("summariseTransferPairs", () => {
  it("reduces two legs to one pair with the right direction and amount", () => {
    const legs: TransferLeg[] = [
      {
        groupId: "g1",
        amountCents: -50000,
        accountName: "Everyday",
        occurredOn: "2026-11-03",
      },
      {
        groupId: "g1",
        amountCents: 50000,
        accountName: "Savings",
        occurredOn: "2026-11-03",
      },
    ];

    expect(summariseTransferPairs(legs)).toEqual([
      {
        groupId: "g1",
        amountCents: 50000,
        fromAccountName: "Everyday",
        toAccountName: "Savings",
        occurredOn: "2026-11-03",
      },
    ]);
  });

  it("uses the earliest of two leg dates", () => {
    const legs: TransferLeg[] = [
      {
        groupId: "g1",
        amountCents: 12000,
        accountName: "Everyday",
        occurredOn: "2026-11-05",
      },
      {
        groupId: "g1",
        amountCents: -12000,
        accountName: "Cash",
        occurredOn: "2026-11-04",
      },
    ];

    const [pair] = summariseTransferPairs(legs);
    expect(pair.occurredOn).toBe("2026-11-04");
  });

  it("orders pairs newest first", () => {
    const legs: TransferLeg[] = [
      { groupId: "g1", amountCents: 10000, accountName: "A", occurredOn: "2026-11-01" },
      { groupId: "g1", amountCents: -10000, accountName: "B", occurredOn: "2026-11-01" },
      { groupId: "g2", amountCents: 20000, accountName: "A", occurredOn: "2026-11-20" },
      { groupId: "g2", amountCents: -20000, accountName: "C", occurredOn: "2026-11-20" },
    ];

    const pairs = summariseTransferPairs(legs);
    expect(pairs.map((pair) => pair.groupId)).toEqual(["g2", "g1"]);
  });

  it("drops a group missing a positive or negative side", () => {
    const legs: TransferLeg[] = [
      { groupId: "g1", amountCents: -50000, accountName: "Everyday", occurredOn: "2026-11-03" },
      { groupId: "g2", amountCents: 9000, accountName: "Cash", occurredOn: "2026-11-03" },
    ];

    expect(summariseTransferPairs(legs)).toEqual([]);
  });

  it("returns an empty list for no legs", () => {
    expect(summariseTransferPairs([])).toEqual([]);
  });
});
