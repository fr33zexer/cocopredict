import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

/**
 * Scans the built CLIENT assets (.next/static) for secrets. It reads the real values from
 * .env.local (run through `--env-file`) and searches for each one, plus well-known secret
 * markers. Only names and counts are printed, never values.
 * Usage: npm run build && npm run bundle:check
 */
const root = path.resolve(__dirname, "..");
const staticDir = path.join(root, ".next", "static");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

let files: string[];
try {
  files = walk(staticDir);
} catch {
  console.error(".next/static not found. Run `npm run build` first.");
  process.exit(2);
}

const contents = files.map((f) => ({ f, text: readFileSync(f, "latin1") }));
const total = contents.reduce((n, c) => n + c.text.length, 0);

type Needle = { label: string; value: string; mustBeAbsent: boolean };
const needles: Needle[] = [];

// Secrets from the environment: must never appear in client assets.
const secretNames = [
  "DATABASE_URL",
  "MIGRATION_DATABASE_URL",
  "TEST_ADMIN_PASSWORD",
  "TEST_ADMIN_EMAIL",
  "ADMIN_USER_IDS",
];
for (const name of secretNames) {
  const v = process.env[name];
  if (v) needles.push({ label: `env ${name} (full value)`, value: v, mustBeAbsent: true });
}
// Pieces of connection strings: password and user parts.
for (const name of ["DATABASE_URL", "MIGRATION_DATABASE_URL"]) {
  const v = process.env[name];
  if (!v) continue;
  const u = new URL(v);
  if (u.password) needles.push({ label: `${name} password part`, value: decodeURIComponent(u.password), mustBeAbsent: true });
  if (u.hostname) needles.push({ label: `${name} pooler host`, value: u.hostname, mustBeAbsent: true });
}
// Admin ids, individually.
for (const id of (process.env.ADMIN_USER_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean)) {
  needles.push({ label: "ADMIN_USER_IDS entry", value: id, mustBeAbsent: true });
}
// Generic markers.
for (const marker of ["postgresql://", "postgres://", "service_role", "sb_secret_", "SUPABASE_SERVICE", "DATABASE_URL", "MIGRATION_DATABASE_URL"]) {
  needles.push({ label: `marker "${marker}"`, value: marker, mustBeAbsent: true });
}

let failed = false;
console.log(`scanned ${files.length} files, ${(total / 1024).toFixed(0)} KiB under .next/static`);
for (const n of needles) {
  const hits = contents.filter((c) => c.text.includes(n.value)).length;
  const ok = hits === 0;
  if (!ok) failed = true;
  console.log(`${ok ? "absent " : "FOUND  "} ${n.label}${ok ? "" : ` in ${hits} file(s)`}`);
}

// Informational: public by design, reported so the reader knows what ships.
for (const name of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"]) {
  const v = process.env[name];
  if (!v) continue;
  const hits = contents.filter((c) => c.text.includes(v)).length;
  console.log(`info    ${name} (public by design) present in ${hits} client file(s)`);
}

if (failed) {
  console.error("bundle:check FAILED: secret material found in client assets.");
  process.exit(1);
}
console.log("bundle:check OK");
