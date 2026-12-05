import { describe, expect, it, vi } from "vitest";

import {
  CATALOG_URL,
  SYSTEM_ONE_BASE_URL,
  compatibleModels,
  listDecisionModels,
} from "@/server/decision-models";

const systemOne = { systemone: { base_url: SYSTEM_ONE_BASE_URL } };
const catalog = {
  object: "list",
  data: [
    { id: "jev-1.14", name: "Jev 1.14", type: "decision", api: systemOne },
    { id: "brand-new-decision-9", type: "decision", description: "Just released", api: systemOne },
    { id: "deepseek-v4-pro", type: "chat", api: { "chat-completions": { base_url: "https://opencode.ai/inference/go/openai/v1" } } },
    { id: "qwen3-embedding-8b", type: "embedding", api: { embeddings: { base_url: "https://opencode.ai/inference/go/openai/v1" } } },
    { id: "elsewhere-1", type: "decision", api: { systemone: { base_url: "https://evil.example/systemone/v1" } } },
    { id: "bad id/../", type: "decision", api: systemOne },
    { id: "jev-1.14", name: "Duplicate", type: "decision", api: systemOne },
    "garbage",
  ],
};

const json = (body: unknown, init?: ResponseInit) => new Response(JSON.stringify(body), init);

describe("decision model catalogue", () => {
  it("offers a newly listed compatible model and nothing incompatible", () => {
    expect(compatibleModels(catalog)).toEqual([
      { id: "jev-1.14", name: "Jev 1.14", description: null },
      { id: "brand-new-decision-9", name: "brand-new-decision-9", description: "Just released" },
    ]);
  });

  it("treats a body without a data list as unavailable", () => {
    expect(compatibleModels({ models: [] })).toBeNull();
    expect(compatibleModels(null)).toBeNull();
  });

  it("fetches the fixed catalogue URL with the key server-side, never following redirects", async () => {
    const fetchImpl = vi.fn(async () => json(catalog));
    const result = await listDecisionModels({ fetchImpl, apiKey: " secret " });
    expect(result.ok && result.models.map((model) => model.id)).toEqual(["jev-1.14", "brand-new-decision-9"]);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(CATALOG_URL);
    expect(init.redirect).toBe("error");
    expect(init.cache).toBe("no-store");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer secret");
  });

  it("works without a key and sends no Authorization header", async () => {
    const fetchImpl = vi.fn(async () => json(catalog));
    await listDecisionModels({ fetchImpl, apiKey: null });
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.headers).not.toHaveProperty("Authorization");
  });

  it("reports unavailable for network errors, redirects, HTTP errors and bad bodies", async () => {
    const failing: (() => Promise<Response>)[] = [
      async () => { throw new TypeError("redirect mode is set to error"); },
      async () => json({}, { status: 503 }),
      async () => new Response("not json"),
      async () => json({ data: "nope" }),
    ];
    for (const fetchImpl of failing) {
      const result = await listDecisionModels({ fetchImpl: fetchImpl as typeof fetch, apiKey: null });
      expect(result).toMatchObject({ ok: false });
      expect(JSON.stringify(result)).not.toContain("redirect mode");
    }
  });
});
