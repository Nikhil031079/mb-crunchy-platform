// ============================================================================
// MB CRUNCHY - Phase 1 analytics activation: shared scope predicates.
//
// Phase 1 wires the existing dormant analytics pipeline (view / search /
// add_to_cart client events, server-side order-level purchase recording with
// idempotency + cron recovery, and first-touch UTM attribution persisted
// through checkout). The change is deliberately additive and bounded:
//
//   * content-bounded (server authority / byte-frozen): convex/orders.ts,
//     convex/schema.ts, src/pages/customer/CheckoutPage.tsx, src/stores/cart.ts
//   * membership-only: convex/analytics.ts, convex/crons.ts, src/main.tsx,
//     src/pages/customer/{ProductPage,SearchPage}.tsx, src/utils/analytics.ts
//
// Suite scope blocks that pin these files as "untouched / protected" use these
// predicates so the approved, diff-bounded change passes while ANY other edit
// still fails. An empty diff always passes (callers OR with an untouched-file
// condition); a non-empty diff must consist solely of the sanctioned lines.
//
// Plain-Node convention (no test runner installed).
// ============================================================================

import { execSync } from "node:child_process";

/** Tracked files the Phase 1 change is permitted to modify. */
export const PHASE1_TRACKED_FILES = new Set([
  "convex/analytics.ts",
  "convex/crons.ts",
  "convex/orders.ts",
  "convex/schema.ts",
  "src/main.tsx",
  "src/pages/customer/CheckoutPage.tsx",
  "src/pages/customer/ProductPage.tsx",
  "src/pages/customer/SearchPage.tsx",
  "src/stores/cart.ts",
]);

/** New Phase 1 files (untracked while in flight). */
export const PHASE1_NEW_FILES = new Set(["src/utils/analytics.ts"]);

/** Convex files the Phase 1 change is permitted to modify. */
export const PHASE1_CONVEX_FILES = new Set([
  "convex/analytics.ts",
  "convex/crons.ts",
  "convex/orders.ts",
  "convex/schema.ts",
]);

export function isPhase1TrackedFile(f) {
  return PHASE1_TRACKED_FILES.has(f) || PHASE1_NEW_FILES.has(f);
}

/**
 * Test-harness files the Phase 1 scope-guard sync is permitted to touch. Each
 * suite's diff-scope block adds these to its sanctioned set so the approved
 * allow-list extension does not read as out-of-scope drift. These are test
 * files only — no production file is granted by this set.
 */
export const PHASE1_TEST_FILES = new Set([
  "tests/14a_homepage_sections.mjs",
  "tests/21c_catalog_ia.mjs",
  "tests/21c_fix_category_quantity.mjs",
  "tests/21d_c_cart_configuration.mjs",
  "tests/21d_d_checkout_quantity.mjs",
  "tests/21d_e2_confirmation.mjs",
  "tests/21d_g2_destination_city_state.mjs",
  "tests/21d_h_product_add_to_cart.mjs",
  "tests/21f_checkout_payment_retry.mjs",
  "tests/21g_merchandising_placement.mjs",
  "tests/cart_fix_scope.mjs",
  "tests/phase1_analytics_scope.mjs",
]);

export function isPhase1TestFile(f) {
  return PHASE1_TEST_FILES.has(f);
}

export function isPhase1ConvexFile(f) {
  return PHASE1_CONVEX_FILES.has(f);
}

