import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Windows (#291): a shell opened in "c:\..." starts the runner from a lowercase drive while Vite resolves "vitest" to "C:\...", so the
// tests get a second copy of Vitest and every file fails with "failed to find the current suite". Spell it the way the runner was started.
const drive = process.platform === "win32" ? process.argv[1]?.match(/^[a-z]:/i)?.[0] : undefined;
const vitestOnRunnerDrive = drive ? [{ find: /^vitest$/, replacement: drive + fileURLToPath(import.meta.resolve("vitest")).slice(2) }] : [];

export default defineConfig({
  // OpenNext's worker exists only after its build: worker.mjs's tests get a stand-in (src/test/open-next-worker.ts).
  resolve: { alias: [...vitestOnRunnerDrive, { find: "@", replacement: fileURLToPath(new URL("./src", import.meta.url)) }, { find: /^\.\/\.open-next\/worker\.js$/, replacement: fileURLToPath(new URL("./src/test/open-next-worker.ts", import.meta.url)) }] },
  // The deploy job sets APP_ENV=demo for every step, which hands the modules to the demo cookie: tests start from no build setting and
  // stub one when they need it, so they pass the same in CI, the deploy and on a laptop.
  test: { environment: "node", include: ["src/**/*.test.ts"], setupFiles: ["./vitest.setup.ts"], env: { APP_ENV: "", NEXT_PUBLIC_ACCESS_ENABLED: "", SIGN_IN: "", E2E_SIGN_IN: "" } },
});
