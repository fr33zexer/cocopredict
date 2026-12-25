import { randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import postgres from "postgres";
import { connectWithRetry } from "../src/lib/pg-connect";

/**
 * One-time setup of the least-privilege runtime login role (app_runtime).
 *  - Generates a random password and sets it with ALTER ROLE (through the migration
 *    connection). The password is never printed.
 *  - Rewrites DATABASE_URL in .env.local to use app_runtime on the transaction pooler.
 * Run after `npm run db:migrate`. Re-running is a no-op unless --rotate is given.
 * For another project (production) load and rewrite its own file, for example:
 *   npx tsx --env-file=.env.prod scripts/provision-runtime-role.ts --write=.env.prod
 */
const envName = process.argv.find((a) => a.startsWith("--write="))?.slice("--write=".length) || ".env.local";
const envPath = path.resolve(__dirname, "..", envName);
const migUrl = process.env.MIGRATION_DATABASE_URL;
const curUrl = process.env.DATABASE_URL;
if (!migUrl || !curUrl) {
  console.error("MIGRATION_DATABASE_URL and DATABASE_URL must be set (see .env.example).");
  process.exit(1);
}
const rotate = process.argv.includes("--rotate");

/** Supabase pooler users are "<role>.<project ref>". */
const projectRef = (url: string) => decodeURIComponent(new URL(url).username).split(".")[1];

/** Never write one project's connection string into the env file of another. */
function assertSameProject(ref: string) {
  const current = readFileSync(envPath, "utf8").match(/^DATABASE_URL=(\S+)/m)?.[1];
  if (current && URL.canParse(current) && projectRef(current) && projectRef(current) !== ref) {
    throw new Error(`${envName} points to a different Supabase project. Pass --write=<that project's env file>.`);
  }
}

async function canLogin(url: string): Promise<boolean> {
  const sql = postgres(url, { max: 1, ssl: "require", prepare: false, connect_timeout: 15 });
  try {
    const [r] = await sql`select current_user as u`;
    return r?.u === "app_runtime";
  } catch {
    return false;
  } finally {
    await sql.end({ timeout: 2 });
  }
}

async function main() {
  if (!rotate && new URL(curUrl!).username.startsWith("app_runtime.") && (await canLogin(curUrl!))) {
    console.log("app_runtime already provisioned and DATABASE_URL works (use --rotate to change the password).");
    return;
  }

  const mig = new URL(migUrl!);
  const ref = projectRef(mig.href);
  if (!ref) throw new Error("Cannot derive the project ref from MIGRATION_DATABASE_URL.");
  assertSameProject(ref); // before the password changes

  const password = randomBytes(24).toString("hex"); // hex only: safe as a SQL literal and in a URL
  const admin = await connectWithRetry(migUrl!);
  try {
    const [role] = await admin`select 1 as ok from pg_roles where rolname = 'app_runtime'`;
    if (!role) throw new Error("Role app_runtime does not exist. Run `npm run db:migrate` first.");
    await admin.unsafe(`alter role app_runtime with login password '${password}'`);
  } finally {
    await admin.end({ timeout: 5 });
  }

  const runtime = new URL(curUrl!);
  runtime.username = `app_runtime.${ref}`;
  runtime.password = password;
  runtime.port = "6543"; // transaction pooler

  const text = readFileSync(envPath, "utf8");
  const next = text.replace(/^DATABASE_URL=.*$/m, `DATABASE_URL=${runtime.toString()}`);
  if (next === text) throw new Error(`DATABASE_URL line not found in ${envName}.`);
  writeFileSync(envPath, next, "utf8");
  console.log(`app_runtime password set and DATABASE_URL in ${envName} updated (value not shown).`);
}

main().catch((e) => {
  console.error(`ERROR: ${(e as Error).message}`);
  process.exit(1);
});
