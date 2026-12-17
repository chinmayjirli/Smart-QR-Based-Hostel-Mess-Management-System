"use client";

import React, { useState } from "react";
import { Bot, Send, Sparkles } from "lucide-react";
import type { AiAssistantMessageDto, ProviderStatusDto } from "./types";

interface MessMateAiAssistantCardProps {
  providerStatus: ProviderStatusDto | null;
}

const SUGGESTED_QUESTIONS = [
  "Which meal has the highest recorded food waste?",
  "Summarize today's meal plan.",
  "What recommendations are waiting for approval?",
  "Compare this week's food waste with the previous week.",
];

const WELCOME_MESSAGE: AiAssistantMessageDto = {
  id: "assistant-welcome",
  role: "assistant",
  content:
    "Ask read-only questions about today's MessMate menus, pending AI recommendations, or recorded food-waste data. To approve or modify menus, use the Pending Approvals workflow.",
};

export function MessMateAiAssistantCard({ providerStatus }: MessMateAiAssistantCardProps) {
  const [messages, setMessages] = useState<AiAssistantMessageDto[]>([WELCOME_MESSAGE]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);

  const anyConfigured = Boolean(
    providerStatus?.gemini.configured || providerStatus?.nvidia.configured
  );

  const sendQuestion = async (rawQuestion: string) => {
    const clean = rawQuestion.trim();
    if (!clean || loading) return;

    const userMsg: AiAssistantMessageDto = {
      id: `user-${Date.now()}`,
      role: "user",
      content: clean,
    };

    const historyPayload = messages
      .filter((m) => m.id !== WELCOME_MESSAGE.id && !m.isError)
      .slice(-8)
      .map((m) => ({ role: m.role, content: m.content }));

    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/admin/ai-assistant", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: clean,
          history: historyPayload,
        }),
      });

      const json = (await res.json().catch(() => ({}))) as {
        answer?: string;
        groundedFacts?: string[];
        missingDataNotes?: string | null;
        suggestedFollowUps?: string[];
        provider?: "GEMINI" | "NVIDIA";
        model?: string;
        dataAsOfIso?: string;
        error?: { message?: string };
      };

      if (!res.ok || !json.answer) {
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            role: "assistant",
            isError: true,
            content:
              json.error?.message ??
              "MessMate AI Assistant could not complete this request right now.",
          },
        ]);
        return;
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `asst-${Date.now()}`,
          role: "assistant",
          content: json.answer!,
          provider: json.provider,
          model: json.model,
          groundedFacts: json.groundedFacts ?? [],
          missingDataNotes: json.missingDataNotes ?? null,
          suggestedFollowUps: json.suggestedFollowUps ?? [],
          dataAsOfIso: json.dataAsOfIso,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          isError: true,
          content: "Network error while contacting the read-only MessMate AI Assistant.",
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendQuestion(input);
  };

  return (
    <section
      id="ai-assistant-section"
      aria-label="MessMate AI Assistant"
      className="rounded-2xl border border-[#E8E2D9] bg-white p-4 sm:p-5 shadow-[0_1px_3px_rgba(36,52,71,0.04)] flex flex-col justify-between gap-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#A61E36]/10 text-[#A61E36]">
            <Bot className="h-5 w-5" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 className="font-headline text-[16px] sm:text-[18px] font-bold text-[#243447]">
              MessMate AI Assistant
            </h2>
            <p className="text-[11px] sm:text-[12px] text-[#526071]">
              Ask read-only questions grounded in live MessMate records.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full border px-2.5 py-0.5 text-[10px] sm:text-[11px] font-semibold ${
              anyConfigured
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-amber-200 bg-amber-50 text-amber-800"
            }`}
          >
            {anyConfigured ? "Active · Read-only" : "Provider Offline"}
          </span>
          {messages.length > 1 && (
            <button
              type="button"
              onClick={() => setMessages([WELCOME_MESSAGE])}
              className="min-h-[32px] rounded-lg border border-[#E8E2D9] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#526071] hover:bg-[#FAF8F5] hover:text-[#243447]"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Suggested Question Chips */}
      <div className="flex flex-wrap items-center gap-1.5">
        {SUGGESTED_QUESTIONS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={loading}
            onClick={() => void sendQuestion(q)}
            className="min-h-[34px] rounded-full border border-[#E8E2D9] bg-[#FAF8F5] px-3 py-1 text-left text-[11px] sm:text-[12px] font-medium text-[#243447] transition hover:border-[#A61E36] disabled:opacity-50"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Conversation Feed */}
      <div
        data-testid="ai-assistant-feed"
        className="max-h-72 overflow-y-auto rounded-xl border border-[#E8E2D9] bg-[#FAF8F5] p-3.5 flex flex-col gap-3"
      >
        {messages.map((msg) =>
          msg.role === "user" ? (
            <div key={msg.id} className="flex justify-end">
              <div className="max-w-[85%] rounded-xl bg-[#243447] px-3.5 py-2 text-[12px] sm:text-[13px] text-white">
                {msg.content}
              </div>
            </div>
          ) : (
            <div key={msg.id} className="flex items-start gap-2.5">
              <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#243447] text-white">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
              <div
                className={`flex-1 rounded-xl border px-3.5 py-2.5 text-[12px] sm:text-[13px] space-y-2 ${
                  msg.isError
                    ? "border-red-200 bg-red-50 text-[#A61E36]"
                    : "border-[#E8E2D9] bg-white text-[#243447]"
                }`}
              >
                <p className="leading-relaxed">{msg.content}</p>
                {msg.groundedFacts && msg.groundedFacts.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {msg.groundedFacts.map((fact, idx) => (
                      <span
                        key={idx}
                        className="rounded-md bg-[#F3E8D5]/70 px-2 py-0.5 text-[11px] font-medium text-[#243447]"
                      >
                        {fact}
                      </span>
                    ))}
                  </div>
                )}
                {msg.missingDataNotes && (
                  <p className="text-[11px] text-amber-800">{msg.missingDataNotes}</p>
                )}
                {msg.provider && (
                  <p className="text-[10px] font-mono text-[#526071]">
                    {msg.provider} · {msg.model} · Read-only
                  </p>
                )}
              </div>
            </div>
          )
        )}

        {loading && (
          <div className="flex items-start gap-2.5">
            <span className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#243447] text-white">
              <Sparkles className="h-3.5 w-3.5 animate-pulse" aria-hidden="true" />
            </span>
            <div className="rounded-xl border border-[#E8E2D9] bg-white px-3.5 py-2 text-[12px] text-[#526071]">
              Analyzing live menus, counts, recommendations &amp; waste logs...
            </div>
          </div>
        )}
      </div>

      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <label htmlFor="ai-chat-input" className="sr-only">
          Ask MessMate AI Assistant
        </label>
        <input
          id="ai-chat-input"
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          maxLength={600}
          placeholder="Ask about meal planning, pending approvals, or food waste..."
          className="min-w-0 flex-1 min-h-[42px] rounded-xl border border-[#E8E2D9] bg-white px-3.5 py-2 text-[12px] sm:text-[13px] text-[#243447] placeholder:text-[#526071] focus:border-[#A61E36] focus:outline-none"
        />
        <button
          type="submit"
          disabled={loading || input.trim().length < 2}
          className="inline-flex min-h-[42px] shrink-0 items-center gap-1.5 rounded-xl bg-[#A61E36] px-4 py-2 text-[12px] sm:text-[13px] font-semibold text-white transition hover:bg-[#8E182D] disabled:opacity-50"
        >
          <span>Ask</span>
          <Send className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </form>
    </section>
  );
}