function diffLinesForFile(root, file, baseRef = "HEAD") {
  let out;
  try {
    out = execSync(`git diff -U0 ${baseRef} -- "${file}"`, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return null;
  }
  const added = [];
  const removed = [];
  for (const line of out.split("\n")) {
    if (line.startsWith("+") && !line.startsWith("+++")) added.push(line.slice(1));
    else if (line.startsWith("-") && !line.startsWith("---")) removed.push(line.slice(1));
  }
  return { added, removed };
}

/**
 * True when the file is untouched, or every added line is in allowedAdded and
 * every removed line is in allowedRemoved. Blank added lines are ignored.
 */
function bounded(root, file, allowedAdded, allowedRemoved, baseRef) {
  const d = diffLinesForFile(root, file, baseRef);
  if (!d) return false;
  const added = d.added.filter((l) => l.trim() !== "");
  if (!added.every((l) => allowedAdded.has(l))) return false;
  if (!d.removed.every((l) => allowedRemoved.has(l))) return false;
  return true;
}

const ORDERS_ADDED = new Set([
  "// Marketing attribution values are bounded and sanitized server-side. Invalid",
  "// values are dropped (never thrown) so attribution can never block checkout.",
  "const UTM_VALUE_MAX_LENGTH = 120;",
  "",
  "function normalizeUtmValue(value: string | undefined): string | undefined {",
  "  if (typeof value !== \"string\") return undefined;",
  "  const trimmed = value.trim();",
  "  if (trimmed.length === 0) return undefined;",
  "  if (trimmed.length > UTM_VALUE_MAX_LENGTH) return undefined;",
  "  for (let i = 0; i < trimmed.length; i++) {",
  "    const code = trimmed.charCodeAt(i);",
  "    if (code <= 0x1f || code === 0x7f) return undefined;",
  "  }",
  "  return trimmed;",
  "}",
  "",
  "      // Analytics (Phase 1): mark the order for order-level purchase-event",
  "      // recording. Set atomically with the payment transition so a paid order",
  "      // is always discoverable by the recovery sweep.",
  "      purchaseAnalyticsState: \"pending\",",
  "    // Analytics (Phase 1): record the order-level purchase event. Scheduled as",
  "    // a separate mutation so an analytics failure can never roll back or block",
  "    // payment finalization. The order's purchaseAnalyticsState marker makes the",
  "    // recording idempotent; the recovery cron retries any order left \"pending\".",
  "    try {",
  "      await ctx.scheduler.runAfter(0, internal.analytics.recordOrderPurchase, {",
  "        orderId: args.orderId,",
  "      });",
  "    } catch (err) {",
  "      console.error(",
  "        \"[orders] Failed to schedule purchase analytics for order\",",
  "        args.orderId,",
  "        err,",
  "      );",
  "    }",
  "",
  "    // Marketing attribution (Phase 1) — optional, informational only. Never",
  "    // participates in pricing, payment, inventory or authorization decisions.",
  "    utmSource: v.optional(v.string()),",
  "    utmMedium: v.optional(v.string()),",
  "    utmCampaign: v.optional(v.string()),",
  "    utmTerm: v.optional(v.string()),",
  "    utmContent: v.optional(v.string()),",
  "    gclid: v.optional(v.string()),",
  "      utmSource: normalizeUtmValue(args.utmSource),",
  "      utmMedium: normalizeUtmValue(args.utmMedium),",
  "      utmCampaign: normalizeUtmValue(args.utmCampaign),",
  "      utmTerm: normalizeUtmValue(args.utmTerm),",
  "      utmContent: normalizeUtmValue(args.utmContent),",
  "      gclid: normalizeUtmValue(args.gclid),",
]);

export function isPhase1OrdersDiff(root, baseRef = "HEAD") {
  return bounded(root, "convex/orders.ts", ORDERS_ADDED, new Set(), baseRef);
}

const SCHEMA_ADDED = new Set([
  "  // Marketing attribution (Phase 1) — first-touch campaign parameters captured",
  "  // on the landing page and passed through checkout. Purely informational:",
  "  // never used for pricing, payment, inventory or authorization decisions.",
  "  utmSource: v.optional(v.string()),",
  "  utmMedium: v.optional(v.string()),",
  "  utmCampaign: v.optional(v.string()),",
  "  utmTerm: v.optional(v.string()),",
  "  utmContent: v.optional(v.string()),",
  "  gclid: v.optional(v.string()),",
  "  // Analytics (Phase 1) — order-level purchase-event recording state. Set to",
  "  // \"pending\" atomically with payment finalization, then \"recorded\" once the",
  "  // purchase event is written. Undefined for orders created before this",
  "  // feature. The recovery cron retries any order left \"pending\".",
  "  purchaseAnalyticsState: v.optional(",
  "    v.union(v.literal(\"pending\"), v.literal(\"recorded\"))",
  "  ),",
  "  .index(\"by_razorpayPaymentId\", [\"razorpayPaymentId\"])",
  "  .index(\"by_purchase_analytics_state\", [\"purchaseAnalyticsState\"]);",
]);

const SCHEMA_REMOVED = new Set([
  "  .index(\"by_razorpayPaymentId\", [\"razorpayPaymentId\"]);",
]);

export function isPhase1SchemaDiff(root, baseRef = "HEAD") {
  return bounded(root, "convex/schema.ts", SCHEMA_ADDED, SCHEMA_REMOVED, baseRef);
}

const CHECKOUT_ADDED = new Set([
  "import { getUtmAttribution } from \"@/utils/analytics\";",
  "        const utmAttribution = getUtmAttribution();",
  "          // Marketing attribution (Phase 1) — first-touch campaign parameters",
  "          // persisted for this session. Informational only; never affects",
  "          // pricing, payment, inventory or authorization.",
  "          utmSource: utmAttribution?.utmSource,",
  "          utmMedium: utmAttribution?.utmMedium,",
  "          utmCampaign: utmAttribution?.utmCampaign,",
  "          utmTerm: utmAttribution?.utmTerm,",
  "          utmContent: utmAttribution?.utmContent,",
  "          gclid: utmAttribution?.gclid,",
]);

export function isPhase1CheckoutPageDiff(root, baseRef = "HEAD") {
  return bounded(root, "src/pages/customer/CheckoutPage.tsx", CHECKOUT_ADDED, new Set(), baseRef);
}

const CART_ADDED = new Set([
  "import { trackEvent } from \"@/utils/analytics\";",
  "    // Analytics (Phase 1) — best-effort, fire-and-forget. A failed event can",
  "    // never affect the cart, which has already been updated above.",
  "    trackEvent({",
  "      businessUnitId: item.businessUnitId,",
  "      eventType: \"add_to_cart\",",
  "      catalogItemId: item.catalogItemId,",
  "      metadata: { quantity: item.quantity },",
  "    });",
  "",
]);

export function isPhase1CartDiff(root, baseRef = "HEAD") {
  return bounded(root, "src/stores/cart.ts", CART_ADDED, new Set(), baseRef);
}
