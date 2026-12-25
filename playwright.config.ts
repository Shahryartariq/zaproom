import { defineConfig, devices } from "@playwright/test";
import { E2E_ADMIN_PASSWORD } from "./tests/e2e/admin-password";

const PORT = Number(process.env.PORT ?? 3100);

// Fake camera and mic so calls can run headless.
const media = ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"];
// PW_CHROME=1 uses the installed Google Chrome instead of Playwright's download.
const browser = process.env.PW_CHROME === "1" ? { channel: "chrome" as const } : {};

/** Tests that need a real LiveKit server. Everything else runs without one. */
const CALL_TESTS = ["**/call.spec.ts", "**/chat.spec.ts", "**/moderation.spec.ts", "**/live-regressions.spec.ts"];
const SCREENSHOTS = "**/screenshots.spec.ts";

/** `calls`: the tests that meet in real rooms (playwright.calls.config.ts). */
export function testConfig(calls: boolean) {
  return defineConfig({
    testDir: "tests/e2e",
    ...(calls ? { testMatch: process.env.SCREENSHOTS === "1" ? SCREENSHOTS : CALL_TESTS } : { testIgnore: [...CALL_TESTS, SCREENSHOTS] }),
    timeout: calls ? 90_000 : 30_000,
    fullyParallel: !calls,
    // Real calls encode and decode several videos at once, and people from two tests would
    // meet in the global chat and the stranger line. One at a time keeps them apart.
    ...(calls ? { workers: 1 } : {}),
    retries: process.env.CI ? 1 : 0,
    reporter: process.env.CI ? [["github"], ["list"]] : "list",
    use: {
      baseURL: `http://localhost:${PORT}`,
      trace: "retain-on-failure",
      permissions: ["camera", "microphone"],
      launchOptions: { args: media },
    },
    projects: [
      { name: "desktop", use: { ...devices["Desktop Chrome"], ...browser } },
      ...(calls ? [] : [{ name: "mobile", use: { ...devices["Pixel 7"], ...browser } }]),
    ],
    webServer: {
      command: `pnpm start --port ${PORT}`,
      url: `http://localhost:${PORT}`,
      // Off by default: if something else already answers on this port, say so instead of
      // testing it. PW_REUSE=1 tests a server you started yourself.
      reuseExistingServer: process.env.PW_REUSE === "1",
      env: {
        SITE_URL: `http://localhost:${PORT}`,
        // The admin tests need a database; without E2E_DATABASE_URL they're skipped.
        DATABASE_URL: process.env.E2E_DATABASE_URL ?? "",
        ADMIN_PASSWORD: E2E_ADMIN_PASSWORD,
        ...(calls ? {} : { LIVEKIT_URL: "", LIVEKIT_API_KEY: "", LIVEKIT_API_SECRET: "" }),
      },
    },
  });
}

export default testConfig(false);
