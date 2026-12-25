"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { Menu, X } from "lucide-react";
import { logoutAction } from "@/app/(site)/masuk/actions";
import { cn } from "@/lib/cn";

export type Account = "guest" | "admin" | "user";

const LINKS: Array<[href: string, label: string]> = [
  ["/", "Beranda"],
  ["/prediksi", "Prediksi"],
  ["/data", "Data"],
  ["/model", "Model"],
  ["/metodologi", "Metodologi"],
];

function AccountBlock({ account, className }: { account: Account; className?: string }) {
  if (account === "guest") return null;
  return (
    <div className={cn("flex items-center gap-3 text-sm", className)}>
      <span className="eyebrow border border-current px-2 py-0.5">
        {account === "admin" ? "Admin" : "Bukan admin"}
      </span>
      <form action={logoutAction}>
        <button type="submit" className="min-h-11 font-semibold underline-offset-4 hover:underline">Keluar</button>
      </form>
    </div>
  );
}

/** Transparent over the home hero, solid ivory with a rule once the page scrolls or the menu opens. */
export function Navbar({ account }: { account: Account }) {
  const pathname = usePathname();
  const [scrolled, setScrolled] = useState(false);
  // The menu is open for one path only, so following a link closes it.
  const [openAt, setOpenAt] = useState<string | null>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const open = openAt === pathname;
  const overlay = pathname === "/" && !scrolled && !open;
  const links: Array<[string, string]> = account === "admin" ? [...LINKS, ["/riwayat", "Riwayat"]] : LINKS;
  const isCurrent = (href: string) => (href === "/" ? pathname === "/" : pathname.startsWith(href));

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape" && open) {
      setOpenAt(null);
      toggle.current?.focus();
    }
  }

  return (
    <header onKeyDown={onKeyDown} data-overlay={overlay}
      className={cn(
        "fixed inset-x-0 top-0 z-40 border-b transition-colors",
        overlay ? "on-dark border-ivory/25 bg-transparent text-ivory" : "border-forest/15 bg-ivory text-forest",
      )}>
      <div className="mx-auto flex h-18 max-w-7xl items-center justify-between gap-4 px-5 sm:px-8">
        <Link href="/" className="font-display text-3xl font-semibold leading-none">CocoPredict</Link>

        <nav aria-label="Utama" className="hidden lg:block">
          <ul className="flex items-center gap-6 text-sm">
            {links.map(([href, label]) => (
              <li key={href}>
                <Link href={href} aria-current={isCurrent(href) ? "page" : undefined}
                  className="inline-block border-b border-transparent py-2 hover:border-current aria-[current=page]:border-current aria-[current=page]:font-semibold">
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div className="flex items-center gap-3">
          <AccountBlock account={account} className="hidden lg:flex" />
          <Link href="/prediksi"
            className={cn(
              "hidden min-h-11 items-center gap-3 px-5 text-sm font-semibold sm:inline-flex",
              overlay ? "bg-ivory text-forest hover:bg-paper" : "bg-forest text-ivory hover:bg-forest/90",
            )}>
            Coba prediksi <span aria-hidden="true">→</span>
          </Link>
          <button ref={toggle} type="button" aria-expanded={open} aria-controls="menu-utama"
            aria-label={open ? "Tutup menu" : "Buka menu"}
            onClick={() => setOpenAt(open ? null : pathname)}
            className="inline-flex size-11 items-center justify-center border border-current lg:hidden">
            {open ? <X aria-hidden="true" className="size-5" /> : <Menu aria-hidden="true" className="size-5" />}
          </button>
        </div>
      </div>

      <div id="menu-utama" hidden={!open}
        className="max-h-[calc(100dvh-4.5rem)] overflow-y-auto border-t border-forest/15 bg-ivory px-5 pb-6 sm:px-8 lg:hidden">
        <nav aria-label="Menu">
          <ul className="divide-y divide-forest/15">
            {links.map(([href, label]) => (
              <li key={href}>
                <Link href={href} aria-current={isCurrent(href) ? "page" : undefined} onClick={() => setOpenAt(null)}
                  className="block py-3.5 font-display text-2xl aria-[current=page]:italic">
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <Link href="/prediksi" onClick={() => setOpenAt(null)}
          className="mt-4 flex min-h-11 items-center justify-center bg-forest px-5 text-sm font-semibold text-ivory sm:hidden">
          Coba prediksi
        </Link>
        <AccountBlock account={account} className="mt-4 justify-between" />
      </div>
    </header>
  );
}
