"use client";

import React, { useEffect } from "react";
import { AnimatePresence, motion } from "motion/react";
import { X } from "lucide-react";
import { MM_EASE } from "@/components/motion/student-motion";
import { QrCountdownRing } from "@/components/qr/qr-countdown-ring";

interface FullscreenQrModalProps {
  open: boolean;
  onClose: () => void;
  qrImageUrl: string | null;
  mealLabel: string;
  mealDate: string;
  timingIst: string;
  passStatus: string;
  passCodeShort: string;
  secondsRemaining: number;
  studentName?: string;
  messId?: string | null;
}

export function FullscreenQrModal({
  open,
  onClose,
  qrImageUrl,
  mealLabel,
  mealDate,
  timingIst,
  passStatus,
  passCodeShort,
  secondsRemaining,
  studentName,
  messId,
}: FullscreenQrModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  const canDisplay = open && Boolean(qrImageUrl) && passStatus === "ISSUED";

  return (
    <AnimatePresence>
      {canDisplay && qrImageUrl && (
        <motion.div
          key="fullscreen-qr-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="fullscreen-qr-title"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18, ease: MM_EASE }}
          onClick={onClose}
          className="fixed inset-0 z-50 flex items-center justify-center bg-charcoal/80 backdrop-blur-xs p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 10 }}
            transition={{ duration: 0.22, ease: MM_EASE }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-xl bg-light-surface border border-light-outline-variant shadow-2xl p-5 flex flex-col items-center gap-4 text-center"
          >
            <div className="w-full flex items-center justify-between gap-2 border-b border-light-outline-variant pb-3">
              <div className="text-left min-w-0">
                <h3
                  id="fullscreen-qr-title"
                  className="font-headline text-headline-sm text-light-on-surface truncate"
                >
                  {mealLabel} QR Pass
                </h3>
                <p className="font-mono text-xs text-light-on-surface-variant tabular-nums">
                  {mealDate} · {timingIst}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close full-screen QR pass"
                onClick={onClose}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-light-outline-variant bg-light-surface-subtle text-light-on-surface hover:bg-light-surface-container-low focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="relative p-4 rounded-xl bg-white border-2 border-charcoal/15 shadow-sm overflow-hidden">
              <span
                className="mm-scan-beam pointer-events-none absolute inset-x-3 top-3 h-0.5 bg-gradient-to-r from-transparent via-light-success to-transparent"
                aria-hidden="true"
              />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={qrImageUrl}
                alt={`Full-screen ${mealLabel} rotating QR code`}
                className="h-64 w-64 sm:h-72 sm:w-72 rounded"
              />
            </div>

            <div className="w-full flex items-center justify-between gap-3 rounded-lg bg-light-surface-subtle border border-light-outline-variant px-3.5 py-2.5">
              <div className="text-left min-w-0">
                <p className="font-label text-label-md text-light-on-surface truncate">
                  {studentName ? `${studentName}${messId ? ` · ${messId}` : ""}` : messId ?? "Student Pass"}
                </p>
                <p className="font-mono text-xs text-light-on-surface-variant tabular-nums">
                  Code {passCodeShort} · READY
                </p>
              </div>
              <QrCountdownRing secondsRemaining={secondsRemaining} size={48} />
            </div>

            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-md border border-light-outline-variant bg-light-surface-subtle py-2.5 font-label text-label-md text-light-on-surface hover:bg-light-surface-container-low transition"
            >
              Close
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
