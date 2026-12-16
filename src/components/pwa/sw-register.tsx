"use client";

import { useEffect } from "react";

export function PwaServiceWorkerRegister() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
      return;
    }

    const isSecureOrigin =
      window.location.protocol === "https:" ||
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1";
    if (!isSecureOrigin) {
      return;
    }

    let registration: ServiceWorkerRegistration | undefined;

    if (process.env.NODE_ENV !== "production") {
      // Prevent stale unhashed Next.js dev chunks/CSS in Cache Storage from breaking local dev
      void navigator.serviceWorker
        .getRegistrations()
        .then((regs) => Promise.all(regs.map((r) => r.unregister())))
        .catch(() => undefined);
      if ("caches" in window) {
        void caches.delete("messmate-static-v1").catch(() => undefined);
      }
      return;
    }

    const registerSw = async () => {
      try {
        registration = await navigator.serviceWorker.register("/sw.js", {
          scope: "/",
          updateViaCache: "none",
        });
      } catch {
        // Ignore SW registration failure in restricted/private browsers
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible" && registration) {
        void registration.update().catch(() => undefined);
      }
    };

    void registerSw();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  return null;
}
