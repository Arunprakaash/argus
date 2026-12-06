import "./globals.css";
import { Manrope } from "next/font/google";
import { THEME_BOOT_SCRIPT } from "@/lib/theme";

const manrope = Manrope({ subsets: ["latin"], display: "swap", variable: "--font-sans" });

export const metadata = {
  title: "Argus",
  description: "Argus — the watchful guardian: observability & QA for the LiveKit interview agent.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // The boot script sets data-theme before React hydrates.
    <html lang="en" className={manrope.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
