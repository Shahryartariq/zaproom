import { expect, test, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";

/**
 * One test for each bug from the December 2026 audit (ids from AUDIT.md) that only shows
 * up in a real room. Run with `pnpm e2e:call` and the LIVEKIT_* variables set.
 */
test.describe.configure({ retries: 0 });

// People left behind by a failed test would still be in the chat for the next one.
test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((c) => c.close()));
});

async function person(browser: Browser, name: string, options: BrowserContextOptions = {}, init?: () => void): Promise<Page> {
  const ctx = await browser.newContext({ permissions: ["camera", "microphone"], ...options });
  await ctx.addInitScript((n) => {
    localStorage.setItem("zaproom:profile", JSON.stringify({ name: n, color: "mint" }));
    // Counts notification tones.
    const w = window as unknown as { __tones: number };
    w.__tones = 0;
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...args: Parameters<typeof start>) {
      w.__tones += 1;
      return start.apply(this, args);
    };
  }, name);
  if (init) await ctx.addInitScript(init);
  return ctx.newPage();
}

const composer = (p: Page) => p.getByLabel("Message", { exact: true });
const tones = (p: Page) => p.evaluate(() => (window as unknown as { __tones: number }).__tones);
/** A row in the conversation list, by its exact title. */
const convo = (p: Page, title: string) => p.locator(".convo-item").filter({ has: p.getByText(title, { exact: true }) });

async function openChat(p: Page) {
  await p.goto("/chat");
  await expect(p.locator(".chat-app")).toBeVisible({ timeout: 20_000 });
}

async function say(p: Page, text: string) {
  await composer(p).fill(text);
  await composer(p).press("Enter");
}

async function startRoom(p: Page, title: string, kind: "Video" | "Voice" | "Text" = "Video"): Promise<string> {
  await p.goto("/");
  const form = p.locator("form.start-form");
  await form.getByLabel("Room name").fill(title);
  await form.getByText(kind, { exact: true }).click();
  await form.getByRole("button", { name: "Start room" }).click();
  await expect(p.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 15_000 });
  return new URL(p.url()).pathname;
}

async function joinCall(p: Page, path?: string) {
  if (path) await p.goto(path);
  await p.getByRole("button", { name: "Join room" }).click();
  await expect(p.locator(".call")).toBeVisible({ timeout: 20_000 });
}

test("F-01: the 'Tap to hear the room' button can be tapped", async ({ browser }) => {
  // A browser that refuses to play sound until the person taps.
  const listener = await person(browser, "Lena", {}, () => {
    const w = window as unknown as { __allowSound?: boolean };
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (this instanceof HTMLAudioElement && !w.__allowSound) return Promise.reject(new DOMException("play() needs a tap", "NotAllowedError"));
      return play.call(this);
    };
    document.addEventListener("click", (e) => {
      if ((e.target as HTMLElement).textContent?.includes("Tap to hear")) w.__allowSound = true;
    }, true);
  });
  const talker = await person(browser, "Theo");
  const path = await startRoom(talker, "Sound check", "Voice");
  await joinCall(talker);
  await joinCall(listener, path);
  const tap = listener.getByRole("button", { name: "Tap to hear the room" });
  await expect(tap).toBeVisible({ timeout: 20_000 });
  await tap.click({ timeout: 5000 });
  await expect(tap).toBeHidden();
  await listener.context().close();
  await talker.context().close();
});

test("F-02: a blocked microphone doesn't end the call", async ({ browser }) => {
  const block = () => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("Permission denied", "NotAllowedError"));
  };
  const quiet = await person(browser, "Quinn", {}, block);
  const other = await person(browser, "Omar");
  for (const p of [quiet, other]) {
    await p.goto("/strangers");
    await p.getByRole("button", { name: "Start matching" }).click();
  }
  await expect(quiet.locator(".tile", { hasText: "Omar" })).toBeVisible({ timeout: 30_000 });
  await expect(other.locator(".tile", { hasText: "Quinn" })).toBeVisible({ timeout: 30_000 });
  // Still talking a few seconds later, and Quinn can type.
  await quiet.waitForTimeout(3000);
  await expect(quiet.locator(".call")).toBeVisible();
  await quiet.getByRole("button", { name: /^Chat/ }).click();
  await say(quiet, "my mic is blocked");
  await other.getByRole("button", { name: /^Chat/ }).click();
  await expect(other.locator(".messages")).toContainText("my mic is blocked");
  await quiet.context().close();
  await other.context().close();
});

