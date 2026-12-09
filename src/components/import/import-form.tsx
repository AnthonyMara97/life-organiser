"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { importCsvRows } from "@/actions/import";

type Account = { id: string; name: string };

const selectClass =
  "mt-1 w-full rounded-md border border-line bg-canvas px-3 py-2 text-base text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

export function ImportForm({ accounts }: { accounts: Account[] }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [completedBatchId, setCompletedBatchId] = useState<string | null>(null);

  const handleFiles = (list: FileList | null) => {
    const next = Array.from(list ?? []);
    setFiles(next);
    setMapping({});
    setError(null);
    setWarnings([]);
    setCompletedBatchId(null);
  };

  const handleSubmit = () => {
    if (files.length === 0) {
      setError("Choose at least one CSV file.");
      return;
    }
    for (const file of files) {
      if (!mapping[file.name]) {
        setError("Choose an account for every file.");
        return;
      }
    }

    setError(null);
    startTransition(async () => {
      const entries = await Promise.all(
        files.map(async (file) => ({
          accountId: mapping[file.name],
          fileName: file.name,
          content: await file.text(),
        })),
      );

      const result = await importCsvRows(entries);

      if (result.ok && result.batchId) {
        if (result.warnings && result.warnings.length > 0) {
          setWarnings(result.warnings);
          setCompletedBatchId(result.batchId);
        } else {
          router.push(`/import/review?batch=${result.batchId}`);
        }
      } else {
        setError(result.message ?? "Import failed.");
      }
    });
  };

  return (
    <div className="space-y-4">
      <label className="block">
        <span className="text-sm font-medium text-ink">Bank CSV files</span>
        <input
          ref={inputRef}
          type="file"
          accept=".csv,text/csv"
          multiple
          onChange={(event) => handleFiles(event.target.files)}
          className="mt-1 block w-full text-sm text-ink-muted file:mr-3 file:rounded-md file:border file:border-line file:bg-surface file:px-3 file:py-2 file:text-sm file:font-medium file:text-ink hover:file:bg-accent-soft"
        />
      </label>

      {files.length > 0 ? (
        <section className="rounded-lg border border-line bg-surface p-4">
          <h2 className="text-sm font-medium text-ink">
            Which account is each file for?
          </h2>
          <ul className="mt-3 space-y-3">
            {files.map((file) => (
              <li key={file.name} className="grid gap-1">
                <span className="truncate text-xs text-ink-muted">
                  {file.name}
                </span>
                <select
                  value={mapping[file.name] ?? ""}
                  onChange={(event) =>
                    setMapping((prev) => ({
                      ...prev,
                      [file.name]: event.target.value,
                    }))
                  }
                  className={selectClass}
                >
                  <option value="" disabled>
                    Choose an account
                  </option>
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name}
                    </option>
                  ))}
                </select>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}

      {completedBatchId && warnings.length > 0 ? (
        <section
          aria-label="Import warnings"
          className="rounded-lg border border-line bg-surface p-4"
        >
          <h2 className="text-sm font-medium text-ink">
            Imported, with a warning
          </h2>
          <ul className="mt-2 space-y-1 text-sm text-ink-muted">
            {warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-ink-muted">
            The rows are imported as &ldquo;needs review&rdquo; — check them
            before confirming.
          </p>
          <Link
            href={`/import/review?batch=${completedBatchId}`}
            className="mt-3 inline-block rounded-md bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:opacity-90"
          >
            Review this import
          </Link>
        </section>
      ) : null}

      <button
        type="button"
        onClick={handleSubmit}
        disabled={isPending || files.length === 0}
        className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-60"
      >
        {isPending ? "Importing…" : "Import and review"}
      </button>
    </div>
  );
}
