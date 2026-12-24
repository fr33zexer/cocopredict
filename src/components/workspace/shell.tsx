import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { LogOut, Menu } from "lucide-react";
import { logoutAction } from "@/app/login/actions";
import { getViewer, type Viewer } from "@/server/auth/viewer";
import { StatusChip } from "@/components/ui/status-chip";
import { ContextBar } from "./context-bar";
import { NavLinks, type NavItem } from "./nav-links";

function navItems(viewer: Viewer): NavItem[] {
  const items: NavItem[] = [
    { href: "/app", label: "Ringkasan" },
    { href: "/app/predict", label: "Prediksi" },
    { href: "/app/models", label: "Studio Model" },
    { href: "/app/data", label: "Data" },
    { href: "/app/methodology", label: "Metodologi" },
  ];
  if (viewer.kind === "user" && viewer.isAdmin) items.push({ href: "/app/history", label: "Riwayat" });
  return items;
}

function AuthBlock({ viewer }: { viewer: Viewer }) {
  if (viewer.kind === "guest") {
    return (
      <div className="space-y-2">
        <p className="text-xs text-muted">Mode pengunjung: baca data dan coba prediksi.</p>
        <Link href="/login" className="block rounded-md px-3 py-2 text-sm font-semibold text-forest ring-1 ring-forest/30 hover:bg-ivory">
          Masuk admin
        </Link>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {viewer.isAdmin ? (
        <StatusChip tone="active" label="Admin" />
      ) : (
        <StatusChip tone="neutral" label="Akun non-admin (hanya baca)" />
      )}
      <form action={logoutAction}>
        <button
          type="submit"
          className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-sm font-semibold text-forest ring-1 ring-forest/30 hover:bg-ivory"
        >
          <LogOut aria-hidden="true" className="size-4" />
          Keluar
        </button>
      </form>
    </div>
  );
}

export async function WorkspaceShell({ children }: { children: ReactNode }) {
  const viewer = await getViewer();
  const items = navItems(viewer);

  return (
    <div className="min-h-screen md:grid md:grid-cols-[232px_1fr]">
      {/* Mobile top bar */}
      <header className="border-b border-sage/60 bg-ivory md:hidden">
        <div className="flex items-center justify-between px-4 py-3">
          <Link href="/" className="font-display text-xl text-forest">
            CocoPredict
          </Link>
        </div>
        <details className="border-t border-sage/60 px-4 py-2">
          <summary className="flex cursor-pointer list-none items-center gap-2 py-1 text-sm font-semibold text-forest">
            <Menu aria-hidden="true" className="size-4" /> Menu
          </summary>
          <nav aria-label="Navigasi workspace" className="py-2">
            <NavLinks items={items} />
            <div className="mt-3">
              <AuthBlock viewer={viewer} />
            </div>
          </nav>
        </details>
      </header>

      {/* Desktop rail */}
      <aside className="hidden border-r border-sage/60 bg-ivory md:flex md:min-h-screen md:flex-col md:justify-between md:px-4 md:py-6">
        <div>
          <Link href="/" className="block px-3 font-display text-2xl text-forest">
            CocoPredict
          </Link>
          <nav aria-label="Navigasi workspace" className="mt-8">
            <NavLinks items={items} />
          </nav>
        </div>
        <AuthBlock viewer={viewer} />
      </aside>

      <div className="min-w-0">
        <Suspense fallback={<div className="h-12 border-b border-sage/60 bg-white/70" aria-hidden="true" />}>
          <ContextBar />
        </Suspense>
        <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">{children}</main>
      </div>
    </div>
  );
}
