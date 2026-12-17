import { MealType, Role } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";
import { AiProviderError } from "@/lib/ai/provider";
import { ForbiddenError, ServiceUnavailableError } from "@/lib/errors";
import { askMessMateAssistant } from "@/services/ai-assistant.service";
import { generateRecommendationRequestSchema } from "@/services/ai-recommendation.service";

describe("Read-only AI Assistant backend & optional recommendation instructions", () => {
  it("rejects non-admin roles immediately", async () => {
    await expect(
      askMessMateAssistant(
        {
          adminUserId: "stu-1",
          actorRole: Role.STUDENT,
          question: "Summarize today's meal plan.",
        },
        { skipRateLimit: true }
      )
    ).rejects.toThrow(ForbiddenError);
  });

  it("grounds answers in verified context, flags partial availability, and falls back Gemini -> NVIDIA cleanly", async () => {
    let seenPrompt = "";
    const partialCtxLoader = vi.fn().mockResolvedValue({
      contextPayload: {
        todayIst: "2026-12-18",
        readOnlyMode: true,
        partialAvailability: {
          menuAvailable: true,
          recommendationsAvailable: true,
          countsAvailable: true,
          wasteAvailable: false,
          warnings: ["Food waste analytics are partially or wholly unavailable."],
        },
        menus: [
          {
            mealDate: "2026-12-18",
            dayName: "Friday",
            meals: [{ mealType: MealType.LUNCH, source: "CYCLE", dishes: ["Rice", "Chapati"] }],
          },
        ],
        todayCounts: [{ mealType: MealType.LUNCH, prepCount: 31, effectiveServeCount: 28 }],
        recommendations: { counts: { pending: 2, approved: 1 } },
        wasteLast7Days: null,
        wasteLast30Days: null,
      },
      partialAvailability: {
        menuAvailable: true,
        recommendationsAvailable: true,
        countsAvailable: true,
        wasteAvailable: false,
        warnings: ["Food waste analytics are partially or wholly unavailable."],
      },
    });

    const callGemini = vi
      .fn()
      .mockRejectedValue(
        new AiProviderError("GEMINI", "PROVIDER_TIMEOUT", "Gemini timed out.", 504)
      );
    const callNvidia = vi.fn().mockImplementation(async (prompt: string) => {
      seenPrompt = prompt;
      return {
        model: "meta/llama-3.3-70b-instruct",
        rawText: JSON.stringify({
          answer:
            "Today's lunch includes Rice and Chapati with a prep count of 31. Two recommendations await approval. Food waste records are currently unavailable.",
          groundedFacts: ["Lunch prep count is 31", "2 recommendations are pending"],
          missingDataNotes: "Food waste analytics are unavailable in this snapshot.",
          suggestedFollowUps: ["Which recommendations are pending?"],
        }),
      };
    });

    const result = await askMessMateAssistant(
      {
        adminUserId: "adm-1",
        actorRole: Role.ADMIN,
        question: "Summarize today's meal plan and waste.",
        history: [{ role: "user", content: "Hello" }],
      },
      {
        skipRateLimit: true,
        env: {
          NODE_ENV: "test",
          NVIDIA_ENABLED: "true",
          NVIDIA_API_KEY: "nvapi-valid-test-key-123456",
          NVIDIA_MODEL: "meta/llama-3.3-70b-instruct",
        } as unknown as NodeJS.ProcessEnv,
        contextLoader: partialCtxLoader,
        callGemini,
        callNvidia,
      }
    );

    expect(callGemini).toHaveBeenCalledOnce();
    expect(callNvidia).toHaveBeenCalledOnce();
    expect(seenPrompt).toContain('"wasteAvailable":false');
    expect(seenPrompt).toContain("Rice");
    expect(result.readOnly).toBe(true);
    expect(result.provider).toBe("NVIDIA");
    expect(result.partialAvailability.wasteAvailable).toBe(false);
    expect(result.answer).toContain("Chapati");
  });

  it("throws explicit ServiceUnavailableError when both Gemini and NVIDIA fail (never fabricates answer)", async () => {
    const okLoader = vi.fn().mockResolvedValue({
      contextPayload: { todayIst: "2026-12-18" },
      partialAvailability: {
        menuAvailable: true,
        recommendationsAvailable: true,
        countsAvailable: true,
        wasteAvailable: true,
        warnings: [],
      },
    });

    await expect(
      askMessMateAssistant(
        {
          adminUserId: "adm-1",
          actorRole: Role.ADMIN,
          question: "Show pending approvals",
        },
        {
          skipRateLimit: true,
          env: {
            NODE_ENV: "test",
            NVIDIA_ENABLED: "false",
          } as unknown as NodeJS.ProcessEnv,
          contextLoader: okLoader,
          callGemini: vi
            .fn()
            .mockRejectedValue(
              new AiProviderError("GEMINI", "PROVIDER_NOT_CONFIGURED", "Missing key", 503)
            ),
        }
      )
    ).rejects.toThrow(ServiceUnavailableError);
  });

  it("accepts optional bounded instructions in generateRecommendationRequestSchema while keeping existing fields compatible", () => {
    const withoutInstructions = generateRecommendationRequestSchema.parse({
      mealDate: "2026-12-18",
      mealType: MealType.LUNCH,
    });
    expect(withoutInstructions.instructions).toBeNull();

    const withInstructions = generateRecommendationRequestSchema.parse({
      mealDate: "2026-12-18",
      mealType: MealType.DINNER,
      targetDishToReplace: "Curd",
      instructions: "   High-protein South Indian dinner option   ",
    });
    expect(withInstructions.instructions).toBe("High-protein South Indian dinner option");

    const blankInstructions = generateRecommendationRequestSchema.parse({
      mealDate: "2026-12-18",
      mealType: MealType.BREAKFAST,
      instructions: "   ",
    });
    expect(blankInstructions.instructions).toBeNull();

    expect(() =>
      generateRecommendationRequestSchema.parse({
        mealDate: "2026-12-18",
        mealType: MealType.LUNCH,
        instructions: "x".repeat(401),
      })
    ).toThrow();
  });
});
