import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    fileParallelism: false,
    testTimeout: 90000,
    hookTimeout: 90000,
  },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
      "@frontend": path.resolve(import.meta.dirname, "./frontend"),
      "@backend": path.resolve(import.meta.dirname, "./backend"),
      "@shared": path.resolve(import.meta.dirname, "./shared"),
    },
  },
});
