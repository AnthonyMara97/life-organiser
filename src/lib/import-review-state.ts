import { z } from "zod";

import { AI_THRESHOLD, type AiSuggestion } from "@/lib/ai-review-types";
import { daysBetween } from "@/lib/dates";

/**
 * The review screen's decisions, as plain data and pure functions.
 *
 * Every row that needs a human is a candidate. Each candidate carries a
 * decision (action, other account, exact counterpart row) plus who set it and
 * whether it is confirmed. Nothing here talks to the network or the database;
 * the AI only ever contributes a suggestion that is applied through
 * `applySuggestion`, and the human's own choices are never overwritten by it.
 *
 * Invariants kept by `normalize`, which every transition ends with:
 *  - a confirmed row has no issues (an edit that breaks a pairing un-confirms
 *    both legs);
 *  - an internal transfer is only ever confirmed when its two legs agree
 *    (reciprocal rows and accounts, no third row claiming either leg);
 *  - AI scores >= AI_THRESHOLD default a row to confirmed only when the
 *    decision still equals the suggestion and, for internal transfers, both
 *    candidate legs are scored >= AI_THRESHOLD and reciprocal. Everything else
 *    stays unchecked until the human ticks it.
 */

export type ReviewAction = AiSuggestion["action"];

/**
 * How close two legs must be for a counterpart to be pre-selected. Choosing
 * one is never limited by date: a human can link a transfer that cleared
 * later, as settlement (src/lib/import-settlement.ts) has no date window either.
 */
export const PRESELECT_WINDOW_DAYS = 3;

/** The slice of a review row this module needs. */
export type ReviewableRow = {
  id: string;
  accountId: string;
  accountName: string;
  amountCents: number;
  occurredOn: string;
  description: string;
  classification: {
    kind: "ordinary" | "internal" | "incoming" | "outgoing";
    counterpartyAccountId?: string;
  };
};

export type RowState = {
  action: ReviewAction;
  /** The other account, "" until chosen. Only meaningful for `internal`. */
  counterpartyAccountId: string;
  /** The exact other leg, "" until chosen. Only meaningful for `internal`. */
  counterpartId: string;
  reviewed: boolean;
  /** Who set `reviewed`: the AI-agreement default or a human tick/untick. */
  reviewedBy: "ai" | "human" | null;
  /** True once a human changed this row, directly or by pairing it. */
  touched: boolean;
  suggestion: AiSuggestion | null;
};

export type ReviewStates = Record<string, RowState>;

export type RowIssues = {
  messages: string[];
  /** True when the only problem is a candidate leg that does not mirror this row. */
  canPair: boolean;
};

export function isCandidate(row: ReviewableRow): boolean {
  return row.classification.kind !== "ordinary";
}

export function actionLabel(action: ReviewAction): string {
  if (action === "internal") return "an internal transfer";
  if (action === "incoming") return "an incoming payment";
  return "an external transfer";
}

/**
 * Rows that could be the other leg of `row` if the money went to `accountId`:
 * another row waiting for review, in that account, with the same amount and the
 * opposite sign, on any date. Closest date first. Settlement only links two
 * rows that are both under review, and it requires no transfer wording and no
 * date window, so neither is required here.
 */
export function counterpartOptions<T extends ReviewableRow>(
  rows: T[],
  row: ReviewableRow,
  accountId: string,
): T[] {
  if (!accountId || accountId === row.accountId || row.amountCents === 0) return [];
  return rows
    .filter(
      (other) =>
        isCandidate(other) &&
        other.id !== row.id &&
        other.accountId === accountId &&
        other.amountCents === -row.amountCents,
    )
    .sort((a, b) => daysApart(row, a) - daysApart(row, b) || a.id.localeCompare(b.id));
}

export function daysApart(a: ReviewableRow, b: ReviewableRow): number {
  return Math.abs(daysBetween(a.occurredOn, b.occurredOn));
}

/**
 * The counterpart to pre-select: among options within PRESELECT_WINDOW_DAYS, the
 * only one, or the only one itself detected as a transfer back to this row's
 * account. Otherwise "": a later match is for the human to choose.
 */
