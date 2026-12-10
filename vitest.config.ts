import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import path from "node:path";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    include: ["src/**/*.{test,spec}.{ts,tsx}"],
    // Coverage is measured on the rule and calculation modules, which run offline.
    // Screens and database-backed tool handlers are covered by the integration and browser checks.
    coverage: {
      provider: "v8",
      reporter: ["text"],
      reportsDirectory: "node_modules/.vitest-coverage",
      include: [
        "src/lib/resq/*.ts",
        "src/lib/resq/agents/definitions.ts",
        "src/lib/resq/tools/{registry,log-output,types}.ts",
        "src/lib/oauth-return-path.ts",
      ],
      exclude: ["src/lib/resq/{data,read,head,resq.functions}.ts"],
      // Floors sit just under the measured figures; raise them as coverage grows, never lower them.
      thresholds: { statements: 93, branches: 85, functions: 95, lines: 94 },
    },
  },
  resolve: {
    alias: { "@": path.resolve(__dirname, "./src") },
  },
});
