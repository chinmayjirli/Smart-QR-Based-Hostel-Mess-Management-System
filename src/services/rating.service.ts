import { ApprovalStatus, MealType } from "@prisma/client";
import { prisma } from "@/lib/db/prisma";
import { BadRequestError, ForbiddenError, NotFoundError } from "@/lib/errors";
import { adminChannel } from "@/lib/realtime/types";
import { type Clock, resolveNow } from "@/lib/time/clock";
import { toIstDateString } from "@/lib/time/ist";
import {
  dispatchCommittedRealtimeEvents,
  recordRealtimeEventsInTx,
} from "@/services/realtime.service";

export async function submitMealRating(input: {
  userId: string;
  mealDate: string;
  mealType: MealType;
  score: number;
  comment?: string;
  now?: Date;
  clock?: Clock;
}) {
  const now = resolveNow(input.clock, input.now);
  const todayIst = toIstDateString(now);
  if (input.mealDate > todayIst) {
    throw new BadRequestError("Cannot rate future meals.");
  }
  if (!Number.isInteger(input.score) || input.score < 1 || input.score > 5) {
    throw new BadRequestError("Rating score must be an integer between 1 and 5.");
  }

  const { saved, events } = await prisma.$transaction(async (tx) => {
    const profile = await tx.studentProfile.findUnique({ where: { userId: input.userId } });
    if (!profile) throw new NotFoundError("Student profile not found.");
    if (profile.approvalStatus !== ApprovalStatus.APPROVED) {
      throw new ForbiddenError("Only approved students can submit meal ratings.");
    }

    const row = await tx.rating.upsert({
      where: {
        studentId_mealDate_mealType: {
          studentId: profile.id,
          mealDate: input.mealDate,
          mealType: input.mealType,
        },
      },
      update: {
        score: input.score,
        comment: input.comment?.trim() || null,
      },
      create: {
        studentId: profile.id,
        mealDate: input.mealDate,
        mealType: input.mealType,
        score: input.score,
        comment: input.comment?.trim() || null,
      },
    });

    const outbox = await recordRealtimeEventsInTx(tx, [
      {
        channel: adminChannel(),
        eventType: "rating.submitted",
        entityType: "Rating",
        entityId: row.id,
        payload: {
          mealDate: row.mealDate,
          mealType: row.mealType,
          score: row.score,
        },
        createdAt: now,
      },
    ]);

    return { saved: row, events: outbox };
  });

  dispatchCommittedRealtimeEvents(events);
  return saved;
}

export async function getRatingsReportForAdmin(startDate?: string, endDate?: string) {
  const ratings = await prisma.rating.findMany({
    where: {
      ...(startDate || endDate
        ? {
            mealDate: {
              ...(startDate ? { gte: startDate } : {}),
              ...(endDate ? { lte: endDate } : {}),
            },
          }
        : {}),
    },
    include: {
      student: {
        select: {
          messId: true,
          user: { select: { name: true } },
        },
      },
    },
    orderBy: [{ mealDate: "desc" }, { createdAt: "desc" }],
    take: 100,
  });

  const byMeal: Record<MealType, { count: number; sum: number; average: number }> = {
    BREAKFAST: { count: 0, sum: 0, average: 0 },
    LUNCH: { count: 0, sum: 0, average: 0 },
    DINNER: { count: 0, sum: 0, average: 0 },
  };

  for (const r of ratings) {
    byMeal[r.mealType].count += 1;
    byMeal[r.mealType].sum += r.score;
  }
  for (const m of [MealType.BREAKFAST, MealType.LUNCH, MealType.DINNER]) {
    const bucket = byMeal[m];
    bucket.average = bucket.count > 0 ? Number((bucket.sum / bucket.count).toFixed(2)) : 0;
  }

  const totalCount = ratings.length;
  const overallAverage =
    totalCount > 0 ? Number((ratings.reduce((s, r) => s + r.score, 0) / totalCount).toFixed(2)) : 0;

  return {
    totalCount,
    overallAverage,
    byMeal,
    recent: ratings.map((r) => ({
      id: r.id,
      mealDate: r.mealDate,
      mealType: r.mealType,
      score: r.score,
      comment: r.comment,
      studentLabel: `${r.student.user.name} (${r.student.messId ?? "N/A"})`,
    })),
  };
}