export function defaultCounterpart(
  rows: ReviewableRow[],
  row: ReviewableRow,
  accountId: string,
): string {
  const options = counterpartOptions(rows, row, accountId).filter(
    (option) => daysApart(row, option) <= PRESELECT_WINDOW_DAYS,
  );
  if (options.length === 1) return options[0].id;
  const mirrored = options.filter(
    (option) =>
      option.classification.kind === "internal" &&
      option.classification.counterpartyAccountId === row.accountId,
  );
  return mirrored.length === 1 ? mirrored[0].id : "";
}

function detectedState(rows: ReviewableRow[], row: ReviewableRow): RowState {
  const base = {
    reviewed: false,
    reviewedBy: null,
    touched: false,
    suggestion: null,
  } as const;
  const { classification } = row;
  if (classification.kind === "internal") {
    const accountId = classification.counterpartyAccountId ?? "";
    return {
      ...base,
      action: "internal",
      counterpartyAccountId: accountId,
      counterpartId: defaultCounterpart(rows, row, accountId),
    };
  }
  return {
    ...base,
    action: classification.kind === "incoming" ? "incoming" : "outgoing",
    counterpartyAccountId: "",
    counterpartId: "",
  };
}

export function initialStates(rows: ReviewableRow[]): ReviewStates {
  const states: ReviewStates = {};
  for (const row of rows) {
    if (isCandidate(row)) states[row.id] = detectedState(rows, row);
  }
  return states;
}

function describe(row: ReviewableRow): string {
  return `"${row.description}" (${row.accountName})`;
}

/**
 * What stops each row from being confirmed, as the server's settlement would
 * refuse it. An incoming or outgoing row must match the direction of its money.
 * An internal row needs its account, an exact counterpart under review that
 * fits it, and a counterpart that points straight back; no third row may claim
 * either leg.
 */
export function findIssues(
  rows: ReviewableRow[],
  states: ReviewStates,
): Record<string, RowIssues> {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const claims = new Map<string, string[]>();
  for (const [id, state] of Object.entries(states)) {
    if (state.action === "internal" && state.counterpartId) {
      claims.set(state.counterpartId, [...(claims.get(state.counterpartId) ?? []), id]);
    }
  }

  const result: Record<string, RowIssues> = {};
  for (const row of rows) {
    const state = states[row.id];
    if (!state) continue;
    const messages: string[] = [];
    let canPair = false;

    if (state.action !== "internal") {
      // The one fact an external decision can contradict is the direction of the money.
      if ((state.action === "incoming") !== (row.amountCents >= 0)) {
        messages.push(
          state.action === "incoming"
            ? "An incoming payment must be money in."
            : "An outgoing payment must be money out.",
        );
      }
    } else {
      if (!state.counterpartyAccountId) {
        messages.push("Choose the other account.");
      } else if (state.counterpartyAccountId === row.accountId) {
        messages.push("The other account must differ from this one.");
      } else if (!state.counterpartId) {
        messages.push(
          counterpartOptions(rows, row, state.counterpartyAccountId).length === 0
            ? "No matching transaction in that account in this import. Mark it as external instead."
            : "Choose the matching transaction in the other account.",
        );
      } else {
        const other = byId.get(state.counterpartId);
        if (
          !other ||
          !counterpartOptions(rows, row, state.counterpartyAccountId).some(
            (option) => option.id === other.id,
          )
        ) {
          messages.push("The chosen counterpart does not fit this transaction.");
        } else {
          const otherState = states[other.id];
          const rivals = (claims.get(other.id) ?? []).filter((id) => id !== row.id);
          const loneClaim = (claims.get(other.id) ?? []).length === 1;

          if (otherState) {
            if (otherState.action !== "internal") {
              messages.push(
                `${describe(other)} is currently marked as ${actionLabel(otherState.action)}.`,
              );
              canPair = true;
            } else if (
              otherState.counterpartId !== row.id ||
              otherState.counterpartyAccountId !== row.accountId
            ) {
              messages.push(`${describe(other)} is paired with a different transaction.`);
              canPair = true;
            }
          }
          if (!loneClaim && rivals.length > 0) {
            messages.push(
              `${describe(other)} is also claimed by ${rivals
                .map((id) => describe(byId.get(id) ?? other))
                .join(", ")}.`,
            );
            canPair = false;
          }
        }
      }
    }

    result[row.id] = { messages, canPair };
  }
  return result;
}

