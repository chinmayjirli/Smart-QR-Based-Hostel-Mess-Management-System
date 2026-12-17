import {
  type AiMealRecommendationContext,
  type AiProvider,
  AiProviderError,
  type AiRecommendationProviderResult,
  buildRecommendationPrompt,
  isValidConfiguredSecret,
  parseAndValidateAiRecommendation,
} from "@/lib/ai/provider";

export const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash";
const SAFE_MODEL_NAME_REGEX = /^[a-zA-Z0-9._-]+$/;

export function getConfiguredGeminiModel(env: NodeJS.ProcessEnv = process.env): string {
  const raw = env.GEMINI_MODEL?.trim();
  if (raw && SAFE_MODEL_NAME_REGEX.test(raw)) {
    return raw;
  }
  return DEFAULT_GEMINI_MODEL;
}

export async function callGeminiJsonCompletion(
  prompt: string,
  options?: {
    timeoutMs?: number;
    maxTokens?: number;
    temperature?: number;
    signal?: AbortSignal;
    env?: NodeJS.ProcessEnv;
  }
): Promise<{ model: string; rawText: string }> {
  const env = options?.env ?? process.env;
  const apiKey = env.GEMINI_API_KEY;
  if (!isValidConfiguredSecret(apiKey)) {
    throw new AiProviderError(
      "GEMINI",
      "PROVIDER_NOT_CONFIGURED",
      "GEMINI_API_KEY is missing or still set to a placeholder.",
      503
    );
  }

  const model = getConfiguredGeminiModel(env);
  const timeoutMs = options?.timeoutMs ?? 12_000;
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const combinedSignal = options?.signal
    ? AbortSignal.any([options.signal, timeoutSignal])
    : timeoutSignal;

  let res: Response;
  try {
    res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey.trim(),
        },
        signal: combinedSignal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            responseMimeType: "application/json",
            temperature: options?.temperature ?? 0.25,
            maxOutputTokens: options?.maxTokens ?? 4096,
          },
        }),
      }
    );
  } catch (err) {
    const isTimeout =
      err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    if (isTimeout) {
      throw new AiProviderError(
        "GEMINI",
        "PROVIDER_TIMEOUT",
        `Gemini request timed out after ${timeoutMs}ms.`,
        504
      );
    }
    throw new AiProviderError(
      "GEMINI",
      "PROVIDER_UNAVAILABLE",
      "Failed to reach Gemini API.",
      503
    );
  }

  if (res.status === 401 || res.status === 403) {
    throw new AiProviderError(
      "GEMINI",
      "PROVIDER_AUTH_ERROR",
      "Gemini API rejected credentials.",
      502
    );
  }
  if (res.status === 429) {
    throw new AiProviderError(
      "GEMINI",
      "PROVIDER_RATE_LIMITED",
      "Gemini API rate limit or quota exceeded.",
      429
    );
  }
  if (!res.ok) {
    throw new AiProviderError(
      "GEMINI",
      "PROVIDER_UNAVAILABLE",
      `Gemini API returned HTTP ${res.status}.`,
      502
    );
  }

  let payload: {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  try {
    payload = (await res.json()) as typeof payload;
  } catch {
    throw new AiProviderError(
      "GEMINI",
      "PROVIDER_INVALID_RESPONSE",
      "Gemini returned non-JSON HTTP body.",
      502
    );
  }

  const rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText || !rawText.trim()) {
    throw new AiProviderError(
      "GEMINI",
      "PROVIDER_INVALID_RESPONSE",
      "Gemini returned empty candidate text.",
      502
    );
  }

  return { model, rawText };
}

export const geminiProvider: AiProvider = {
  name: "GEMINI",

  isEnabledAndConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
    return isValidConfiguredSecret(env.GEMINI_API_KEY);
  },

  getModelName(env: NodeJS.ProcessEnv = process.env): string {
    return getConfiguredGeminiModel(env);
  },

  async recommendMeal(
    context: AiMealRecommendationContext,
    options?: { timeoutMs?: number; signal?: AbortSignal; env?: NodeJS.ProcessEnv }
  ): Promise<AiRecommendationProviderResult> {
    const { model, rawText } = await callGeminiJsonCompletion(buildRecommendationPrompt(context), {
      timeoutMs: options?.timeoutMs,
      signal: options?.signal,
      env: options?.env,
      temperature: 0.25,
      maxTokens: 4096,
    });

    return {
      provider: "GEMINI",
      model,
      recommendation: parseAndValidateAiRecommendation(rawText, "GEMINI"),
    };
  },
};
