import { z } from "zod";

/**
 * The OpenCode Go decision-model catalogue, read live from the provider.
 *
 * Nothing here is a hardcoded list of model ids: the settings page offers, and
 * the save action accepts, exactly what the provider's catalogue says is a
 * decision model we can call right now. A model Go adds tomorrow shows up on
 * the next page load; one it retires stops being accepted.
 *
 * "Compatible" means what the import review can actually send: `type:
 * "decision"` served by the System One API at the base URL our request code
 * posts to. Chat and embedding models share the catalogue but speak other
 * protocols, so they are filtered out here rather than offered and failing at
 * review time.
 *
 * The catalogue URL is a constant, never user input. The optional subscription
 * key is read here, on the server, and goes only in the Authorization header
 * of that request; redirects are refused so it cannot be forwarded elsewhere.
 */

export const CATALOG_URL = "https://opencode.ai/inference/go/v1/models";
/** Where System One requests are posted; a model is only compatible if served here. */
export const SYSTEM_ONE_BASE_URL = "https://opencode.ai/inference/go/systemone/v1";

const TIMEOUT_MS = 8_000;
const MAX_RESPONSE_CHARS = 2_000_000;
const MAX_MODELS = 100;

/** The shape accepted for a model id, everywhere it crosses a boundary. */
export const modelIdPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export type DecisionModel = {
  id: string;
  name: string;
  description: string | null;
};

export type CatalogResult =
  | { ok: true; models: DecisionModel[] }
  | { ok: false; message: string };

const entrySchema = z.object({
  id: z.string().regex(modelIdPattern),
  name: z.string().optional(),
  type: z.literal("decision"),
  description: z.string().optional(),
  api: z.object({
    systemone: z.object({ base_url: z.string() }),
  }),
});

function sameBase(url: string): boolean {
  return url.replace(/\/+$/, "") === SYSTEM_ONE_BASE_URL;
}

/** Pure: picks the compatible decision models out of a parsed catalogue body. */
export function compatibleModels(payload: unknown): DecisionModel[] | null {
  if (typeof payload !== "object" || payload === null) return null;
  const data = (payload as { data?: unknown }).data;
  if (!Array.isArray(data)) return null;

  const seen = new Set<string>();
  const models: DecisionModel[] = [];
  for (const raw of data.slice(0, 1_000)) {
    const parsed = entrySchema.safeParse(raw);
    if (!parsed.success) continue;
    const entry = parsed.data;
    if (!sameBase(entry.api.systemone.base_url) || seen.has(entry.id)) continue;
    seen.add(entry.id);
    models.push({
      id: entry.id,
      name: entry.name?.trim() || entry.id,
      description: entry.description?.trim() || null,
    });
    if (models.length >= MAX_MODELS) break;
  }
  return models;
}

const unavailable: CatalogResult = {
  ok: false,
  message: "The OpenCode Go model catalogue could not be reached.",
};

export async function listDecisionModels(
  options: { fetchImpl?: typeof fetch; apiKey?: string | null } = {},
): Promise<CatalogResult> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const key = (options.apiKey === undefined
    ? process.env.OPENCODE_GO_API_KEY
    : options.apiKey
  )?.trim();

  let response: Response;
  try {
    response = await fetchImpl(CATALOG_URL, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": "life-organiser-settings/1.0",
        ...(key ? { Authorization: `Bearer ${key}` } : {}),
      },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return unavailable;
  }

  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    return unavailable;
  }

  let payload: unknown;
  try {
    const text = await response.text();
    if (text.length > MAX_RESPONSE_CHARS) return unavailable;
    payload = JSON.parse(text);
  } catch {
    return unavailable;
  }

  const models = compatibleModels(payload);
  return models ? { ok: true, models } : unavailable;
}
