import type { Metadata } from "next";
import { Mona_Sans } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";
import { VisitTracker } from "./visit-tracker";

// Variable width axis: the CSS narrows every letter with font-stretch.
const mona = Mona_Sans({
  subsets: ["latin"],
  axes: ["wdth"],
  fallback: ["system-ui", "sans-serif"],
});

export const metadata: Metadata = { title: "InsurTech" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="it">
      <body className={mona.className}>
        {children}
        <VisitTracker />
      </body>
    </html>
  );
}
