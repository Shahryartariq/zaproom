// The small build of Zod: same checks, written as functions, so pages only load the parts
// they use. The full build was a third of every page's JavaScript.
// Import it with `import * as z from "@/lib/zod"`. Exporting one `z` object instead would
// put the whole library, translations included, back into every page.
import { config } from "zod/mini";

export * from "zod/mini";

// Zod 4 tests whether it may compile validators with `new Function`. Under our CSP
// that test is blocked and shows up as a policy violation on every page, so turn it off.
config({ jitless: true });
