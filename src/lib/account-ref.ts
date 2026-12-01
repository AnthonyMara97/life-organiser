import { createHash } from "node:crypto";

/**
 * A one-way reference for an account number (D33).
 *
 * The app never stores or displays a real account number. It keeps a sha256
 * hash of the digits, and matches a bank narrative's account numbers by
 * hashing each digit-run in the text and comparing — a hash cannot be reversed,
 * so the real number is not recoverable from the database.
 */
export function accountNumberHash(accountNumber: string): string {
  const digits = accountNumber.replace(/\D/g, "");
  return createHash("sha256").update(digits).digest("hex");
}

/**
 * Digit runs of 6+ digits in a description. Australian account numbers and BSBs
 * are 6–9 digits, so this catches them while ignoring 4-digit dates and the
 * short reference numbers the bank sprinkles into narratives.
 */
export function accountNumberCandidates(text: string): string[] {
  return text.match(/\d{6,}/g) ?? [];
}