function matchesSuggestion(state: RowState): boolean {
  const suggestion = state.suggestion;
  if (!suggestion || suggestion.action !== state.action) return false;
  if (state.action !== "internal") return true;
  return (
    state.counterpartyAccountId === (suggestion.counterpartyAccountId ?? "") &&
    state.counterpartId === (suggestion.counterpartId ?? "")
  );
}

function scoreOk(suggestion: AiSuggestion | null): boolean {
  return (
    suggestion !== null &&
    Number.isFinite(suggestion.confidence) &&
    suggestion.confidence >= AI_THRESHOLD
  );
}

function autoConfirmable(
  row: ReviewableRow,
  state: RowState,
  states: ReviewStates,
  issues: Record<string, RowIssues>,
): boolean {
  if (!scoreOk(state.suggestion) || !matchesSuggestion(state)) return false;
  if ((issues[row.id]?.messages.length ?? 0) > 0) return false;
  if (state.action !== "internal") return true;

  // Internal: the other leg must be a row under review that agrees with us
  // (the issue check above already proved it points back), is itself clean,
  // and is either a human's decision or an equally strong AI suggestion.
  const other = states[state.counterpartId];
  if (!other || (issues[state.counterpartId]?.messages.length ?? 0) > 0) return false;
  if (other.touched) return true;
  return scoreOk(other.suggestion) && matchesSuggestion(other);
}

/** Re-establishes the invariants after any change. Pure; returns the same object when nothing changed. */
export function normalize(
  rows: ReviewableRow[],
  states: ReviewStates,
): ReviewStates {
  const issues = findIssues(rows, states);
  let next: ReviewStates | null = null;

  for (const row of rows) {
    const state = states[row.id];
    if (!state) continue;
    let updated = state;

    if (updated.reviewed && (issues[row.id]?.messages.length ?? 0) > 0) {
      updated = { ...updated, reviewed: false };
    }
    if (!updated.touched && updated.reviewedBy !== "human") {
      const ok = autoConfirmable(row, updated, states, issues);
      if (ok && !updated.reviewed) {
        updated = { ...updated, reviewed: true, reviewedBy: "ai" };
      } else if (!ok && updated.reviewedBy === "ai") {
        updated = { ...updated, reviewed: false, reviewedBy: null };
      }
    }

    if (updated !== state) {
      next = next ?? { ...states };
      next[row.id] = updated;
    }
  }
  return next ?? states;
}

/**
 * Records an AI suggestion. The decision follows it only while the row is
 * untouched and unconfirmed; otherwise the suggestion is kept as information.
 */
export function applySuggestion(
  rows: ReviewableRow[],
  states: ReviewStates,
  rowId: string,
  suggestion: AiSuggestion,
): ReviewStates {
  const row = rows.find((candidate) => candidate.id === rowId);
  const state = states[rowId];
  if (!row || !state) return states;

  let updated: RowState = { ...state, suggestion };
  if (!state.touched && !state.reviewed) {
    if (suggestion.action === "internal") {
      const accountId = suggestion.counterpartyAccountId ?? "";
      const named = suggestion.counterpartId ?? "";
      const valid = counterpartOptions(rows, row, accountId).some(
        (option) => option.id === named,
      );
      updated = {
        ...updated,
        action: "internal",
        counterpartyAccountId: accountId,
        counterpartId: valid ? named : defaultCounterpart(rows, row, accountId),
      };
    } else {
      updated = {
        ...updated,
        action: suggestion.action,
        counterpartyAccountId: "",
        counterpartId: "",
      };
    }
  }
  return normalize(rows, { ...states, [rowId]: updated });
}

function mirror(other: RowState, row: ReviewableRow, rowId: string): RowState {
  return {
    ...other,
    action: "internal",
    counterpartyAccountId: row.accountId,
    counterpartId: rowId,
    reviewed: false,
    reviewedBy: "human",
    touched: true,
  };
}

export type RowEdit = {
  action?: ReviewAction;
  counterpartyAccountId?: string;
  counterpartId?: string;
};

