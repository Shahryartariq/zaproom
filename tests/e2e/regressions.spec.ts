import { expect, test, type Page } from "@playwright/test";
import { ROOM_ID, mockApi } from "./fixtures";

/** One test for each bug found in the December 2026 audit (ids from AUDIT.md). No LiveKit needed. */

/** Makes getUserMedia fail for some devices, the way browsers do: one bad device fails the whole request. */
async function breakDevices(page: Page, broken: { audio?: string; video?: string }) {
  await page.addInitScript((b) => {
    const real = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    const w = window as unknown as { __asks: number };
    w.__asks = 0;
    navigator.mediaDevices.getUserMedia = async (c?: MediaStreamConstraints) => {
      w.__asks += 1;
      const name = (c?.video && b.video) || (c?.audio && b.audio);
      if (name) throw new DOMException("Simulated device problem", name);
      return real(c);
    };
  }, broken);
}

test.describe("pre-join devices", () => {
  test("F-03: a computer without a camera still joins with its microphone", async ({ page }) => {
    await breakDevices(page, { video: "NotFoundError" });
    await mockApi(page);
    await page.goto(`/r/${ROOM_ID}`);
    await expect(page.getByText("No camera was found. You can still join with your microphone.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Turn microphone off" })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("combobox", { name: "Microphone" })).toBeVisible();
    await expect(page.locator(".preview video")).toHaveCount(0);
  });

  test("F-03: a busy microphone doesn't take the camera away", async ({ page }) => {
    await breakDevices(page, { audio: "NotReadableError" });
    await mockApi(page);
    await page.goto(`/r/${ROOM_ID}`);
    await expect(page.getByText(/Your microphone is busy in another app/)).toBeVisible();
    await expect(page.locator(".preview video")).toBeVisible();
    await expect(page.getByRole("button", { name: "Turn microphone on" })).toHaveAttribute("aria-pressed", "false");
  });

  test("F-04: the preview opens the camera and microphone once", async ({ page }) => {
    await breakDevices(page, {});
    await mockApi(page);
    await page.goto(`/r/${ROOM_ID}`);
    await expect(page.locator(".preview video")).toBeVisible();
    await expect(page.getByRole("combobox", { name: "Camera" })).toBeVisible();
    // Give a second request time to happen.
    await page.waitForTimeout(1000);
    expect(await page.evaluate(() => (window as unknown as { __asks: number }).__asks)).toBe(1);
  });

  test("F-05: the number of people inside keeps up while you get ready", async ({ page }) => {
    await page.clock.install();
    let count = 0;
    await page.route(`**/api/rooms/${ROOM_ID}`, (route) =>
      route.fulfill({ json: { id: ROOM_ID, title: "Standup", topic: "", kind: "text", visibility: "public", count } }),
    );
    await page.goto(`/r/${ROOM_ID}`);
    await expect(page.getByText("Nobody's here yet")).toBeVisible();
    await page.getByLabel("Your name").fill("Nadia");
    count = 2;
    await page.clock.runFor(11_000);
    await expect(page.getByText("2 people inside")).toBeVisible();
    // What you typed is still there.
    await expect(page.getByLabel("Your name")).toHaveValue("Nadia");
  });
});

test.describe("theme", () => {
  test("F-12: Match device follows the device with Settings closed", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.addInitScript(() => localStorage.setItem("zaproom:theme", "system"));
    await page.goto("/privacy");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.waitForLoadState("networkidle");
    await page.emulateMedia({ colorScheme: "light" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#F3F1FB");
  });

  test("F-12: the browser bar matches a saved light theme on load", async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("zaproom:theme", "light"));
    await page.goto("/privacy");
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute("content", "#F3F1FB");
  });
});

