import {
  type AiMealRecommendationContext,
  type AiProvider,
  AiProviderError,
  type AiRecommendationProviderResult,
  buildRecommendationPrompt,
  isValidConfiguredSecret,
  parseAndValidateAiRecommendation,
} from "@/lib/ai/provider";

const SAFE_MODEL_NAME_REGEX = /^[a-zA-Z0-9._:/-]+$/;

/**
 * NVIDIA NIM provider stays strictly DISABLED unless:
 *   NVIDIA_ENABLED === "true" AND NVIDIA_API_KEY is valid AND NVIDIA_MODEL is non-empty.
 */
export function isNvidiaProviderConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.NVIDIA_ENABLED?.trim().toLowerCase() !== "true") return false;
  if (!isValidConfiguredSecret(env.NVIDIA_API_KEY)) return false;
  const model = env.NVIDIA_MODEL?.trim();
  return Boolean(model && SAFE_MODEL_NAME_REGEX.test(model));
}

export async function callNvidiaJsonCompletion(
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
  if (env.NVIDIA_ENABLED?.trim().toLowerCase() !== "true") {
    throw new AiProviderError(
      "NVIDIA",
      "PROVIDER_DISABLED",
      "NVIDIA NIM provider is disabled (set NVIDIA_ENABLED=true to enable).",
      503
    );
  }

  const apiKey = env.NVIDIA_API_KEY;
  const model = env.NVIDIA_MODEL?.trim();
  if (!isValidConfiguredSecret(apiKey) || !model || !SAFE_MODEL_NAME_REGEX.test(model)) {
    throw new AiProviderError(
      "NVIDIA",
      "PROVIDER_NOT_CONFIGURED",
      "NVIDIA_API_KEY or NVIDIA_MODEL is missing or invalid.",
      503
    );
  }

  const timeoutMs = options?.timeoutMs ?? 12_000;
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const combinedSignal = options?.signal
    ? AbortSignal.any([options.signal, timeoutSignal])
    : timeoutSignal;

  let res: Response;
  try {
    res = await fetch("https://integrate.api.nvidia.com/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey.trim()}`,
      },
      signal: combinedSignal,
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: prompt }],
        temperature: options?.temperature ?? 0.25,
        max_tokens: options?.maxTokens ?? 1024,
        response_format: { type: "json_object" },
        chat_template_kwargs: { enable_thinking: false },
      }),
    });
  } catch (err) {
    const isTimeout =
      err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    if (isTimeout) {
      throw new AiProviderError(
        "NVIDIA",
        "PROVIDER_TIMEOUT",
        `NVIDIA NIM request timed out after ${timeoutMs}ms.`,
        504
      );
    }
    throw new AiProviderError(
      "NVIDIA",
      "PROVIDER_UNAVAILABLE",
      "Failed to reach NVIDIA NIM API.",
      503
    );
  }

  if (res.status === 401 || res.status === 403) {
    throw new AiProviderError(
      "NVIDIA",
      "PROVIDER_AUTH_ERROR",
      "NVIDIA NIM API rejected credentials.",
      502
    );
  }
  if (res.status === 429) {
    throw new AiProviderError(
      "NVIDIA",
      "PROVIDER_RATE_LIMITED",
      "NVIDIA NIM rate limit exceeded.",
      429
    );
  }
  if (!res.ok) {
    throw new AiProviderError(
      "NVIDIA",
      "PROVIDER_UNAVAILABLE",
      `NVIDIA NIM API returned HTTP ${res.status}.`,
      502
    );
  }

  let payload: {
    choices?: Array<{ message?: { content?: string } }>;
  };
  try {
    payload = (await res.json()) as typeof payload;
  } catch {
    throw new AiProviderError(
      "NVIDIA",
      "PROVIDER_INVALID_RESPONSE",
      "NVIDIA NIM returned non-JSON HTTP body.",
      502
    );
  }

  const rawText = payload.choices?.[0]?.message?.content;
  if (!rawText || !rawText.trim()) {
    throw new AiProviderError(
      "NVIDIA",
      "PROVIDER_INVALID_RESPONSE",
      "NVIDIA NIM returned empty completion content.",
      502
    );
  }

  return { model, rawText };
}

export const nvidiaProvider: AiProvider = {
  name: "NVIDIA",

  isEnabledAndConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
    return isNvidiaProviderConfigured(env);
  },

  getModelName(env: NodeJS.ProcessEnv = process.env): string {
    return env.NVIDIA_MODEL?.trim() || "unconfigured";
  },

  async recommendMeal(
    context: AiMealRecommendationContext,
    options?: { timeoutMs?: number; signal?: AbortSignal; env?: NodeJS.ProcessEnv }
  ): Promise<AiRecommendationProviderResult> {
    const { model, rawText } = await callNvidiaJsonCompletion(buildRecommendationPrompt(context), {
      timeoutMs: options?.timeoutMs,
      signal: options?.signal,
      env: options?.env,
      temperature: 0.25,
      maxTokens: 1024,
    });

    return {
      provider: "NVIDIA",
      model,
      recommendation: parseAndValidateAiRecommendation(rawText, "NVIDIA"),
    };
  },
};
