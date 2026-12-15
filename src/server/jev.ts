/**
 * Jev (TypeSafe System One) decision client, reached through the OpenCode Go
 * inference gateway (D41; transport refined to Go in D43). Jev does not
 * generate text — it answers typed questions about a `state` with *calibrated*
 * probabilities, which is exactly what the ≥80% gate needs.
 *
 * Endpoint: https://opencode.ai/inference/go/systemone/v1/systemone
 * Auth:     Bearer OPENCODE_API_KEY (billed against the Go allowance, $0.042/M
 *           input tokens, output free — zero retention, no training).
 */

const JEV_ENDPOINT = "https://opencode.ai/inference/go/systemone/v1/systemone";
const JEV_MODEL = "jev-1.14";

export type JevChoiceQuestion = {
  type: "choice";
  instructions: string;
  /** value → description the model chooses between. */
  criteria: Record<string, string>;
};

export type JevNoulQuestion = {
  type: "noul";
  instructions: string;
};

export type JevQuestion = JevChoiceQuestion | JevNoulQuestion;

export type JevChoiceAnswer = {
  type: "choice";
  choice: string;
  confidence: number;
  /** value → probability map (the API returns an object, not an array). */
  probabilities: Record<string, number>;
};

export type JevNoulAnswer = {
  type: "noul";
  /** Calibrated probability that the answer is "yes". */
  noul: number;
};

export type JevAnswer = JevChoiceAnswer | JevNoulAnswer;

export type JevDecision = {
  model: string;
  answers: Record<string, JevAnswer>;
  inputTokens: number;
  outputTokens: number;
};

/**
 * Raised when Jev cannot be reached or the key is missing. Deliberately carries
 * no description text — callers log the threshold and request id, never the raw
 * narrative.
 */
export class JevError extends Error {}

export async function jevDecide(input: {
  state: unknown;
  questions: Record<string, JevQuestion>;
}): Promise<JevDecision> {
  const apiKey = process.env.OPENCODE_API_KEY;
  if (!apiKey) {
    throw new JevError("OPENCODE_API_KEY is not set.");
  }

  let response: Response;
  try {
    response = await fetch(JEV_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: JEV_MODEL,
        state: input.state,
        questions: input.questions,
      }),
    });
  } catch {
    throw new JevError("Jev could not be reached.");
  }

  if (!response.ok) {
    throw new JevError(`Jev request failed (HTTP ${response.status}).`);
  }

  const body = (await response.json()) as {
    model?: string;
    answers?: Record<string, JevAnswer>;
    usage?: Record<string, unknown>;
  };

  const usage = body.usage ?? {};
  const inputTokens =
    numberFrom(usage.input_tokens) ?? numberFrom(usage.prompt_tokens) ?? 0;
  const outputTokens =
    numberFrom(usage.output_tokens) ??
    numberFrom(usage.completion_tokens) ??
    0;

  return {
    model: body.model ?? JEV_MODEL,
    answers: body.answers ?? {},
    inputTokens,
    outputTokens,
  };
}

function numberFrom(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function isChoiceAnswer(
  answer: JevAnswer | undefined,
): answer is JevChoiceAnswer {
  return answer?.type === "choice";
}

export function isNoulAnswer(
  answer: JevAnswer | undefined,
): answer is JevNoulAnswer {
  return answer?.type === "noul";
}
