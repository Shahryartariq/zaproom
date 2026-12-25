import { testConfig } from "./playwright.config";

/** Real calls and chats: `pnpm e2e:call`, with a LiveKit server and its LIVEKIT_* variables. */
export default testConfig(true);
