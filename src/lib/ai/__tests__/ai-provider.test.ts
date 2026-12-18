import { MealType } from "@prisma/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { geminiProvider } from "@/lib/ai/gemini-provider";
import { isNvidiaProviderConfigured, nvidiaProvider } from "@/lib/ai/nvidia-provider";
import {
  type AiMealRecommendationContext,
  AiProviderError,
  generateWithConfiguredProviders,
  isValidConfiguredSecret,
  parseAndValidateAiRecommendation,
} from "@/lib/ai/provider";

const SAMPLE_CONTEXT: AiMealRecommendationContext = {
  mealDate: "2026-12-20",
  mealType: MealType.LUNCH,
  menuSource: "CYCLE",
  currentDishes: ["Bisibele Bath", "Chapati", "Boondi Raita", "Sweet"],
  targetDishToReplace: "Sweet",
  isMealClosed: false,
  authoritativeMealCount: 85,
  recentMenuWindow: [
    {
      mealDate: "2026-12-19",
      mealType: MealType.LUNCH,
      dishes: ["Rice", "Chapati", "Sambar", "Pumpkin Palya", "Curd"],
    },
  ],
  finalizedCycleSummary: [
    {
      week: 1,
      dayName: "Monday",
      mealType: MealType.LUNCH,
      dishes: ["Rice", "Chapati", "Sambar", "Beans Palya", "Rasam", "Curd"],
    },
  ],
  approvedRecipeCatalog: [
    {
      displayName: "Veg Biryani",
      mealCategory: MealType.LUNCH,
      description: "Layered basmati vegetable biryani.",
    },
  ],
  unapprovedOrMissingDishes: ["Sweet"],
  recentRatingSummary: { count: 12, averageScore: 4.1 },
};

const VALID_AI_JSON = JSON.stringify({
  suggestedDish: "Veg Biryani",
  alternativeDishes: ["Vegetable Pulao", "Dal Palak"],
  repetitiveDishes: ["Sambar"],
  varietySuggestions: ["Swap Sweet on alternating Sunday lunches with fruit-based dessert."],
  reasoning: "Veg Biryani is an approved vegetarian recipe matching Sunday lunch count.",
  dataConsidered: ["2026-12-20 LUNCH count (85)", "approvedRecipeCatalog", "recentMenuWindow"],
  missingDataNotes: "Sweet recipe is currently unapproved.",
  insufficientContext: false,
});

