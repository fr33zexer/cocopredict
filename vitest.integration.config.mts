import path from "node:path";
import { defineConfig } from "vitest/config";

const root = import.meta.dirname;

// Integration tests talk to the real DEV Supabase project configured in
// .env.local. They never run against production.
try {
  process.loadEnvFile(path.resolve(root, ".env.local"));
} catch {
  // Tests that need the environment fail with an explicit message.
}

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(root, "src"),
      "server-only": path.resolve(root, "tests/stubs/server-only.ts"),
    },
  },
  test: {
    environment: "node",
    include: ["tests/integration/**/*.test.ts"],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});