/**
 * A human edit. Clears this row's confirmation and marks it human-owned. When
 * it names a counterpart that is still just detected or AI-suggested, that row
 * is paired back so both sides agree; a counterpart the human already decided
 * is left alone and flagged, with an explicit "pair" action to override it.
 */
export function editRow(
  rows: ReviewableRow[],
  states: ReviewStates,
  rowId: string,
  edit: RowEdit,
): ReviewStates {
  const row = rows.find((candidate) => candidate.id === rowId);
  const state = states[rowId];
  if (!row || !state) return states;

  let { action, counterpartyAccountId, counterpartId } = state;
  if (edit.action !== undefined && edit.action !== action) {
    action = edit.action;
    if (action === "internal") {
      counterpartyAccountId =
        row.classification.kind === "internal"
          ? (row.classification.counterpartyAccountId ?? "")
          : "";
      counterpartId = defaultCounterpart(rows, row, counterpartyAccountId);
    } else {
      counterpartyAccountId = "";
      counterpartId = "";
    }
  }
  if (edit.counterpartyAccountId !== undefined) {
    counterpartyAccountId = edit.counterpartyAccountId;
    counterpartId = defaultCounterpart(rows, row, counterpartyAccountId);
  }
  if (edit.counterpartId !== undefined) {
    counterpartId = edit.counterpartId;
  }

  const next: ReviewStates = {
    ...states,
    [rowId]: {
      ...state,
      action,
      counterpartyAccountId,
      counterpartId,
      reviewed: false,
      reviewedBy: "human",
      touched: true,
    },
  };

  const other = action === "internal" && counterpartId ? next[counterpartId] : undefined;
  if (other && !other.touched) {
    next[counterpartId] = mirror(other, row, rowId);
  }
  return normalize(rows, next);
}

/** Makes the counterpart leg mirror `rowId`, overriding whatever it was set to. */
export function pairCounterpart(
  rows: ReviewableRow[],
  states: ReviewStates,
  rowId: string,
): ReviewStates {
  const row = rows.find((candidate) => candidate.id === rowId);
  const state = states[rowId];
  const other = state ? states[state.counterpartId] : undefined;
  if (!row || !state || state.action !== "internal" || !other) return states;
  return normalize(rows, {
    ...states,
    [state.counterpartId]: mirror(other, row, rowId),
  });
}

/** A human tick or untick. A tick on a row with issues is dropped by `normalize`. */
export function setReviewed(
  rows: ReviewableRow[],
  states: ReviewStates,
  rowId: string,
  reviewed: boolean,
): ReviewStates {
  const state = states[rowId];
  if (!state) return states;
  return normalize(rows, {
    ...states,
    [rowId]: { ...state, reviewed, reviewedBy: "human", touched: true },
  });
}

/** Rows the AI should still look at: unconfirmed, unsuggested, untouched by a human. */
export function pendingForAi<T extends ReviewableRow>(
  rows: T[],
  states: ReviewStates,
): T[] {
  return rows.filter((row) => {
    const state = states[row.id];
    return state && !state.reviewed && !state.suggestion && !state.touched;
  });
}

function reassessable(state: RowState | undefined): state is RowState {
  return (
    !!state &&
    state.suggestion !== null &&
    !state.reviewed &&
    !state.touched &&
    state.reviewedBy !== "human"
  );
}

/** Rows holding an unresolved AI suggestion: unconfirmed, never touched by a human. */
export function reassessableForAi<T extends ReviewableRow>(
  rows: T[],
  states: ReviewStates,
): T[] {
  return rows.filter((row) => reassessable(states[row.id]));
}

/**
 * Swaps a fresh suggestion in for an unresolved one. A row a human has since
 * confirmed or touched keeps everything it had; an identical suggestion changes
 * nothing, so replaying a result is safe.
 */
export function replaceSuggestion(
  rows: ReviewableRow[],
  states: ReviewStates,
  rowId: string,
  suggestion: AiSuggestion,
): ReviewStates {
  const state = states[rowId];
  if (!reassessable(state)) return states;
  if (JSON.stringify(state.suggestion) === JSON.stringify(suggestion)) return states;
  return applySuggestion(rows, states, rowId, suggestion);
}