describe("AI provider abstraction (Gemini primary + optional NVIDIA NIM)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("calls Gemini with GEMINI_API_KEY and GEMINI_MODEL and validates structured JSON output", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: VALID_AI_JSON }] } }],
        }),
        { status: 200 }
      )
    );

    const res = await geminiProvider.recommendMeal(SAMPLE_CONTEXT, {
      env: {
        NODE_ENV: "test",
        GEMINI_API_KEY: "AIza-test-gemini-key-123456",
        GEMINI_MODEL: "gemini-2.5-flash",
      },
    });

    expect(res.provider).toBe("GEMINI");
    expect(res.model).toBe("gemini-2.5-flash");
    expect(res.recommendation.suggestedDish).toBe("Veg Biryani");
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchSpy.mock.calls[0]!;
    expect(String(calledUrl)).toContain("models/gemini-2.5-flash:generateContent");
    expect((calledInit?.headers as Record<string, string>)["x-goog-api-key"]).toBe(
      "AIza-test-gemini-key-123456"
    );
  });

  it("handles missing GEMINI_API_KEY, timeouts, and malformed Gemini responses cleanly", async () => {
    await expect(
      geminiProvider.recommendMeal(SAMPLE_CONTEXT, {
        env: { NODE_ENV: "test", GEMINI_API_KEY: "replace-with-gemini-api-key" },
      })
    ).rejects.toMatchObject({ providerCode: "PROVIDER_NOT_CONFIGURED" });

    const timeoutErr = new Error("Request timed out");
    timeoutErr.name = "TimeoutError";
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(timeoutErr);

    await expect(
      geminiProvider.recommendMeal(SAMPLE_CONTEXT, {
        env: { NODE_ENV: "test", GEMINI_API_KEY: "AIza-test-gemini-key-123456" },
      })
    ).rejects.toMatchObject({ providerCode: "PROVIDER_TIMEOUT" });

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: "{bad-json" }] } }],
        }),
        { status: 200 }
      )
    );

    await expect(
      geminiProvider.recommendMeal(SAMPLE_CONTEXT, {
        env: { NODE_ENV: "test", GEMINI_API_KEY: "AIza-test-gemini-key-123456" },
      })
    ).rejects.toMatchObject({ providerCode: "PROVIDER_INVALID_RESPONSE" });
  });

  it("keeps NVIDIA disabled by default and falls back ONLY when NVIDIA is explicitly enabled and configured", async () => {
    expect(isNvidiaProviderConfigured({ NODE_ENV: "test" })).toBe(false);
    expect(
      isNvidiaProviderConfigured({
        NODE_ENV: "test",
        NVIDIA_API_KEY: "nvapi-12345678",
        NVIDIA_MODEL: "meta/llama-3.1-70b-instruct",
      })
    ).toBe(false); // NVIDIA_ENABLED must be explicitly "true"

    const timeoutErr = new AiProviderError("GEMINI", "PROVIDER_TIMEOUT", "Gemini timed out.", 504);
    const mockPrimary = {
      ...geminiProvider,
      recommendMeal: vi.fn().mockRejectedValue(timeoutErr),
    };

    // With NVIDIA disabled, failure surfaces cleanly without fabricating a recommendation
    await expect(
      generateWithConfiguredProviders(SAMPLE_CONTEXT, {
        primaryProvider: mockPrimary,
        secondaryProvider: nvidiaProvider,
        env: { NODE_ENV: "test", NVIDIA_ENABLED: "false" },
      })
    ).rejects.toThrow(/Secondary provider is disabled or not configured/i);

    // With NVIDIA explicitly enabled + configured, secondary succeeds cleanly
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: VALID_AI_JSON } }],
        }),
        { status: 200 }
      )
    );

    const fallbackRes = await generateWithConfiguredProviders(SAMPLE_CONTEXT, {
      primaryProvider: mockPrimary,
      secondaryProvider: nvidiaProvider,
      env: {
        NODE_ENV: "test",
        NVIDIA_ENABLED: "true",
        NVIDIA_API_KEY: "nvapi-valid-test-key-12345",
        NVIDIA_MODEL: "meta/llama-3.1-70b-instruct",
      },
    });
    expect(fallbackRes.provider).toBe("NVIDIA");
    expect(fallbackRes.model).toBe("meta/llama-3.1-70b-instruct");

    // When both providers fail, throws ServiceUnavailableError without fabricating
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("Upstream down", { status: 503 }));
    await expect(
      generateWithConfiguredProviders(SAMPLE_CONTEXT, {
        primaryProvider: mockPrimary,
        secondaryProvider: nvidiaProvider,
        env: {
          NODE_ENV: "test",
          NVIDIA_ENABLED: "true",
          NVIDIA_API_KEY: "nvapi-valid-test-key-12345",
          NVIDIA_MODEL: "meta/llama-3.1-70b-instruct",
        },
      })
    ).rejects.toThrow(/Both AI providers failed/i);
  });

  it("rejects non-vegetarian suggestions and incomplete model JSON schemas", () => {
    expect(() =>
      parseAndValidateAiRecommendation(
        JSON.stringify({
          suggestedDish: "Chicken Biryani",
          alternativeDishes: ["Vegetable Pulao"],
          repetitiveDishes: [],
          varietySuggestions: ["Improve Sunday variety."],
          reasoning: "Provides protein variety for Sunday lunch.",
          dataConsidered: ["menu"],
          missingDataNotes: null,
          insufficientContext: false,
        }),
        "GEMINI"
      )
    ).toThrow(/non-vegetarian/i);

    expect(() =>
      parseAndValidateAiRecommendation(
        JSON.stringify({
          suggestedDish: "Vegetable Pulao",
          alternativeDishes: ["Egg Curry"],
          repetitiveDishes: [],
          varietySuggestions: ["Improve Sunday variety."],
          reasoning: "Balanced vegetarian option.",
          dataConsidered: ["menu"],
          missingDataNotes: null,
          insufficientContext: false,
        }),
        "GEMINI"
      )
    ).toThrow(/non-vegetarian/i);

    expect(() =>
      parseAndValidateAiRecommendation(JSON.stringify({ suggestedDish: "Idli" }), "GEMINI")
    ).toThrow(/required structured recommendation schema/i);
  });

  it("defaults primary Gemini model ID to gemini-3.8-flash and disables NVIDIA thinking tokens", async () => {
    expect(geminiProvider.getModelName({ NODE_ENV: "test" })).toBe("gemini-3.8-flash");

    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: VALID_AI_JSON } }],
        }),
        { status: 200 }
      )
    );

    const res = await nvidiaProvider.recommendMeal(SAMPLE_CONTEXT, {
      env: {
        NODE_ENV: "test",
        NVIDIA_ENABLED: "true",
        NVIDIA_API_KEY: "nvapi-valid-test-key-12345",
        NVIDIA_MODEL: "nvidia/nemotron-3.5-lightning-30b-a3b",
      },
    });
    expect(res.provider).toBe("NVIDIA");
    expect(res.model).toBe("nvidia/nemotron-3.5-lightning-30b-a3b");
    const sentBody = JSON.parse(String(fetchSpy.mock.calls[0]?.[1]?.body ?? "{}")) as {
      chat_template_kwargs?: { enable_thinking?: boolean };
    };
    expect(sentBody.chat_template_kwargs?.enable_thinking).toBe(false);
  });

  it("rejects placeholder secrets and triggers NVIDIA fallback when primary GEMINI_API_KEY is missing or placeholder", async () => {
    expect(isValidConfiguredSecret(undefined)).toBe(false);
    expect(isValidConfiguredSecret("")).toBe(false);
    expect(isValidConfiguredSecret("short")).toBe(false);
    expect(isValidConfiguredSecret("replace-with-gemini-api-key")).toBe(false);
    expect(isValidConfiguredSecret("placeholder")).toBe(false);
    expect(isValidConfiguredSecret("your-api-key")).toBe(false);
    expect(isValidConfiguredSecret("<gemini-key>")).toBe(false);
    expect(isValidConfiguredSecret("AQ.Ab8RN6validtesttoken123")).toBe(true);
    expect(isValidConfiguredSecret("nvapi-validtesttoken123")).toBe(true);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [{ message: { content: VALID_AI_JSON } }],
        }),
        { status: 200 }
      )
    );

    const res = await generateWithConfiguredProviders(SAMPLE_CONTEXT, {
      primaryProvider: geminiProvider,
      secondaryProvider: nvidiaProvider,
      env: {
        NODE_ENV: "test",
        GEMINI_API_KEY: "replace-with-gemini-api-key",
        NVIDIA_ENABLED: "true",
        NVIDIA_API_KEY: "nvapi-valid-test-key-12345",
        NVIDIA_MODEL: "nvidia/nemotron-3.5-lightning-30b-a3b",
      },
    });

    expect(res.provider).toBe("NVIDIA");
    expect(res.model).toBe("nvidia/nemotron-3.5-lightning-30b-a3b");
    expect(res.recommendation.suggestedDish).toBe("Veg Biryani");
  });
});