test("F-06, F-07: a private draft stays private, and deleting saved chats sticks", async ({ browser }) => {
  const ada = await person(browser, "Ada");
  const bo = await person(browser, "Bo");
  await openChat(ada);
  await openChat(bo);
  await ada.getByRole("button", { name: "Message Bo" }).click({ timeout: 20_000 });
  await say(ada, "first private line");
  await expect(convo(bo, "Ada")).toBeVisible();

  // Half-typed for Bo only.
  await composer(ada).fill("the surprise is on Friday");
  await convo(ada, "Global chat").click();
  await expect(composer(ada)).toHaveValue("");
  await composer(ada).fill("hello all");
  await convo(ada, "Bo").click();
  await expect(composer(ada)).toHaveValue("the surprise is on Friday");
  await convo(ada, "Global chat").click();
  await expect(composer(ada)).toHaveValue("hello all");

  // Deleting saved chats while the chat is open.
  await ada.getByRole("button", { name: "Settings" }).click();
  await ada.getByRole("button", { name: "Delete saved chats on this device" }).click();
  await ada.getByRole("button", { name: "Close settings" }).click();
  await expect(convo(ada, "Bo")).toHaveCount(0);
  await say(bo, "a group message after the delete");
  await expect(ada.locator(".chat-messages")).toContainText("a group message after the delete");
  await ada.waitForTimeout(800);
  await ada.reload();
  await expect(ada.locator(".chat-app")).toBeVisible({ timeout: 20_000 });
  await expect(ada.getByRole("button", { name: "Message Bo" })).toBeVisible({ timeout: 20_000 });
  await expect(convo(ada, "Bo")).toHaveCount(0);
  await ada.context().close();
  await bo.context().close();
});

test("F-08: on a phone, messages behind the chat list count as unread", async ({ browser }) => {
  const phone = await person(browser, "Pia", { viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  const desk = await person(browser, "Dov");
  await openChat(phone);
  await openChat(desk);
  await desk.getByRole("button", { name: "Message Pia" }).click({ timeout: 20_000 });
  await say(desk, "hi Pia");
  await convo(phone, "Dov").click({ timeout: 10_000 });
  await expect(desk.locator(".ticks").last()).toHaveAttribute("aria-label", "Seen", { timeout: 10_000 });

  // Pia goes back to the list: she no longer sees the conversation.
  await phone.getByRole("button", { name: "Back to chats" }).click();
  const before = await tones(phone);
  await say(desk, "are you still there?");
  await expect(convo(phone, "Dov").locator(".unread")).toHaveText("1");
  await expect.poll(() => tones(phone)).toBeGreaterThan(before);
  await expect(desk.locator(".ticks").last()).toHaveAttribute("aria-label", "Sent");
  await convo(phone, "Dov").click();
  await expect(desk.locator(".ticks").last()).toHaveAttribute("aria-label", "Seen", { timeout: 10_000 });
  await phone.context().close();
  await desk.context().close();
});

test("F-09: the search for a stranger stops when the server refuses it", async ({ browser }) => {
  const page = await person(browser, "Remy");
  let polls = 0;
  await page.route("**/api/strangers/match", (r) => {
    polls += 1;
    return r.fulfill({ status: 403, json: { error: "You can't join right now. Try again later." } });
  });
  await page.goto("/strangers");
  await page.getByRole("button", { name: "Start matching" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "You can't join right now" })).toBeVisible({ timeout: 20_000 });
  const after = polls;
  await page.waitForTimeout(2500);
  expect(polls).toBe(after);
  await page.context().close();
});

test("F-10, F-11: two shared screens are both shown, and call chat follows the same rules as text chat", async ({ browser }) => {
  // A drawn picture instead of a real screen, so this runs headless.
  const share = () => {
    navigator.mediaDevices.getDisplayMedia = async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 360;
      const ctx = canvas.getContext("2d")!;
      setInterval(() => {
        ctx.fillStyle = `hsl(${Date.now() % 360} 60% 50%)`;
        ctx.fillRect(0, 0, 640, 360);
      }, 200);
      return canvas.captureStream(5);
    };
    localStorage.setItem("zaproom:settings", JSON.stringify({ enterToSend: false }));
  };
  const ivy = await person(browser, "Ivy", {}, share);
  const jon = await person(browser, "Jon", {}, share);
  const path = await startRoom(ivy, "Two screens", "Voice");
  await joinCall(ivy);
  await joinCall(jon, path);
  await ivy.getByRole("button", { name: "Share your screen" }).click();
  await expect(jon.locator(".tile.screen")).toHaveCount(1, { timeout: 20_000 });
  await jon.getByRole("button", { name: "Share your screen" }).click();
  await expect(ivy.locator(".tile.screen")).toHaveCount(2, { timeout: 20_000 });
  for (const tile of await ivy.locator(".tile.screen").all()) await expect(tile).toBeInViewport();

  // Enter adds a line when "Press Enter to send" is off, and the box grows with it.
  await ivy.getByRole("button", { name: "Chat" }).click();
  const box = composer(ivy);
  await box.click();
  const small = (await box.boundingBox())!.height;
  await box.pressSequentially("one");
  await box.press("Enter");
  await box.pressSequentially("two");
  await expect(box).toHaveValue("one\ntwo");
  expect((await box.boundingBox())!.height).toBeGreaterThan(small);

  // The draft survives a look at the people list.
  await ivy.getByRole("tab", { name: /People/ }).click();
  await ivy.getByRole("tab", { name: "Chat" }).click();
  await expect(composer(ivy)).toHaveValue("one\ntwo");
  await composer(ivy).press("Control+Enter");
  await expect(ivy.locator(".messages")).toContainText("two");
  await expect(composer(ivy)).toHaveValue("");

  // Sending faster than the others will accept says so instead of losing messages quietly.
  for (let i = 0; i < 7; i++) {
    await composer(ivy).fill(`quick ${i}`);
    await composer(ivy).press("Control+Enter");
    await expect(composer(ivy).or(ivy.getByRole("alert").filter({ hasText: "very fast" })).first()).toBeVisible();
  }
  await expect(ivy.getByRole("alert").filter({ hasText: "very fast" })).toBeVisible();
  await ivy.context().close();
  await jon.context().close();
});

