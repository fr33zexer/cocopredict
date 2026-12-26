import type { Metadata } from "next";
import { Cormorant_Garamond, DM_Sans } from "next/font/google";
import "./globals.css";

const body = DM_Sans({
  variable: "--font-dm-sans",
  subsets: ["latin"],
  display: "swap",
});

const display = Cormorant_Garamond({
  variable: "--font-cormorant",
  subsets: ["latin"],
  style: ["normal", "italic"],
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "CocoPredict · Perkiraan hasil kelapa",
    template: "%s · CocoPredict",
  },
  description:
    "Perkiraan hasil kelapa dari umur pohon dan luas lahan dengan regresi linear, berbasis data penelitian petani kelapa di Aceh Barat Daya.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id" className={`${body.variable} ${display.variable}`} data-scroll-behavior="smooth">
      <body className="antialiased">{children}</body>
    </html>
  );
}
