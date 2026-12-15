/**
 * Merchant look-up — the external fact source between a rule miss and Jev
 * (D40/D42). It returns *facts* about the merchant, never a category: Jev is
 * the only thing that maps facts → category, and the look-up's findings are
 * only ever a seed, cached into a `MerchantRule` when a human confirms.
 *
 * v1 uses the Australian Business Register's ABN Lookup name search (free,
 * official). It needs a GUID — issued free after a short web-services
 * registration — in `ABR_GUID`. Without one the look-up is a graceful no-op and
 * the pipeline falls through to Jev alone.
 */

export type MerchantLookup = {
  source: "abn";
  abn: string;
  name: string;
  state: string | null;
  score: number;
} | null;

const ABN_NAME_SEARCH = "https://abr.business.gov.au/json/MatchingNames.aspx";

export async function lookupMerchant(merchant: string): Promise<MerchantLookup> {
  const guid = process.env.ABR_GUID;
  const name = merchant.trim();
  if (!guid || name === "") return null;

  const url = new URL(ABN_NAME_SEARCH);
  url.searchParams.set("name", name);
  url.searchParams.set("maxResults", "1");
  url.searchParams.set("guid", guid);

  let response: Response;
  try {
    response = await fetch(url.toString(), { cache: "no-store" });
  } catch {
    // A look-up is a best-effort hint; a network failure must never block an
    // import, so it degrades to "no facts" rather than throwing.
    return null;
  }
  if (!response.ok) return null;

  const json = parseJsonp(await response.text());
  const matches = readNames(json);
  const top = Array.isArray(matches) && matches.length > 0 ? matches[0] : null;
  if (!top || typeof top !== "object") return null;
  const record = top as Record<string, unknown>;

  const abn = readString(record, "Abn", "abn", "ABN");
  const matchName = readString(record, "Name", "name");
  if (!abn || !matchName) return null;

  return {
    source: "abn",
    abn,
    name: matchName,
    state: readString(record, "State", "state"),
    score: readNumber(record, "Score", "score"),
  };
}

/**
 * The ABN Lookup JSON endpoint is JSONP: it wraps the payload in a callback
 * when `callback` is supplied, and returns bare JSON otherwise. Tolerate both.
 */
function parseJsonp(text: string): unknown {
  const trimmed = text.trim();
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  const match = /^[^(]*\(([\s\S]*)\)\s*;?\s*$/.exec(trimmed);
  if (match) {
    try {
      return JSON.parse(match[1]);
    } catch {
      return null;
    }
  }
  return null;
}

function readNames(json: unknown): unknown[] | null {
  if (typeof json !== "object" || json === null) return null;
  const record = json as Record<string, unknown>;
  const names = record.Names ?? record.names ?? record.MatchingNames;
  return Array.isArray(names) ? names : null;
}

function readString(
  record: Record<string, unknown>,
  ...keys: string[]
): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim() !== "") {
      return value.trim();
    }
  }
  return null;
}

function readNumber(record: Record<string, unknown>, ...keys: string[]): number {
  for (const key of keys) {
    const value = record[key];
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}
