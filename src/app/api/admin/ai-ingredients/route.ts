import { Role } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/lib/auth/session";
import { handleApiError } from "@/lib/errors";
import { enforceAdminAiRateLimit, extractClientIp } from "@/lib/security/rate-limit";
import {
  getOrGenerateScaledIngredients,
  listCachedRecipes,
  listMenuDishRecipeCoverage,
  saveRecipeCacheEdit,
} from "@/services/ai-helper.service";

export const dynamic = "force-dynamic";

const generateSchema = z.object({
  dishName: z.string().trim().min(2).max(80),
  studentCount: z.number().int().min(1).max(5000),
});

const editSchema = z.object({
  dishName: z.string().trim().min(2).max(80),
  studentCount: z.number().int().min(1).max(5000),
  ingredients: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(80),
        quantityPerServing: z.number().positive().max(2000),
        unit: z.enum(["g", "kg", "ml", "l", "pcs", "tsp", "tbsp"]),
      })
    )
    .min(1)
    .max(40),
});

export async function GET() {
  try {
    await requireAuth(Role.ADMIN);
    const [recipes, menuDishes] = await Promise.all([
      listCachedRecipes(),
      listMenuDishRecipeCoverage(),
    ]);
    return NextResponse.json({ recipes, menuDishes });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    await enforceAdminAiRateLimit(user.id);
    const body = await req.json();
    const parsed = generateSchema.parse(body);
    const result = await getOrGenerateScaledIngredients(parsed);
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { user } = await requireAuth(Role.ADMIN);
    const body = await req.json();
    const parsed = editSchema.parse(body);

    const saved = await saveRecipeCacheEdit({
      adminUserId: user.id,
      dishName: parsed.dishName,
      ingredients: parsed.ingredients,
      studentCount: parsed.studentCount,
      ipAddress: extractClientIp(req.headers),
    });

    return NextResponse.json(saved);
  } catch (err) {
    return handleApiError(err);
  }
}
