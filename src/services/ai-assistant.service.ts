import { MealType, Role } from "@prisma/client";
import { z } from "zod";
import { callGeminiJsonCompletion } from "@/lib/ai/gemini-provider";
import { callNvidiaJsonCompletion, isNvidiaProviderConfigured } from "@/lib/ai/nvidia-provider";
import {
  AiProviderError,
  extractJsonFromModelText,
} from "@/lib/ai/provider";
import { ForbiddenError, ServiceUnavailableError } from "@/lib/errors";
import { enforceAdminAiRateLimit } from "@/lib/security/rate-limit";
import { addIstDays, toIstDateString } from "@/lib/time/ist";
import { listRecommendations } from "@/services/ai-recommendation.service";
import { getMealCountsAndEnsureSnapshot } from "@/services/counts.service";
import { getResolvedMenuForRange } from "@/services/menu.service";
import { getWasteAnalytics } from "@/services/waste-analysis.service";

export const aiAssistantMessageSchema = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(1200),
});

export const aiAssistantRequestSchema = z.object({
  question: z
    .string()
    .trim()
    .min(2, "Please enter a question (at least 2 characters).")
    .max(600, "Question cannot exceed 600 characters."),
  history: z.array(aiAssistantMessageSchema).max(10).optional().default([]),
});

export const aiAssistantResponseSchema = z
  .object({
    answer: z.string().trim().min(4).max(3000),
    groundedFacts: z.array(z.string().trim().min(2).max(300)).max(12).default([]),
    missingDataNotes: z.string().trim().max(800).nullable().optional().default(null),
    suggestedFollowUps: z.array(z.string().trim().min(3).max(180)).max(4).default([]),
  })
  .strict();

export type AiAssistantPartialAvailability = {
  menuAvailable: boolean;
  recommendationsAvailable: boolean;
  countsAvailable: boolean;
  wasteAvailable: boolean;
  warnings: string[];
};

export interface AiAssistantResult {
  answer: string;
  groundedFacts: string[];
  missingDataNotes: string | null;
  suggestedFollowUps: string[];
  provider: "GEMINI" | "NVIDIA";
  model: string;
  readOnly: true;
  dataAsOfIso: string;
  partialAvailability: AiAssistantPartialAvailability;
}

