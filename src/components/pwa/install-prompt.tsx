"use client";

import { useEffect, useState } from "react";

// The `beforeinstallprompt` event is not in the standard DOM types, so it is
// declared here. It is Chrome / Edge / Android's install trigger; iOS does not
// fire it (an iPhone installs through Share → Add to Home Screen, which the
// apple-web-app metadata in the root layout makes behave like an app).
type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

export function InstallPrompt() {
  const [deferredPrompt, setDeferredPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);
  const [installed, setInstalled] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      // Fire-and-forget: the service worker only adds an offline shell, so a
      // failed registration must not break the app.
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  if (!deferredPrompt || installed || dismissed) {
    return null;
  }

  return (
    <div
      role="dialog"
      aria-label="Install Life Organiser"
      className="fixed bottom-[calc(env(safe-area-inset-bottom)+4.75rem)] left-1/2 z-40 flex w-[calc(100%-2rem)] max-w-sm -translate-x-1/2 items-center justify-between gap-3 rounded-lg border border-line bg-surface p-3 shadow-lg md:bottom-6"
    >
      <p className="min-w-0 text-sm text-ink">
        Install <span className="font-medium">Life Organiser</span> to use it
        like an app.
      </p>
      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={async () => {
            await deferredPrompt.prompt();
            const choice = await deferredPrompt.userChoice;
            if (choice.outcome === "accepted") {
              setInstalled(true);
            }
            setDeferredPrompt(null);
          }}
          className="rounded-md bg-accent px-3 py-1.5 text-sm font-medium text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          Install
        </button>
        <button
          type="button"
          aria-label="Dismiss"
          onClick={() => setDismissed(true)}
          className="rounded-md border border-line px-2.5 py-1.5 text-sm font-medium text-ink-muted hover:bg-accent-soft hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          ×
        </button>
      </div>
    </div>
  );
}
