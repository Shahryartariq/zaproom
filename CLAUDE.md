# Zaproom

Video, voice and text chat in the browser with no sign-up: rooms, a global chat, private messages and random 1-to-1 chat. Live: https://zaproom.vercel.app

## Stack

Next.js 16 (App Router), React 19, TypeScript, LiveKit (WebRTC), Postgres, Vitest, Playwright.

Package manager: pnpm. Do not use npm or yarn, and do not commit a `package-lock.json`. Node.js: >=22 (see `package.json`).

## Commands

- `pnpm dev`: start the dev server
- `pnpm build`: production build
- `pnpm lint`: lint
- `pnpm typecheck`: type-check
- `pnpm test`: unit tests
- `pnpm e2e`: browser tests (Playwright)

Other scripts are in `package.json`.

## Rules

- Never commit to `main`. Work on a branch and open a pull request.
- Before opening a pull request, run `pnpm lint`, `pnpm typecheck` and `pnpm test`. CI runs on every pull request.
- Write commit messages and pull request titles as one plain sentence that says what changed.
- Never commit secrets or `.env` files. A new environment variable also goes in `.env.example`, with no real value.
- This is Next.js 16. Read the matching guide in `node_modules/next/dist/docs/` before writing Next.js code; do not rely on older Next.js habits.
- Request middleware lives in `src/proxy.ts` (the Next.js 16 name for `middleware.ts`). Do not add a `middleware.ts`.
- `AGENTS.md` is written by `next dev` and is gitignored on purpose. Do not commit it.
- `pnpm e2e` runs without LiveKit. `pnpm e2e:call` needs a LiveKit server and its keys. Both test the last `pnpm build`, so build first.
- Fix a bug by first writing a test that fails because of it. Findings and their ids are in `AUDIT.md`.
- Validate with `import * as z from "@/lib/zod"` (the small build of Zod, written as functions). Importing `zod` directly adds about 70 KB to every page.
- Read and write browser storage through `src/lib/storage.ts`, which also works when storage is blocked.
- Admin code reads the database through `withDb` in `src/lib/db.ts`, so a database outage shows a message instead of a crash.
- Add user-visible changes to `CHANGELOG.md`.
- When behaviour or setup changes, update `README.md` in the same pull request.
