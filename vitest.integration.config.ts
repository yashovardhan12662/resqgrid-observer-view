import path from "node:path";
import { defineConfig } from "vitest/config";

// Integration tests run against the live Lovable Cloud backend as signed-in test accounts.
// They are kept out of `bun run test`; see src/test/integration/README.md for how to run them.
export default defineConfig({
  test: {
    environment: "node",
    globals: true,
    include: ["src/test/integration/**/*.itest.ts"],
    testTimeout: 120_000,
    hookTimeout: 120_000,
    fileParallelism: false,
    sequence: { concurrent: false },
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
});