test("F-22: a full room on a phone scrolls instead of stacking tiles over each other", async ({ browser }) => {
  const page = await person(browser, "Gia", { viewport: { width: 390, height: 640 }, hasTouch: true, isMobile: true });
  await startRoom(page, "Full house", "Voice");
  await joinCall(page);
  await expect(page.locator(".tile")).toHaveCount(1);
  // A full room of 12, from copies of one tile.
  const box = await page.evaluate(() => {
    const grid = document.querySelector<HTMLElement>(".grid")!;
    grid.dataset.count = "6";
    grid.dataset.many = "true";
    for (let i = 0; i < 11; i++) grid.append(grid.firstElementChild!.cloneNode(true));
    const tiles = [...grid.children].map((t) => t.getBoundingClientRect());
    return {
      // Rows must not run into each other: each tile starts below the one above it.
      overlaps: tiles.filter((t) => tiles.some((o) => o.left === t.left && o.top < t.top && o.bottom > t.top)).length,
      grid: grid.getBoundingClientRect().bottom,
      controls: document.querySelector(".controls")!.getBoundingClientRect().top,
      scrolls: grid.scrollHeight > grid.clientHeight && getComputedStyle(grid).overflowY === "auto",
    };
  });
  expect(box.grid).toBeLessThanOrEqual(box.controls);
  expect(box.overlaps).toBe(0);
  expect(box.scrolls).toBe(true);
  await page.context().close();
});

test("F-39: a message sent the moment someone joins still arrives", async ({ browser }) => {
  const nia = await person(browser, "Nia");
  const omar = await person(browser, "Omar");
  await openChat(nia);
  await openChat(omar);
  await say(omar, "hello everyone");
  await omar.getByRole("button", { name: "Message Nia" }).click();
  await say(omar, "hi Nia");
  // Both were lost before: Omar's messages got there ahead of the news that Omar had joined.
  await expect(nia.getByLabel("Messages").getByText("hello everyone")).toBeVisible({ timeout: 10_000 });
  await convo(nia, "Omar").click();
  await expect(nia.getByLabel("Messages").getByText("hi Nia")).toBeVisible();
});
