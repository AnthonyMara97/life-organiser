"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { suggestImportRow } from "@/actions/ai-review";
import { finishImportReview } from "@/actions/import";
import { AI_THRESHOLD } from "@/lib/ai-review-types";
import { formatDayLabel } from "@/lib/dates";
import {
  actionLabel,
  applySuggestion,
  canFinish,
  counterpartOptions,
  daysApart,
  draftKey,
  editRow,
  findIssues,
  initialStates,
  isCandidate,
  pairCounterpart,
  pendingForAi,
  reassessableForAi,
  replaceSuggestion,
  restoreDraft,
  serializeDraft,
  setReviewed,
  summarize,
  toDecisions,
  type ReviewAction,
  type ReviewStates,
  type RowEdit,
} from "@/lib/import-review-state";
import { formatCents } from "@/lib/money";
import type { ReviewRow } from "@/server/import";

type Account = { id: string; name: string };
type Filter = "all" | "needs" | "confirmed";
type RunState =
  | { status: "idle" }
  | { status: "confirming" }
  | { status: "running" | "stopping"; total: number; done: number; currentId: string | null }
  | { status: "stopped" | "done"; total: number; done: number }
  | { status: "error"; total: number; done: number; rowId: string; message: string };

const selectClass =
  "mt-1 w-full rounded-md border border-line bg-canvas px-3 py-2 text-sm text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60";
const buttonClass =
  "rounded-md border border-line bg-canvas px-3 py-1.5 text-sm text-ink hover:bg-accent-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60";
const primaryClass =
  "rounded-md bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60";

/**
 * What OpenCode Go receives for one row. Mirrors `buildRequest` in
 * src/server/ai-reconcile.ts: keep the two in step.
 */
const AI_EVIDENCE_SENT = [
  "Whether the money went in or out, and whether the description names another of your accounts.",
  "The bank description, with numbers of five or more digits, e-mail addresses and long reference codes masked, cut to 80 characters.",
  "For a possible transfer: up to four candidate other legs from this import (equal and opposite amount, different account, up to a week apart). For each one: its direction, its masked description, how many days apart the two are, and that the amounts were verified equal and opposite. If the row has several candidates the AI rates each one separately, in the same request.",
  "If no candidate matches exactly but one row has a slightly different amount, that row’s direction, masked description and days apart are sent, with a note that the amount differs slightly.",
];
const AI_EVIDENCE_WITHHELD =
  "We do not send balance, amount, date, account or profile fields, or database IDs. Descriptions can still contain personal names and other identifying text.";

