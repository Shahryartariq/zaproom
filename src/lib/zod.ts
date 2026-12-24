// The small build of Zod: same checks, written as functions, so pages only load the parts
// they use. The full build was a third of every page's JavaScript.
import * as z from "zod/mini";

// Zod 4 tests whether it may compile validators with `new Function`. Under our CSP
// that test is blocked and shows up as a policy violation on every page, so turn it off.
z.config({ jitless: true });

export { z };
