import type { Metadata, Viewport } from "next";
import { Manrope } from "next/font/google";
import "./globals.css";

// Manrope covers Cyrillic, since the conversations shown here are often in Russian.
const manrope = Manrope({ variable: "--font-manrope", subsets: ["latin", "cyrillic"] });

export const metadata: Metadata = {
  title: { default: "Relationship OS", template: "%s · Relationship OS" },
  description: "See how a relationship has developed over time, from your own conversation history.",
};

export const viewport: Viewport = { themeColor: "#0d0e12" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${manrope.variable} h-full`}>
      <body className="min-h-full">{children}</body>
    </html>
  );
}