export type ReviewCounts = {
  total: number;
  confirmed: number;
  needsYou: number;
  aiConfirmed: number;
  suggested: number;
};

export function summarize(rows: ReviewableRow[], states: ReviewStates): ReviewCounts {
  const counts: ReviewCounts = {
    total: 0,
    confirmed: 0,
    needsYou: 0,
    aiConfirmed: 0,
    suggested: 0,
  };
  for (const row of rows) {
    const state = states[row.id];
    if (!state) continue;
    counts.total += 1;
    if (state.reviewed) counts.confirmed += 1;
    else counts.needsYou += 1;
    if (state.reviewed && state.reviewedBy === "ai") counts.aiConfirmed += 1;
    if (state.suggestion) counts.suggested += 1;
  }
  return counts;
}

/** True only when every candidate is confirmed and none has an issue. */
export function canFinish(rows: ReviewableRow[], states: ReviewStates): boolean {
  const issues = findIssues(rows, states);
  return rows.every((row) => {
    if (!isCandidate(row)) return true;
    const state = states[row.id];
    return (
      state !== undefined &&
      state.reviewed &&
      (issues[row.id]?.messages.length ?? 0) === 0
    );
  });
}

export type FinishDecision = {
  id: string;
  action: ReviewAction;
  counterpartyAccountId?: string;
  counterpartId?: string;
};

/** What `finishImportReview` receives: every internal decision carries both ids. */
export function toDecisions(
  rows: ReviewableRow[],
  states: ReviewStates,
): FinishDecision[] {
  return rows.filter(isCandidate).map((row) => {
    const state = states[row.id];
    return state.action === "internal"
      ? {
          id: row.id,
          action: "internal",
          counterpartyAccountId: state.counterpartyAccountId,
          counterpartId: state.counterpartId,
        }
      : { id: row.id, action: state.action };
  });
}

// ── Draft persistence ────────────────────────────────────────────────────────

const DRAFT_VERSION = 1;

export function draftKey(batchId: string): string {
  return `import-review-draft:v${DRAFT_VERSION}:${batchId}`;
}

export function serializeDraft(states: ReviewStates): string {
  return JSON.stringify({ version: DRAFT_VERSION, states });
}

const suggestionSchema = z.object({
  action: z.enum(["internal", "incoming", "outgoing"]),
  counterpartyAccountId: z.string().nullable(),
  counterpartId: z.string().nullable(),
  confidence: z.number().finite(),
  reason: z.string(),
});

const storedRowSchema = z.object({
  action: z.enum(["internal", "incoming", "outgoing"]),
  counterpartyAccountId: z.string().catch(""),
  counterpartId: z.string().catch(""),
  reviewed: z.boolean().catch(false),
  reviewedBy: z.enum(["ai", "human"]).nullable().catch(null),
  touched: z.boolean().catch(false),
  suggestion: suggestionSchema.nullable().catch(null),
});

const draftSchema = z.object({
  version: z.literal(DRAFT_VERSION),
  states: z.record(z.string(), z.unknown()),
});

/**
 * Rebuilds states from a stored draft, over fresh defaults for the current
 * rows. Anything unknown, stale or malformed is dropped: rows no longer in the
 * batch, accounts that no longer exist. Returns null when there is no usable
 * draft.
 */
export function restoreDraft(
  raw: string | null,
  rows: ReviewableRow[],
  accountIds: ReadonlySet<string>,
): ReviewStates | null {
  if (!raw) return null;
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return null;
  }
  const draft = draftSchema.safeParse(json);
  if (!draft.success) return null;

  const states = initialStates(rows);
  let restored = false;

  for (const row of rows) {
    if (!states[row.id]) continue;
    const entry = storedRowSchema.safeParse(draft.data.states[row.id]);
    if (!entry.success) continue;

    const internal = entry.data.action === "internal";
    states[row.id] = {
      ...entry.data,
      counterpartyAccountId:
        internal && accountIds.has(entry.data.counterpartyAccountId)
          ? entry.data.counterpartyAccountId
          : "",
      counterpartId: internal ? entry.data.counterpartId : "",
    };
    restored = true;
  }

  return restored ? normalize(rows, states) : null;
}
