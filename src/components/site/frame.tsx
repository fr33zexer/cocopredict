import type { ReactNode } from "react";
import { getViewer } from "@/server/auth/viewer";
import { Navbar, type Account } from "./navbar";

/** Skip link, navbar, main area and footer. */
export async function SiteFrame({ children, footer }: { children: ReactNode; footer: (guest: boolean) => ReactNode }) {
  const viewer = await getViewer();
  const account: Account = viewer.kind === "guest" ? "guest" : viewer.isAdmin ? "admin" : "user";
  return (
    <div className="flex min-h-screen flex-col">
      <a href="#konten"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:bg-forest focus:px-4 focus:py-3 focus:text-sm focus:font-semibold focus:text-ivory">
        Lompat ke konten
      </a>
      <Navbar account={account} />
      {/* pt-18 clears the fixed navbar; the home hero pulls itself back up under it. */}
      <main id="konten" tabIndex={-1} className="flex-1 pt-18 focus:outline-none">{children}</main>
      {footer(account === "guest")}
    </div>
  );
}