export async function gatherReadOnlyAssistantContext(todayIst: string, now: Date) {
  const [menuRes, recsRes, countsRes, waste7dRes, waste30dRes] = await Promise.allSettled([
    getResolvedMenuForRange(todayIst, 2),
    listRecommendations({}),
    Promise.all([
      getMealCountsAndEnsureSnapshot(todayIst, MealType.BREAKFAST, now),
      getMealCountsAndEnsureSnapshot(todayIst, MealType.LUNCH, now),
      getMealCountsAndEnsureSnapshot(todayIst, MealType.DINNER, now),
    ]),
    getWasteAnalytics({ startDate: addIstDays(todayIst, -6), endDate: todayIst }),
    getWasteAnalytics({ startDate: addIstDays(todayIst, -29), endDate: todayIst }),
  ]);

  const warnings: string[] = [];

  const menuAvailable = menuRes.status === "fulfilled";
  if (!menuAvailable) warnings.push("Live menu data is currently unavailable.");

  const recommendationsAvailable = recsRes.status === "fulfilled";
  if (!recommendationsAvailable) warnings.push("AI recommendation queue is currently unavailable.");

  const countsAvailable = countsRes.status === "fulfilled";
  if (!countsAvailable) warnings.push("Authoritative meal counts are currently unavailable.");

  const wasteAvailable = waste7dRes.status === "fulfilled" && waste30dRes.status === "fulfilled";
  if (!wasteAvailable) warnings.push("Food waste analytics are partially or wholly unavailable.");

  if (!menuAvailable && !recommendationsAvailable && !countsAvailable && !wasteAvailable) {
    throw new ServiceUnavailableError(
      "Unable to load MessMate operational context right now. Please refresh and try again.",
      "ASSISTANT_CONTEXT_UNAVAILABLE"
    );
  }

  const contextPayload = {
    todayIst,
    readOnlyMode: true,
    partialAvailability: {
      menuAvailable,
      recommendationsAvailable,
      countsAvailable,
      wasteAvailable,
      warnings,
    },
    menus: menuAvailable
      ? menuRes.value.days.map((d) => ({
          mealDate: d.mealDate,
          dayName: d.dayName,
          meals: d.meals.map((m) => ({
            mealType: m.mealType,
            source: m.source,
            dishes: m.dishes,
            isMealClosed: m.isMealClosed,
            closedReason: m.closedReason,
          })),
        }))
      : null,
    todayCounts: countsAvailable
      ? countsRes.value.map((c) => ({
          mealType: c.mealType,
          prepCount: c.prepCount,
          effectiveServeCount: c.effectiveServeCount,
          cancelledCount: c.cancelledCount,
          prebookedGuests: c.prebookedGuests,
          isLocked: c.isLocked,
        }))
      : null,
    recommendations: recommendationsAvailable
      ? {
          counts: recsRes.value.counts,
          recentItems: recsRes.value.recommendations.slice(0, 12).map((r) => ({
            id: r.id,
            mealDate: r.mealDate,
            mealType: r.mealType,
            suggestedDish: r.suggestedDish,
            status: r.status,
            reasoning: r.reasoning.slice(0, 220),
            mealCountUsed: r.mealCountUsed,
            provider: r.provider,
          })),
        }
      : null,
    wasteLast7Days:
      waste7dRes.status === "fulfilled"
        ? {
            range: waste7dRes.value.analytics.range,
            hasSufficientTrendData: waste7dRes.value.analytics.hasSufficientTrendData,
            statusMessage: waste7dRes.value.analytics.statusMessage,
            totals: waste7dRes.value.analytics.totals,
            byMealType: waste7dRes.value.analytics.byMealType,
            historicalComparison: waste7dRes.value.analytics.historicalComparison,
          }
        : null,
    wasteLast30Days:
      waste30dRes.status === "fulfilled"
        ? {
            range: waste30dRes.value.analytics.range,
            hasSufficientTrendData: waste30dRes.value.analytics.hasSufficientTrendData,
            statusMessage: waste30dRes.value.analytics.statusMessage,
            totals: waste30dRes.value.analytics.totals,
            byMealType: waste30dRes.value.analytics.byMealType,
            ingredientBreakdown: waste30dRes.value.analytics.ingredientBreakdown.slice(0, 10),
            historicalComparison: waste30dRes.value.analytics.historicalComparison,
          }
        : null,
  };

  return {
    contextPayload,
    partialAvailability: contextPayload.partialAvailability,
  };
}