function RunPanel({
  run,
  pendingCount,
  pendingRows,
  rows,
  mode,
  suggestCount,
  reassessCount,
  onRequestReassess,
  onRequest,
  onCancel,
  onStart,
  onStop,
}: {
  run: RunState;
  pendingCount: number;
  pendingRows: ReviewRow[];
  rows: ReviewRow[];
  mode: "suggest" | "reassess";
  suggestCount: number;
  reassessCount: number;
  onRequestReassess: () => void;
  onRequest: () => void;
  onCancel: () => void;
  onStart: () => void;
  onStop: () => void;
}) {
  const active = run.status === "running" || run.status === "stopping";
  const progress =
    run.status === "running" ||
    run.status === "stopping" ||
    run.status === "stopped" ||
    run.status === "done" ||
    run.status === "error"
      ? run
      : null;
  const current =
    run.status === "running" || run.status === "stopping"
      ? rows.find((row) => row.id === run.currentId)
      : undefined;

  return (
    <section
      aria-label="AI-assisted review"
      className="space-y-3 rounded-lg border border-line bg-surface p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-medium text-ink">AI-assisted review</h2>
          <p className="text-xs text-ink-muted">
            Optional. The AI only drafts: it never posts anything. Rows it scores{" "}
            {AI_THRESHOLD} or higher are ticked for you only when both legs of a
            transfer agree; you can change or untick anything, and nothing is
            saved to your ledger until you press Finish.
          </p>
        </div>
        {run.status === "idle" || run.status === "done" ? (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={buttonClass}
              onClick={onRequest}
              disabled={suggestCount === 0}
            >
              Suggest with AI…
            </button>
            <button
              type="button"
              className={buttonClass}
              onClick={onRequestReassess}
              disabled={reassessCount === 0}
            >
              Reassess pending AI suggestions…
            </button>
          </div>
        ) : null}
        {run.status === "stopped" || run.status === "error" ? (
          <button
            type="button"
            className={buttonClass}
            onClick={onStart}
            disabled={pendingCount === 0}
          >
            {run.status === "error" ? "Retry and continue" : "Resume"}
          </button>
        ) : null}
        {active ? (
          <button
            type="button"
            className={buttonClass}
            onClick={onStop}
            disabled={run.status === "stopping"}
          >
            {run.status === "stopping" ? "Stopping after this row…" : "Stop"}
          </button>
        ) : null}
      </div>

      {run.status === "confirming" ? (
        <div className="space-y-3 rounded-md border border-line bg-canvas p-3 text-sm">
          <p className="text-ink">
            {mode === "reassess" ? (
              <>
                This re-sends {pendingCount} unresolved AI-suggested transaction
                {pendingCount === 1 ? "" : "s"} to <strong>OpenCode Go</strong>,
                an outside AI service, one request per row, using your OpenCode
                Go allowance again. Each current suggestion stays until its
                replacement arrives; if a request fails or you stop, the rest keep
                theirs. Nothing is retried automatically. Rows you have confirmed
                or changed are skipped.
              </>
            ) : (
              <>
                This sends {pendingCount} transaction{pendingCount === 1 ? "" : "s"}{" "}
                to <strong>OpenCode Go</strong>, an outside AI service, one request
                per row (a row with several possible matches still counts as one request), using your OpenCode Go allowance. Rows you have already
                confirmed or changed, and rows that already have a suggestion, are
                skipped.
              </>
            )}
          </p>
          <div>
            <p className="text-xs font-medium text-ink-muted">
              What each request contains
            </p>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-xs text-ink-muted">
              {AI_EVIDENCE_SENT.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-ink-muted">{AI_EVIDENCE_WITHHELD}</p>
          </div>
          <details className="text-xs text-ink-muted">
            <summary className="cursor-pointer">
              Rows that will be sent ({pendingCount})
            </summary>
            <ul className="mt-2 space-y-1">
              {pendingRows.map((row) => (
                <li key={row.id}>
                  {row.amountCents < 0 ? "Money out" : "Money in"} · {row.description}
                </li>
              ))}
            </ul>
          </details>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={primaryClass} onClick={onStart}>
              {mode === "reassess" ? "Reassess" : "Send"} {pendingCount} row{pendingCount === 1 ? "" : "s"} {mode === "reassess" ? "with" : "to"} OpenCode Go
            </button>
            <button type="button" className={buttonClass} onClick={onCancel}>
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {progress ? (
        <div className="space-y-1" aria-live="polite">
          <div
            role="progressbar"
            aria-label="AI suggestions"
            aria-valuemin={0}
            aria-valuemax={progress.total}
            aria-valuenow={progress.done}
            className="h-2 overflow-hidden rounded-full bg-accent-soft"
          >
            <div
              className="h-full bg-accent"
              style={{
                width: `${progress.total ? (progress.done / progress.total) * 100 : 0}%`,
              }}
            />
          </div>
          <p className="text-xs text-ink-muted">
            {run.status === "done"
              ? mode === "reassess"
                ? `Finished: ${progress.done} of ${progress.total} reassessed.`
                : `Finished: ${progress.done} of ${progress.total} suggested.`
              : run.status === "stopped"
                ? `Stopped after ${progress.done} of ${progress.total}. ${pendingCount} left; Resume continues from there.`
                : run.status === "error"
                  ? `Paused after ${progress.done} of ${progress.total}.${
                      mode === "reassess" ? ` ${pendingCount} still to reassess; current suggestions are kept.` : ""
                    }`
                  : `Row ${Math.min(progress.done + 1, progress.total)} of ${progress.total}${
                      current ? ` · ${current.description}` : ""
                    }`}
          </p>
        </div>
      ) : null}

      {run.status === "error" ? (
        <p role="alert" className="text-sm text-danger">
          {run.message} Nothing was changed on the failed row. You can retry,
          or keep reviewing by hand.
        </p>
      ) : null}
    </section>
  );
}

export function ReviewScreen({
  batchId,
  rows,
  accounts,
}: {
  batchId: string;
  rows: ReviewRow[];
  accounts: Account[];
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [states, setStates] = useState<ReviewStates>(() => initialStates(rows));
  const statesRef = useRef(states);
  const [filter, setFilter] = useState<Filter>("all");
  const [run, setRun] = useState<RunState>({ status: "idle" });
  const [mode, setMode] = useState<"suggest" | "reassess">("suggest");
  const [reassessed, setReassessed] = useState<ReadonlySet<string>>(new Set());
  const reassessedRef = useRef<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState<string | null>(null);
  const stopRef = useRef(false);
  const runningRef = useRef(false);

  const candidates = useMemo(() => rows.filter(isCandidate), [rows]);
  const ordinary = useMemo(() => rows.filter((row) => !isCandidate(row)), [rows]);
  const accountName = useMemo(
    () => new Map(accounts.map((account) => [account.id, account.name])),
    [accounts],
  );
  const issues = useMemo(() => findIssues(rows, states), [rows, states]);
  const counts = useMemo(() => summarize(rows, states), [rows, states]);
  const pending = useMemo(() => pendingForAi(candidates, states), [candidates, states]);
  const reassessRemaining = useMemo(
    () => reassessableForAi(candidates, states).filter((row) => !reassessed.has(row.id)),
    [candidates, states, reassessed],
  );
  const finishable = canFinish(rows, states);
  const aiBusy = run.status === "running" || run.status === "stopping";

  const commit = (change: (previous: ReviewStates) => ReviewStates) => {
    const next = change(statesRef.current);
    if (next === statesRef.current) return;
    statesRef.current = next;
    setStates(next);
    try {
      window.sessionStorage.setItem(draftKey(batchId), serializeDraft(next));
      setDraftNote(null);
    } catch {
      setDraftNote("This browser would not save your draft. Finish before closing the tab.");
    }
  };

  // Restore the tab's draft after hydration: sessionStorage does not exist on
  // the server, so reading it during render would not match the server HTML.
  useEffect(() => {
    let raw: string | null = null;
    try {
      raw = window.sessionStorage.getItem(draftKey(batchId));
    } catch {
      return;
    }
    const restored = restoreDraft(raw, rows, new Set(accounts.map((account) => account.id)));
    if (restored) {
      statesRef.current = restored;
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStates(restored);
    }
  }, [batchId, rows, accounts]);

  useEffect(
    () => () => {
      stopRef.current = true;
    },
    [],
  );

  const startRun = async (runMode: "suggest" | "reassess" = mode) => {
    if (runningRef.current) return;
    runningRef.current = true;
    stopRef.current = false;
    const reassess = runMode === "reassess";

    const queue = (
      reassess
        ? reassessableForAi(candidates, statesRef.current).filter(
            (row) => !reassessedRef.current.has(row.id),
          )
        : pendingForAi(candidates, statesRef.current)
    ).map((row) => row.id);
    const stillOpen = (before: ReviewStates[string] | undefined) =>
      reassess
        ? !!before && !!before.suggestion && !before.reviewed && !before.touched
        : !!before && !before.reviewed && !before.suggestion && !before.touched;
    let done = 0;
    setError(null);
    setRun({ status: "running", total: queue.length, done, currentId: queue[0] ?? null });

    const markDone = (id: string) => {
      if (!reassess) return;
      reassessedRef.current.add(id);
      setReassessed(new Set(reassessedRef.current));
    };

    try {
      for (const id of queue) {
        if (stopRef.current) break;

        // The human got there first: leave the row alone and do not spend a request.
        if (!stillOpen(statesRef.current[id])) {
          markDone(id);
          done += 1;
          continue;
        }

        setRun({ status: "running", total: queue.length, done, currentId: id });

        let message: string | null = null;
        try {
          const result = await suggestImportRow(batchId, id);
          if (result.ok) {
            commit((previous) =>
              reassess
                ? replaceSuggestion(rows, previous, id, result.suggestion)
                : applySuggestion(rows, previous, id, result.suggestion),
            );
          } else {
            message = result.message;
          }
        } catch {
          message = "Could not reach the server. Check your connection, then retry.";
        }

        if (message !== null) {
          setRun({ status: "error", total: queue.length, done, rowId: id, message });
          return;
        }
        markDone(id);
        done += 1;
        if (stopRef.current) break;
      }

      setRun(
        stopRef.current && done < queue.length
          ? { status: "stopped", total: queue.length, done }
          : { status: "done", total: queue.length, done },
      );
    } finally {
      runningRef.current = false;
    }
  };

  const requestRun = (next: "suggest" | "reassess") => {
    if (next === "reassess") {
      reassessedRef.current = new Set();
      setReassessed(new Set());
    }
    setMode(next);
    setRun({ status: "confirming" });
  };

  const stopRun = () => {
    stopRef.current = true;
    setRun((previous) =>
      previous.status === "running" ? { ...previous, status: "stopping" } : previous,
    );
  };

  const edit = (id: string, change: RowEdit) =>
    commit((previous) => editRow(rows, previous, id, change));

  const handleFinish = () => {
    // The button is disabled unless these hold; this guards a stale click.
    if (!canFinish(rows, statesRef.current)) {
      setError("Some transactions still need your attention before this can finish.");
      return;
    }
    const decisions = toDecisions(rows, statesRef.current);

    startTransition(async () => {
      const result = await finishImportReview(batchId, decisions);
      if (result.ok) {
        try {
          window.sessionStorage.removeItem(draftKey(batchId));
        } catch {
          // Nothing to clean up if storage is unavailable.
        }
        if (result.oneSidedCount) {
          toast.success("Import confirmed", {
            description: `${result.linkedCount ?? 0} transfer${
              result.linkedCount === 1 ? "" : "s"
            } linked · ${result.oneSidedCount} marked as incoming or outgoing`,
          });
        } else {
          toast.success("Import confirmed");
        }
        router.push("/transactions");
      } else {
        setError(result.message ?? "Could not finish the review.");
      }
    });
  };

  const visible = candidates.filter((row) => {
    const reviewed = states[row.id]?.reviewed;
    return filter === "all" || (filter === "confirmed" ? reviewed : !reviewed);
  });

  const filterOptions: { value: Filter; label: string; count: number }[] = [
    { value: "all", label: "All", count: counts.total },
    { value: "needs", label: "Needs you", count: counts.needsYou },
    { value: "confirmed", label: "Confirmed", count: counts.confirmed },
  ];

  return (
    <div className="space-y-4">
      <p className="text-xs text-ink-muted">
        {candidates.length} transaction{candidates.length === 1 ? "" : "s"} need
        your confirmation · {ordinary.length} auto-confirmed as ordinary.{" "}
        <span aria-live="polite">
          {counts.needsYou} still need you · {counts.confirmed} confirmed
          {counts.aiConfirmed > 0
            ? ` (${counts.aiConfirmed} ticked by AI agreement)`
            : ""}
          .
        </span>{" "}
        Your choices are kept in this browser tab as a draft until you finish.
      </p>
      {draftNote ? (
        <p role="alert" className="text-xs text-danger">
          {draftNote}
        </p>
      ) : null}

      <RunPanel
        run={run}
        pendingCount={mode === "reassess" ? reassessRemaining.length : pending.length}
        pendingRows={mode === "reassess" ? reassessRemaining : pending}
        rows={rows}
        mode={mode}
        suggestCount={pending.length}
        reassessCount={reassessableForAi(candidates, states).length}
        onRequest={() => requestRun("suggest")}
        onRequestReassess={() => requestRun("reassess")}
        onCancel={() => setRun({ status: "idle" })}
        onStart={() => void startRun(mode)}
        onStop={stopRun}
      />

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter transactions">
        {filterOptions.map((option) => (
          <button
            key={option.value}
            type="button"
            aria-pressed={filter === option.value}
            onClick={() => setFilter(option.value)}
            className={`rounded-full border px-3 py-1 text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
              filter === option.value
                ? "border-accent bg-accent text-on-accent"
                : "border-line bg-canvas text-ink hover:bg-accent-soft"
            }`}
          >
            {option.label} ({option.count})
          </button>
        ))}
        {filter !== "all" ? (
          <span className="text-xs text-ink-muted">
            Showing {visible.length} of {candidates.length}
          </span>
        ) : null}
      </div>

      {visible.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line px-4 py-3 text-sm text-ink-muted">
          {filter === "needs"
            ? "Nothing needs you right now. Check the Confirmed list, then finish."
            : "Nothing is confirmed yet."}
        </p>
      ) : null}

      <ul className="space-y-3">
        {visible.map((row) => {
          const current = states[row.id];
          const rowIssues = issues[row.id] ?? { messages: [], canPair: false };
          const classification = row.classification;
          const suggestion = current.suggestion;
          const isGuessed =
            classification.kind === "internal" && classification.confidence !== "high";
          const options = counterpartOptions(rows, row, current.counterpartyAccountId);
          const other = rows.find((candidate) => candidate.id === current.counterpartId);
          const otherAccountName = accountName.get(current.counterpartyAccountId);
          const strong = suggestion !== null && suggestion.confidence >= AI_THRESHOLD;
          const failed = run.status === "error" && run.rowId === row.id ? run.message : null;
          const differs =
            suggestion !== null &&
            current.touched &&
            (suggestion.action !== current.action ||
              (suggestion.action === "internal" &&
                (suggestion.counterpartId ?? "") !== current.counterpartId));

          const source = current.touched
            ? "your choice"
            : suggestion
              ? "AI suggestion"
              : "detected from the description";

          let flow: string | null = null;
          if (current.action === "internal" && otherAccountName) {
            flow =
              row.amountCents < 0
                ? `${row.accountName} → ${otherAccountName}`
                : `${otherAccountName} → ${row.accountName}`;
          }

          return (
            <li
              key={row.id}
              className="rounded-lg border border-line bg-surface p-4"
              data-confirmed={current.reviewed}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm text-ink">{row.description}</p>
                  <p className="mt-0.5 text-xs text-ink-muted">
                    {formatDayLabel(row.occurredOn)} · {row.accountName} ·{" "}
                    {row.amountCents < 0 ? "money out" : "money in"}
                  </p>
                </div>
                <span
                  className={`whitespace-nowrap text-sm tabular-nums ${
                    row.amountCents < 0 ? "text-danger" : "text-ink"
                  }`}
                >
                  {formatCents(row.amountCents)}
                </span>
              </div>

              <div className="mt-2 space-y-1 text-xs text-ink-muted">
                <p>
                  Current: <span className="text-ink">{actionLabel(current.action)}</span>
                  {flow ? <span className="text-ink"> · {flow}</span> : null}
                  {" · "}source: {source}
                </p>
                {suggestion ? (
                  <p>
                    <span
                      className={`mr-1 rounded border px-1.5 py-0.5 font-medium tabular-nums ${
                        strong ? "border-accent text-ink" : "border-line text-ink-muted"
                      }`}
                    >
                      AI {Math.round(suggestion.confidence)}
                    </span>
                    suggests {actionLabel(suggestion.action)}
                    {suggestion.action === "internal" && suggestion.counterpartyAccountId
                      ? ` with ${accountName.get(suggestion.counterpartyAccountId) ?? "another account"}`
                      : ""}
                    . {suggestion.reason}
                  </p>
                ) : null}
                {differs ? (
                  <p>Your choice differs from the AI suggestion; yours is kept.</p>
                ) : null}
                {suggestion && !strong ? (
                  <p>
                    Below {AI_THRESHOLD}: tick it yourself if it is right.
                  </p>
                ) : null}
                {suggestion &&
                strong &&
                !current.reviewed &&
                !current.touched &&
                rowIssues.messages.length === 0 ? (
                  <p>
                    Not ticked by default: {current.action === "internal"
                      ? `the other leg has no matching AI score of ${AI_THRESHOLD} or more yet.`
                      : "the suggestion does not agree with the row."}
                  </p>
                ) : null}
                {current.reviewed && current.reviewedBy === "ai" ? (
                  <p>
                    Ticked by default: AI score {AI_THRESHOLD}+
                    {current.action === "internal" ? " and both legs agree" : ""}.
                  </p>
                ) : null}
                {!suggestion && isGuessed ? (
                  <p>Guessed from a matching amount and date — check the account.</p>
                ) : null}
              </div>

              <div className="mt-3 grid gap-3 border-t border-line pt-3 sm:grid-cols-2">
                <label className="block text-xs font-medium text-ink-muted">
                  This transaction is
                  <select
                    value={current.action}
                    onChange={(event) =>
                      edit(row.id, { action: event.target.value as ReviewAction })
                    }
                    className={selectClass}
                  >
                    <option value="internal">An internal transfer</option>
                    <option value="incoming">An incoming payment</option>
                    <option value="outgoing">An external transfer</option>
                  </select>
                </label>

                {current.action === "internal" ? (
                  <label className="block text-xs font-medium text-ink-muted">
                    To or from account
                    <select
                      value={current.counterpartyAccountId}
                      onChange={(event) =>
                        edit(row.id, { counterpartyAccountId: event.target.value })
                      }
                      className={selectClass}
                    >
                      <option value="" disabled>
                        Choose the other account
                      </option>
                      {accounts
                        .filter((account) => account.id !== row.accountId)
                        .map((account) => (
                          <option key={account.id} value={account.id}>
                            {account.name}
                          </option>
                        ))}
                    </select>
                  </label>
                ) : null}

                {current.action === "internal" && current.counterpartyAccountId ? (
                  <label className="block text-xs font-medium text-ink-muted sm:col-span-2">
                    Matching transaction in {otherAccountName ?? "that account"}
                    <select
                      value={current.counterpartId}
                      onChange={(event) =>
                        edit(row.id, { counterpartId: event.target.value })
                      }
                      className={selectClass}
                      disabled={options.length === 0}
                    >
                      <option value="" disabled>
                        {options.length === 0
                          ? "No matching transaction in this import"
                          : "Choose the other leg"}
                      </option>
                      {options.map((option) => (
                        <option key={option.id} value={option.id}>
                          {formatDayLabel(option.occurredOn)} ({daysApart(row, option)}{" "}
                          {daysApart(row, option) === 1 ? "day" : "days"} apart) ·{" "}
                          {option.description} · {formatCents(option.amountCents)}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}

                {rowIssues.messages.length > 0 || failed ? (
                  <div role="alert" className="space-y-1 text-xs text-danger sm:col-span-2">
                    {failed ? <p>AI request failed: {failed}</p> : null}
                    {rowIssues.messages.map((message) => (
                      <p key={message}>{message}</p>
                    ))}
                    {rowIssues.canPair && other ? (
                      <button
                        type="button"
                        className={buttonClass}
                        onClick={() => commit((previous) => pairCounterpart(rows, previous, row.id))}
                      >
                        Mark that transaction as this transfer’s other leg
                      </button>
                    ) : null}
                  </div>
                ) : null}

                <label className="flex items-center gap-2 text-sm text-ink sm:col-span-2">
                  <input
                    type="checkbox"
                    checked={current.reviewed}
                    disabled={rowIssues.messages.length > 0}
                    onChange={(event) =>
                      commit((previous) =>
                        setReviewed(rows, previous, row.id, event.target.checked),
                      )
                    }
                    className="h-4 w-4 accent-[var(--accent)]"
                  />
                  Confirmed
                </label>
              </div>
            </li>
          );
        })}
      </ul>

      {ordinary.length > 0 ? (
        <details className="rounded-lg border border-dashed border-line bg-surface px-4 py-3">
          <summary className="cursor-pointer text-sm text-ink-muted">
            {ordinary.length} auto-confirmed transaction
            {ordinary.length === 1 ? "" : "s"} — not transfers
          </summary>
          <ul className="mt-3 space-y-2">
            {ordinary.map((row) => (
              <li
                key={row.id}
                className="flex items-start justify-between gap-2 text-sm"
              >
                <span className="min-w-0">
                  <span className="text-ink">{row.description}</span>
                  <span className="ml-2 text-xs text-ink-muted">
                    {formatDayLabel(row.occurredOn)} · {row.accountName}
                  </span>
                </span>
                <span
                  className={`whitespace-nowrap tabular-nums ${
                    row.amountCents < 0 ? "text-danger" : "text-ink"
                  }`}
                >
                  {formatCents(row.amountCents)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}

      <button
        type="button"
        onClick={handleFinish}
        disabled={isPending || aiBusy || !finishable}
        className={primaryClass}
      >
        {isPending ? "Saving…" : "Finish and confirm"}
      </button>
      {aiBusy ? (
        <p className="text-xs text-ink-muted">Stop the AI review to finish.</p>
      ) : null}
    </div>
  );
}
