"use client";

import React, { useState } from "react";
import { MealType } from "@prisma/client";
import { Clock, Star } from "lucide-react";
import { toIstDateString } from "@/lib/time/ist";

interface RateMealCardProps {
  cutoffMinutesBefore: number;
  onSubmitted: (message: string) => void;
  onError: (message: string) => void;
}

export function RateTodayMealPanel({
  cutoffMinutesBefore,
  onSubmitted,
  onError,
}: RateMealCardProps) {
  const [ratingMeal, setRatingMeal] = useState<MealType>(MealType.LUNCH);
  const [ratingScore, setRatingScore] = useState(5);
  const [ratingComment, setRatingComment] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const cutoffHours = Math.max(1, Math.round(cutoffMinutesBefore / 60));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/student/ratings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mealDate: toIstDateString(),
          mealType: ratingMeal,
          score: ratingScore,
          comment: ratingComment.trim() || undefined,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: { message: string } };
      if (!res.ok) {
        onError(json.error?.message ?? "Rating submission failed.");
        return;
      }
      setRatingComment("");
      onSubmitted(`Saved your ${ratingScore}/5 rating for today's ${ratingMeal}.`);
    } catch {
      onError("Network error while submitting meal rating.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      aria-label="Cut-off windows and meal rating"
      className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-2"
    >
      <div className="lg:col-span-5 rounded-2xl border border-gray-200 bg-white p-5 flex flex-col justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="w-8 h-8 rounded-lg bg-red-50 text-[#E63946] flex items-center justify-center">
            <Clock className="w-4 h-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-[16px] font-bold text-[#292929]">Cut-off Schedule (IST)</h2>
            <p className="text-[12px] text-gray-600">
              Cancellations close strictly {cutoffHours}h prior to each serving window
            </p>
          </div>
        </div>
        <ul className="flex flex-col gap-2 text-[13px] text-gray-700 pt-1">
          <li className="flex items-center justify-between py-1.5 border-b border-gray-100">
            <span className="font-medium">Breakfast</span>
            <span className="font-mono text-[12px] font-semibold tabular-nums">
              {cutoffHours}h before 7:30 AM IST
            </span>
          </li>
          <li className="flex items-center justify-between py-1.5 border-b border-gray-100">
            <span className="font-medium">Lunch</span>
            <span className="font-mono text-[12px] font-semibold tabular-nums">
              {cutoffHours}h before 12:30 PM IST
            </span>
          </li>
          <li className="flex items-center justify-between py-1.5">
            <span className="font-medium">Dinner</span>
            <span className="font-mono text-[12px] font-semibold tabular-nums">
              {cutoffHours}h before 8:00 PM IST
            </span>
          </li>
        </ul>
      </div>

      <div className="lg:col-span-7 rounded-2xl border border-gray-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-2 mb-3">
          <div>
            <h2 className="text-[16px] font-bold text-[#292929]">Rate today&apos;s meal</h2>
            <p className="text-[12px] text-gray-600">
              Share 1–5 star feedback to help improve the daily hostel menu.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-4">
            <label htmlFor="rate-meal-select" className="sr-only">
              Meal to rate
            </label>
            <select
              id="rate-meal-select"
              value={ratingMeal}
              onChange={(e) => setRatingMeal(e.target.value as MealType)}
              className="w-full h-10 rounded-xl border border-gray-200 bg-white px-3 text-[13px] font-medium text-[#292929] focus:border-[#E63946] focus:outline-none"
            >
              <option value={MealType.BREAKFAST}>Breakfast</option>
              <option value={MealType.LUNCH}>Lunch</option>
              <option value={MealType.DINNER}>Dinner</option>
            </select>
          </div>

          <div className="sm:col-span-8 flex items-center justify-between gap-2 rounded-xl border border-gray-200 bg-gray-50 px-3 h-10">
            <span className="text-[12px] font-semibold text-gray-600">Rating:</span>
            <div className="flex items-center gap-1" role="radiogroup" aria-label="Meal star score">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  role="radio"
                  aria-checked={ratingScore === star}
                  aria-label={`${star} star${star > 1 ? "s" : ""}`}
                  onClick={() => setRatingScore(star)}
                  className="p-0.5 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E63946]"
                >
                  <Star
                    className={`w-4 h-4 transition-colors ${
                      star <= ratingScore
                        ? "fill-amber-400 text-amber-500"
                        : "text-gray-300"
                    }`}
                    aria-hidden="true"
                  />
                </button>
              ))}
            </div>
            <span className="text-[12px] font-bold text-[#292929] tabular-nums">
              {ratingScore}/5
            </span>
          </div>

          <div className="sm:col-span-8">
            <label htmlFor="rate-meal-comment" className="sr-only">
              Optional comment
            </label>
            <input
              id="rate-meal-comment"
              placeholder="Optional comment about taste, spice or portion..."
              value={ratingComment}
              onChange={(e) => setRatingComment(e.target.value)}
              maxLength={400}
              className="w-full h-10 rounded-xl border border-gray-200 bg-white px-3 text-[13px] text-[#292929] placeholder:text-gray-400 focus:border-[#E63946] focus:outline-none"
            />
          </div>

          <div className="sm:col-span-4">
            <button
              type="submit"
              disabled={submitting}
              className="w-full h-10 rounded-xl bg-[#292929] hover:bg-black text-white text-[13px] font-semibold disabled:opacity-50 transition"
            >
              {submitting ? "Saving..." : "Submit Rating"}
            </button>
          </div>
        </form>
      </div>
    </section>
  );
}