export async function askMessMateAssistant(
  input: {
    adminUserId: string;
    actorRole: Role;
    question: string;
    history?: Array<{ role: "user" | "assistant"; content: string }>;
    now?: Date;
  },
  deps?: {
    env?: NodeJS.ProcessEnv;
    timeoutMs?: number;
    skipRateLimit?: boolean;
    callGemini?: typeof callGeminiJsonCompletion;
    callNvidia?: typeof callNvidiaJsonCompletion;
    contextLoader?: typeof gatherReadOnlyAssistantContext;
  }
): Promise<AiAssistantResult> {
  if (input.actorRole !== Role.ADMIN) {
    throw new ForbiddenError("Only administrators can query the MessMate AI Assistant.");
  }

  const parsed = aiAssistantRequestSchema.parse({
    question: input.question,
    history: input.history ?? [],
  });

  const now = input.now ?? new Date();
  if (!deps?.skipRateLimit) {
    await enforceAdminAiRateLimit(input.adminUserId, now);
  }

  const env = deps?.env ?? process.env;
  const timeoutMs = deps?.timeoutMs ?? 12_000;
  const todayIst = toIstDateString(now);
  const loadContext = deps?.contextLoader ?? gatherReadOnlyAssistantContext;
  const { contextPayload, partialAvailability } = await loadContext(todayIst, now);

  const prompt = [
    "You are the read-only MessMate AI Assistant helping an authorized hostel mess administrator.",
    "STRICT SAFETY & HONESTY RULES:",
    "1. You are strictly READ-ONLY. Never claim you modified menus, approved/rejected recommendations, or updated any database records.",
    "2. Base every factual claim, count, percentage, dish, and recommendation status strictly on VERIFIED_MESSMATE_CONTEXT.",
    "3. Never fabricate meal counts, leftover food weights, waste percentages, dates, or trends.",
    "4. If a section in partialAvailability is false or sample size is insufficient (e.g. null weightWastePercentage or hasSufficientTrendData=false), clearly inform the user what data is missing instead of guessing.",
    "5. Remember MessMate serves 100% Indian vegetarian meals and Lunch menus always keep Chapati.",
    "6. Output ONLY valid JSON matching {\"answer\":string,\"groundedFacts\":string[],\"missingDataNotes\":string|null,\"suggestedFollowUps\":string[]}.",
    "",
    `RECENT_CONVERSATION=${JSON.stringify(parsed.history.slice(-6))}`,
    `ADMIN_QUESTION=${JSON.stringify(parsed.question)}`,
    `VERIFIED_MESSMATE_CONTEXT=${JSON.stringify(contextPayload)}`,
  ].join("\n");

  const runGemini = deps?.callGemini ?? callGeminiJsonCompletion;
  const runNvidia = deps?.callNvidia ?? callNvidiaJsonCompletion;

  const parseCompletion = (
    provider: "GEMINI" | "NVIDIA",
    model: string,
    rawText: string
  ): AiAssistantResult => {
    let jsonObj: unknown;
    try {
      jsonObj = extractJsonFromModelText(rawText);
    } catch {
      throw new AiProviderError(
        provider,
        "PROVIDER_INVALID_RESPONSE",
        `${provider} returned malformed JSON response.`,
        502
      );
    }

    const validated = aiAssistantResponseSchema.safeParse(jsonObj);
    if (!validated.success) {
      throw new AiProviderError(
        provider,
        "PROVIDER_INVALID_RESPONSE",
        `${provider} response failed AI Assistant output validation.`,
        502
      );
    }

    return {
      answer: validated.data.answer,
      groundedFacts: validated.data.groundedFacts,
      missingDataNotes: validated.data.missingDataNotes ?? null,
      suggestedFollowUps: validated.data.suggestedFollowUps,
      provider,
      model,
      readOnly: true,
      dataAsOfIso: now.toISOString(),
      partialAvailability,
    };
  };

  let primaryError: AiProviderError | null = null;
  try {
    const primary = await runGemini(prompt, { timeoutMs, maxTokens: 1536, temperature: 0.2, env });
    return parseCompletion("GEMINI", primary.model, primary.rawText);
  } catch (err) {
    primaryError =
      err instanceof AiProviderError
        ? err
        : new AiProviderError(
            "GEMINI",
            "PROVIDER_UNAVAILABLE",
            "Gemini failed unexpectedly while answering assistant question.",
            503
          );
  }

  if (isNvidiaProviderConfigured(env)) {
    try {
      const secondary = await runNvidia(prompt, {
        timeoutMs,
        maxTokens: 1024,
        temperature: 0.2,
        env,
      });
      return parseCompletion("NVIDIA", secondary.model, secondary.rawText);
    } catch (secErr) {
      const secMsg = secErr instanceof AiProviderError ? secErr.message : "NVIDIA fallback failed.";
      throw new ServiceUnavailableError(
        `Both AI providers failed (${primaryError.message}; ${secMsg}).`,
        "ALL_AI_PROVIDERS_UNAVAILABLE"
      );
    }
  }

  if (primaryError.providerCode === "PROVIDER_INVALID_RESPONSE") {
    throw primaryError;
  }

  throw new ServiceUnavailableError(
    `${primaryError.message} Secondary provider is disabled or not configured.`,
    primaryError.providerCode
  );
}
