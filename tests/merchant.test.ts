import { describe, expect, it } from "vitest";

import { redactDescription } from "../src/lib/account-ref";
import { extractMerchant, normaliseMerchantKey } from "../src/lib/merchant";

describe("normaliseMerchantKey", () => {
  it("lowercases, trims and collapses whitespace", () => {
    expect(normaliseMerchantKey("  Coles   Supermarkets  ")).toBe(
      "coles supermarkets",
    );
  });

  it("strips punctuation", () => {
    expect(normaliseMerchantKey("Walker's Doughnuts & Co.")).toBe(
      "walkers doughnuts",
    );
    expect(normaliseMerchantKey("UBER *EATS")).toBe("uber eats");
    expect(normaliseMerchantKey("POINT COOK FRUIT & VEG")).toBe(
      "point cook fruit veg",
    );
  });

  it("strips trailing legal suffixes", () => {
    expect(normaliseMerchantKey("SANYI GROUP PTY LTD")).toBe("sanyi group");
    expect(normaliseMerchantKey("Coles Supermarkets Australia Pty Ltd")).toBe(
      "coles supermarkets australia",
    );
    expect(normaliseMerchantKey("Anytime Fitness Roxburgh Park Ltd")).toBe(
      "anytime fitness roxburgh park",
    );
  });

  it("does not strip a suffix that is the whole name", () => {
    expect(normaliseMerchantKey("Limited")).toBe("");
  });

  it("returns an empty key for blank input", () => {
    expect(normaliseMerchantKey("")).toBe("");
    expect(normaliseMerchantKey("  - * ")).toBe("");
  });
});

describe("extractMerchant", () => {
  it("strips a card-purchase rail, store number and date", () => {
    expect(extractMerchant("Card Purchase PAYW COLES 0537 POINT COOK 16/11/26")).toBe(
      "COLES POINT COOK",
    );
  });

  it("strips the VISA card-purchase rail", () => {
    expect(
      extractMerchant("Card Purchase VISA MICROSOFT*XBOX GAME PA SYDNEY 23/11/26"),
    ).toBe("MICROSOFT XBOX GAME PA SYDNEY");
  });

  it("strips a debit-card-purchase rail and trailing country", () => {
    expect(
      extractMerchant("DEBIT CARD PURCHASE STEAMGAMES.COM 4259522 BELLEVUE     USA"),
    ).toBe("STEAMGAMES COM BELLEVUE USA");
  });

  it("strips an EFTPOS rail and terminal number", () => {
    expect(
      extractMerchant("EFTPOS DEBIT 0347925 COLES 7703 ROXBURGH PARK 12/11"),
    ).toBe("COLES ROXBURGH PARK");
  });

  it("strips a BPAY rail and its reference", () => {
    expect(
      extractMerchant("BPAY BPAY ORIGIN ENERGY REF: 20261128091856192"),
    ).toBe("ORIGIN ENERGY");
  });

  it("strips an ePayment rail and its reference", () => {
    expect(
      extractMerchant("ePayment From:MEDIBANK PRIVATE REF: 007755956444"),
    ).toBe("MEDIBANK PRIVATE");
  });

  it("keeps the payer after a Fast Pymt rail", () => {
    expect(extractMerchant("Fast Pymt In REF:Hnry - MyAutonomy")).toBe(
      "Hnry MyAutonomy",
    );
  });

  it("returns an empty string for a bare rail with nothing left", () => {
    expect(extractMerchant("Fast Pymt In")).toBe("");
  });

  it("collapses odd separators and keeps a short-digit name", () => {
    expect(extractMerchant("Card Purchase PAYW 7 ELEVEN 1206 MELBOURNE 13/11/26")).toBe(
      "7 ELEVEN MELBOURNE",
    );
  });
});

describe("redactDescription", () => {
  it("masks 6+ digit runs (account numbers, references)", () => {
    expect(
      redactDescription("Fee Free Txn Transfer To: 814282 52229774 O'Riordan"),
    ).toBe("Fee Free Txn Transfer To: ###### ######## O'Riordan");
  });

  it("leaves short digit runs (store numbers, dates) intact", () => {
    expect(redactDescription("Card Purchase PAYW COLES 0537 POINT COOK 16/11/26")).toBe(
      "Card Purchase PAYW COLES 0537 POINT COOK 16/11/26",
    );
  });
});
