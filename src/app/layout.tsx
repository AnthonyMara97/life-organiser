import type { Metadata, Viewport } from "next";

import { InstallPrompt } from "@/components/pwa/install-prompt";
import "./globals.css";

export const metadata: Metadata = {
  title: "Life Organiser",
  description: "A private household organiser.",
  // appleWebApp turns "Add to Home Screen" on an iPhone into a standalone app
  // (no browser chrome) and names it on the home screen; `icons.apple` is the
  // 180px touch icon iOS uses for it.
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "Life Organiser",
  },
  icons: {
    icon: "/icon.svg",
    apple: "/apple-touch-icon.png",
  },
};

// The title-bar colour follows the OS, matching the theme tokens in
// globals.css. The manifest can hold only one `theme_color`, so the per-scheme
// values live here instead.
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafafa" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0a0a" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-AU">
      <body className="bg-canvas text-ink antialiased">
        {children}
        <InstallPrompt />
      </body>
    </html>
  );
}
