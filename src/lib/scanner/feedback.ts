export function triggerScanVibration(isValid: boolean): void {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") {
    return;
  }
  try {
    navigator.vibrate(isValid ? 80 : [60, 45, 60, 45, 60]);
  } catch {
    // Ignore vibration errors on unsupported browsers.
  }
}

export function playScanSound(isValid: boolean, soundEnabled: boolean): void {
  if (!soundEnabled || typeof window === "undefined") {
    return;
  }
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    return;
  }
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = isValid ? "sine" : "triangle";

    if (isValid) {
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(990, now + 0.12);
    } else {
      osc.frequency.setValueAtTime(300, now);
      osc.frequency.exponentialRampToValueAtTime(190, now + 0.22);
    }

    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (isValid ? 0.18 : 0.28));

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + (isValid ? 0.19 : 0.29));
    osc.onended = () => {
      void ctx.close().catch(() => {});
    };
  } catch {
    // Ignore Web Audio errors when autoplay/context blocked.
  }
}
