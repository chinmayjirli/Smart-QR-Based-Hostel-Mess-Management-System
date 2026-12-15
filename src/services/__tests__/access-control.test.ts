import { Role } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

const { mockCookies } = vi.hoisted(() => ({
  mockCookies: new Map<string, string>(),
}));

vi.mock("next/headers", () => ({
  cookies: vi.fn(async () => ({
    get: (name: string) => {
      const val = mockCookies.get(name);
      return val ? { value: val } : undefined;
    },
    set: (name: string, val: string) => mockCookies.set(name, val),
    delete: (name: string) => mockCookies.delete(name),
  })),
}));

vi.mock("@/repositories/user.repository", () => ({
  userRepository: {
    findById: vi.fn(async (id: string) => {
      if (id === "student_user_1") {
        return {
          id: "student_user_1",
          role: Role.STUDENT,
          isActive: true,
          sessionVersion: 1,
          studentProfile: {
            id: "prof_1",
            photoThumbPath: "students/00000000000000000000000000000001/thumb.webp",
            photoFullPath: "students/00000000000000000000000000000001/full.webp",
          },
        };
      }
      return null;
    }),
  },
}));

import { createSessionToken, requireAuth, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { GET as getAdminAiRecommendations, POST as generateAdminAiRecommendation } from "@/app/api/admin/ai-recommendations/route";
import { GET as getAdminAiProviderStatus } from "@/app/api/admin/ai-recommendations/status/route";
import { GET as getAdminAiRecommendationDetail } from "@/app/api/admin/ai-recommendations/[id]/route";
import { POST as applyAdminAiRecommendation } from "@/app/api/admin/ai-recommendations/[id]/apply/route";
import { POST as reviewAdminAiRecommendation } from "@/app/api/admin/ai-recommendations/[id]/review/route";
import { GET as getAdminWaste, POST as createAdminWaste } from "@/app/api/admin/waste/route";
import { PATCH as updateAdminWaste } from "@/app/api/admin/waste/[id]/route";
import { POST as explainAdminWaste } from "@/app/api/admin/waste/explain/route";
import { GET as getAdminRecipes, POST as createAdminRecipe } from "@/app/api/admin/recipes/route";
import { GET as calculateAdminRecipes } from "@/app/api/admin/recipes/calculate/route";
import { POST as approveAdminRecipe } from "@/app/api/admin/recipes/[id]/approve/route";
import { GET as getAdminStudents } from "@/app/api/admin/students/route";
import { GET as getPhoto } from "@/app/api/files/photo/route";
import { hmacSha256Hex } from "@/lib/security/crypto";
import { NextRequest } from "next/server";

describe("access control & IDOR protection", () => {
  it("blocks unauthenticated and student requests to admin routes", async () => {
    mockCookies.clear();
    const unauthRes = await getAdminStudents(
      new NextRequest("http://localhost:3000/api/admin/students")
    );
    expect(unauthRes.status).toBe(401);

    const studentSession = createSessionToken({
      userId: "student_user_1",
      role: Role.STUDENT,
      sessionVersion: 1,
    });
    mockCookies.set(SESSION_COOKIE_NAME, studentSession.token);

    await expect(requireAuth(Role.ADMIN)).rejects.toThrow(/access/i);
    const forbiddenRes = await getAdminStudents(
      new NextRequest("http://localhost:3000/api/admin/students")
    );
    expect(forbiddenRes.status).toBe(403);

    const recipeListRes = await getAdminRecipes(
      new NextRequest("http://localhost:3000/api/admin/recipes")
    );
    expect(recipeListRes.status).toBe(403);

    const recipeCreateRes = await createAdminRecipe(
      new NextRequest("http://localhost:3000/api/admin/recipes", {
        method: "POST",
        body: "{}",
      })
    );
    expect(recipeCreateRes.status).toBe(403);

    const recipeApproveRes = await approveAdminRecipe(
      new NextRequest("http://localhost:3000/api/admin/recipes/rec_1/approve", {
        method: "POST",
        body: "{}",
      }),
      { params: Promise.resolve({ id: "rec_1" }) }
    );
    expect(recipeApproveRes.status).toBe(403);

    const recipeCalcRes = await calculateAdminRecipes(
      new NextRequest("http://localhost:3000/api/admin/recipes/calculate?mealType=LUNCH")
    );
    expect(recipeCalcRes.status).toBe(403);

    const aiRecListRes = await getAdminAiRecommendations(
      new NextRequest("http://localhost:3000/api/admin/ai-recommendations")
    );
    expect(aiRecListRes.status).toBe(403);

    const aiRecCreateRes = await generateAdminAiRecommendation(
      new NextRequest("http://localhost:3000/api/admin/ai-recommendations", {
        method: "POST",
        body: "{}",
      })
    );
    expect(aiRecCreateRes.status).toBe(403);

    const aiRecDetailRes = await getAdminAiRecommendationDetail(
      new NextRequest("http://localhost:3000/api/admin/ai-recommendations/rec_1"),
      { params: Promise.resolve({ id: "rec_1" }) }
    );
    expect(aiRecDetailRes.status).toBe(403);

    const aiRecReviewRes = await reviewAdminAiRecommendation(
      new NextRequest("http://localhost:3000/api/admin/ai-recommendations/rec_1/review", {
        method: "POST",
        body: "{}",
      }),
      { params: Promise.resolve({ id: "rec_1" }) }
    );
    expect(aiRecReviewRes.status).toBe(403);

    const aiRecApplyRes = await applyAdminAiRecommendation(
      new NextRequest("http://localhost:3000/api/admin/ai-recommendations/rec_1/apply", {
        method: "POST",
      }),
      { params: Promise.resolve({ id: "rec_1" }) }
    );
    expect(aiRecApplyRes.status).toBe(403);

    const aiStatusRes = await getAdminAiProviderStatus();
    expect(aiStatusRes.status).toBe(403);

    const wasteGetRes = await getAdminWaste(
      new NextRequest("http://localhost:3000/api/admin/waste")
    );
    expect(wasteGetRes.status).toBe(403);

    const wastePostRes = await createAdminWaste(
      new NextRequest("http://localhost:3000/api/admin/waste", {
        method: "POST",
        body: "{}",
      })
    );
    expect(wastePostRes.status).toBe(403);

    const wastePatchRes = await updateAdminWaste(
      new NextRequest("http://localhost:3000/api/admin/waste/w_1", {
        method: "PATCH",
        body: "{}",
      }),
      { params: Promise.resolve({ id: "w_1" }) }
    );
    expect(wastePatchRes.status).toBe(403);

    const wasteExplainRes = await explainAdminWaste(
      new NextRequest("http://localhost:3000/api/admin/waste/explain", {
        method: "POST",
        body: "{}",
      })
    );
    expect(wasteExplainRes.status).toBe(403);
  });

  it("prevents a student from reading another student's signed photo link", async () => {
    const studentSession = createSessionToken({
      userId: "student_user_1",
      role: Role.STUDENT,
      sessionVersion: 1,
    });
    mockCookies.set(SESSION_COOKIE_NAME, studentSession.token);

    const otherPhotoPath = "students/00000000000000000000000000000002/thumb.webp";
    const exp = String(Math.floor(Date.now() / 1000) + 120);
    const sig = hmacSha256Hex(`${otherPhotoPath}:${exp}`);

    const req = new NextRequest(
      `http://localhost:3000/api/files/photo?path=${encodeURIComponent(otherPhotoPath)}&exp=${exp}&sig=${sig}`
    );
    const res = await getPhoto(req);
    expect(res.status).toBe(403);
  });
});
