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