test("F-13: name and settings last for the visit when the browser blocks storage", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, "localStorage", {
      get() {
        throw new DOMException("Storage is blocked", "SecurityError");
      },
    });
  });
  await mockApi(page);
  await page.goto("/");
  await page.getByRole("button", { name: "Settings" }).click();
  await page.getByText("Marimba", { exact: true }).click();
  await expect(page.getByRole("radio", { name: "Marimba" })).toBeChecked();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Your name").fill("Private Pat");
  await dialog.getByRole("button", { name: "Save name" }).click();
  await expect(dialog.getByText("Saved.")).toBeVisible();
  await dialog.getByRole("button", { name: "Close settings" }).click();
  await expect(page.locator("form.start-form").getByLabel("Your name")).toHaveValue("Private Pat");
  // Still there on the next page.
  await page.getByRole("link", { name: "Meet a stranger" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Meet a stranger" })).toBeVisible();
  await expect(page.getByLabel("Your name")).toHaveValue("Private Pat");
});

test("F-27: only pages meant for search name a canonical address", async ({ request }) => {
  const canonical = async (path: string) => /<link rel="canonical" href="([^"]+)"/.exec(await (await request.get(path)).text())?.[1];
  expect(await canonical("/")).toMatch(/^http:\/\/localhost:\d+\/?$/);
  expect(await canonical("/chat")).toMatch(/\/chat$/);
  // These used to claim the home page as their canonical address.
  expect(await canonical(`/r/${ROOM_ID}`)).toBeUndefined();
  expect(await canonical("/no-such-page")).toBeUndefined();
  expect(await canonical("/admin/login")).toBeUndefined();
});

test("F-24: the focus ring is still there in high-contrast mode", async ({ page }) => {
  await mockApi(page);
  await page.emulateMedia({ forcedColors: "active" });
  await page.goto("/");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle);
  expect(outline).toBe("solid");
});

test("a phone can open its share sheet for a new room", async ({ page }, info) => {
  test.skip(info.project.name !== "mobile", "Desktops get the copy button only");
  await page.addInitScript(() => {
    navigator.share = async (data) => {
      (window as unknown as { __shared: unknown }).__shared = data;
    };
  });
  await mockApi(page);
  await page.goto(`/r/${ROOM_ID}?new=1`);
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const shared = await page.evaluate(() => (window as unknown as { __shared: { url: string } }).__shared);
  expect(new URL(shared.url).pathname).toBe(`/r/${ROOM_ID}`);
});

test("F-40: a page finishes loading when the visit log refuses a visit", async ({ page, request }, info) => {
  // An address of its own, used up here: the real server has to refuse (a mocked answer doesn't show the bug).
  const headers = { "x-forwarded-for": info.project.name === "mobile" ? "203.0.113.41" : "203.0.113.40" };
  await Promise.all(Array.from({ length: 121 }, () => request.post("/api/t", { headers, data: {} })));
  await page.setExtraHTTPHeaders(headers);
  const refused = page.waitForResponse((r) => r.url().endsWith("/api/t") && r.status() === 429);
  await page.goto("/privacy");
  await refused;
  await page.waitForLoadState("networkidle", { timeout: 8000 });
});

test("F-41: what you type before the page's scripts arrive is kept", async ({ page }) => {
  await mockApi(page);
  // A slow connection: the page is on screen, its scripts aren't.
  let arrive = () => {};
  const scripts = new Promise<void>((done) => (arrive = done));
  await page.route("**/_next/static/**/*.js*", async (route) => {
    await scripts;
    await route.continue();
  });
  await page.goto("/", { waitUntil: "commit" });
  const form = page.locator("form.start-form");
  await form.getByLabel("Your name").fill("Sherry");
  await form.locator("label[for$='-sky']").click();
  await form.getByLabel("Room name").fill("Book club");
  await form.getByLabel("Topic (optional)").fill("Dune");
  await form.getByText("Link only", { exact: true }).click();
  await form.getByText("Text", { exact: true }).click();
  arrive();
  const request = page.waitForRequest((r) => r.url().endsWith("/api/rooms") && r.method() === "POST", { timeout: 15_000 });
  await form.getByRole("button", { name: "Start room" }).click();
  expect((await request).postDataJSON()).toEqual({ title: "Book club", topic: "Dune", visibility: "private", kind: "text" });
  const saved = await page.evaluate(() => localStorage.getItem("zaproom:profile"));
  expect(JSON.parse(saved ?? "null")).toEqual({ name: "Sherry", color: "sky" });
});
