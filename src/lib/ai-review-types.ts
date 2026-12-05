export const AI_THRESHOLD = 80;

/** An editable review draft. The provider cannot post or mutate transactions. */
export type AiSuggestion = {
  action: "internal" | "incoming" | "outgoing";
  counterpartyAccountId: string | null;
  counterpartId: string | null;
  confidence: number;
  reason: string;
};
