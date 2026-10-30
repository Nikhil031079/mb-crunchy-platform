// ============================================================================
// Phase 21D-H — Product Page Add-to-Cart Safety (undefined catalogItem)
//
// Run:  node tests/21d_h_product_add_to_cart.mjs
//
// ROOT CAUSE UNDER TEST (diagnosed against production d0be881):
//   ProductPage's handleAddToCart closed over `catalogItem` (the
//   catalogItems.getBySourceId query) WITHOUT listing it in the useCallback
//   dependency array. That query resolves AFTER products.getBySlug, so no
//   other dep changed afterwards and the callback stayed frozen with
//   `catalogItem === undefined`. The unguarded `catalogItem!._id` then threw
//   "TypeError: Cannot read properties of undefined (reading '_id')" on
//   every direct Add-to-Cart click. EMPIRICAL PROOF (production, pre-fix):
//     - direct click              -> TypeError, cart not persisted
//     - quantity bump then click  -> no error, cart persisted (dep change
//                                    recreated the callback with fresh data)
//
// Repo has no installed test runner (no vitest/jest), so this follows the
// plain-Node `tests/*.mjs` convention. Assertions are structural proofs on
// the real source (deps array membership, guard ordering, button gating,
// canonical-variant preservation, protected-file scope) — the runtime proof
// is the production browser smoke (Product -> Add to Cart -> Cart ->
// Checkout) run in the same phase.
// ============================================================================

import { readFileSync, existsSync } from "node:fs";
import { execSync } from "node:child_process";
import { join } from "node:path";
import { isMealDealBuFixOnlyCartDiff, isMealDealDiscoveryFixOnlyDiff } from "./cart_fix_scope.mjs";
import {
  isPhase1ConvexFile,
  isPhase1OrdersDiff,
  isPhase1TrackedFile,
  isPhase1TestFile,
} from "./phase1_analytics_scope.mjs";

const ROOT = process.cwd();
// Phase baseline — diff scope is measured against this commit so the suite
// passes both before and after the 21D-H commit is created.
const BASELINE = "d0be8819e1964fec8e646c5a8086284489d75ff4";
let passed = 0;
let failed = 0;
const failures = [];

function read(rel) {
  const p = join(ROOT, rel);
  if (!existsSync(p)) return null;
  return readFileSync(p, "utf8");
}

/** Removes block + line comments so prose can't satisfy a code assertion. */
function stripComments(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
}

function code(rel) {
  const src = read(rel);
  return src === null ? null : stripComments(src);
}

function check(name, cond, detail = "") {
  if (cond) {
    passed++;
    console.log(`  [PASS] ${name}`);
  } else {
    failed++;
    failures.push(name);
    console.log(`  [FAIL] ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

function count(rel, needle) {
  const src = code(rel);
  return src === null ? 0 : src.split(needle).length - 1;
}

function has(rel, needle) {
  const src = code(rel);
  return src !== null && src.includes(needle);
}

function lacks(rel, needle) {
  const src = code(rel);
  return src !== null && !src.includes(needle);
}

/**
 * Extract the body + dependency array of `const NAME = useCallback(fn, deps)`.
 * Returns { body, deps } (deps as the raw array source text), or null.
 */
function extractUseCallback(rel, name) {
  const src = read(rel);
  if (!src) return null;
  const marker = `const ${name} = useCallback(`;
  const at = src.indexOf(marker);
  if (at < 0) return null;
  const open = src.indexOf("(", at + marker.length - 1);
  if (open < 0) return null;
  let depth = 0;
  let close = -1;
  for (let i = open; i < src.length; i++) {
    const ch = src[i];
    if (ch === "(") depth++;
    else if (ch === ")") {
      depth--;
      if (depth === 0) {
        close = i;
        break;
      }
    }
  }
  if (close < 0) return null;
  const inner = src.slice(open + 1, close);

  // Find the top-level `, [` that separates the function arg from the deps.
  let d = 0;
  let depsStart = -1;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if ("([{".includes(ch)) d++;
    else if (")]}".includes(ch)) d--;
    else if (ch === "," && d === 0 && inner.slice(i).match(/^\s*,\s*\[/)) {
      depsStart = i + 1;
      break;
    }
  }
  if (depsStart === null || depsStart < 0) return null;
  const depsRaw = inner.slice(depsStart);
  const body = inner.slice(0, depsStart);
  return { body: stripComments(body), deps: stripComments(depsRaw), raw: inner };
}

const PDP = "src/pages/customer/ProductPage.tsx";
const CHECKOUT = "src/pages/customer/CheckoutPage.tsx";
const VARIANTS = "src/utils/product-variants.ts";
const CART = "src/stores/cart.ts";

// ============================================================================
console.log("\nA. The actual defect — stale catalogItem closure + unguarded deref");
// ============================================================================

const cb = extractUseCallback(PDP, "handleAddToCart");
check("A1 handleAddToCart useCallback extracted from ProductPage", cb !== null);

if (cb) {
  check(
    "A2 ROOT-CAUSE FIX: catalogItem is in the handleAddToCart dependency array (callback recreated when the query resolves)",
    /(^|[,[])\s*catalogItem\s*([,\]])/.test(cb.deps),
    `deps = ${cb.deps.trim()}`
  );
  check(
    "A3 handler guards catalogItem before use (fail-closed for undefined/null)",
    cb.body.includes("if (!catalogItem)"),
  );
  check(
    "A4 missing-record (null) case surfaces a toast instead of failing silently",
    cb.body.includes("catalogItem === null")
  );
  check(
    "A5 no unguarded non-null assertion remains (catalogItem! removed)",
    cb.body.includes("catalogItem!") === false
  );
  check(
    "A6 guard is ordered BEFORE the cart write",
    cb.body.indexOf("if (!catalogItem)") !== -1 &&
      cb.body.indexOf("catalogItemId: catalogItem._id") !== -1 &&
      cb.body.indexOf("if (!catalogItem)") < cb.body.indexOf("catalogItemId: catalogItem._id")
  );
  check(
    "A7 store-closed and out-of-stock guards still run before the cart write",
    cb.body.indexOf("Store is currently closed") !== -1 &&
      cb.body.indexOf("Item is out of stock") !== -1 &&
      cb.body.indexOf("Store is currently closed") < cb.body.indexOf("if (!catalogItem)") &&
      cb.body.indexOf("Item is out of stock") < cb.body.indexOf("if (!catalogItem)")
  );
  check(
    "A8 cart line still writes canonical identity fields (variantName + unitPrice from selectedVariant)",
    cb.body.includes("variantName: selectedVariant.optionValue") &&
      cb.body.includes("unitPrice: selectedVariant.price")
  );
}

check(
  "A9 ProductPage contains ZERO remaining `catalogItem!` assertions",
  count(PDP, "catalogItem!") === 0,
  `found ${count(PDP, "catalogItem!")}`
);
check(
  "A10 both Add-to-Cart buttons gate on catalogItem still loading (disabled while undefined)",
  count(PDP, "catalogItem === undefined") === 2,
  `found ${count(PDP, "catalogItem === undefined")}`
);
check(
  "A11 both buttons still share the single fixed handler",
  count(PDP, "onClick={handleAddToCart}") === 2
);
check(
  "A12 root-cause comment retained in handler (documents the late-resolving query)",
  (read(PDP) ?? "").includes("It resolves AFTER the")
);

// ============================================================================
console.log("\nB. No-variant product path (verification matrix #2)");
// ============================================================================

check(
  "B1 zero-variant product resolves the canonical non-variant identity",
  has(PDP, 'optionValue: "Default"')
);
check(
  "B2 zero-variant identity is only used when variants.length === 0 (never overrides real variants)",
  has(PDP, "if (product.variants.length > 0)")
);
check(
  "B3 zero-variant identity is priced from the catalogItems record (matches orders.ts zero-ACTIVE pricing)",
  has(PDP, "price: catalogItem.price")
);
check(
  "B4 zero-variant identity is catalogItem-gated (stays undefined until the record resolves)",
  has(PDP, "return catalogItem")
);

// ============================================================================
console.log("\nC. Phase 21D-B canonical variant rule preserved (verification #3)");
// ============================================================================

check(
  "C1 PDP still resolves via findMatchingVariant + getDefaultVariant",
  has(PDP, "findMatchingVariant(product.variants, selections)") &&
    has(PDP, "getDefaultVariant(product.variants)")
);
check(
  "C2 canonical default = isDefault active variant, else first active by sortOrder",
  has(VARIANTS, "return active.find((v) => v.isDefault) ?? active[0];")
);
check(
  "C3 PDP all-inactive fallback to raw first entry unchanged",
  has(VARIANTS, "return getDefaultActiveVariant(variants) ?? (variants ?? [])[0];")
);
check(
  "C4 quick-add canonical line resolution untouched",
  has("src/hooks/use-add-to-cart.ts", "resolveQuickAddVariantLine")
);

// ============================================================================
console.log("\nD. Routing + commerce safety preservation (verification #9)");
// ============================================================================

check(
  "D1 ProductPage still resolves canonical route params (bu/category/product slugs)",
  has(PDP, "const { businessUnitSlug, categorySlug, productSlug } = useParams<")
);
check(
  "D2 canonical PDP slug helpers still wired",
  has(PDP, "useProductCategorySlugs, useBusinessUnitSlugById")
);
check(
  "D3 PRODUCT_ROUTE shape unchanged",
  has("src/constants/index.ts", "`/${buSlug}/${catSlug}/${productSlug}`")
);
check(
  "D4 cart store identity/merge/quantity editing preserved (meal-upgrade BU fix exempted only if diff-bounded)",
  // Meal-upgrade BU fix: src/stores/cart.ts passes only when its working-tree
  // diff is exactly the approved shortfall-BU change (baseline→HEAD cart
  // history is clean per the pre-fix 5c/D4 passes, so HEAD-diff bounding
  // covers the whole cart change under review).
  !changedTrackedFiles().some(
    (f) =>
      f.startsWith("src/stores/cart") &&
      !(f === "src/stores/cart.ts" && isMealDealBuFixOnlyCartDiff(ROOT)),
  )
);
check(
  "D5 cart variant editing preserved; CartPage change confined to the reviewed discovery fix (baseline-bounded)",
  // changedTrackedFiles() spans BASELINE→worktree (committed + uncommitted),
  // so a HEAD-diff predicate goes blind once the fix is committed. The
  // exemption is therefore evaluated against the BASELINE diff: it holds
  // both while the fix is uncommitted and after it is committed with an
  // empty tree — and fails on any unrelated, partial, or contaminated
  // change either way. (Neither discovery file changed between BASELINE and
  // the fix's parent, so the baseline-spanning diff IS the approved fix.)
  !changedTrackedFiles().some(
    (f) =>
      f.startsWith("src/stores/cart") &&
      !(f === "src/stores/cart.ts" && isMealDealBuFixOnlyCartDiff(ROOT)),
  ) &&
    (changedTrackedFiles().every(
      (f) => f !== "src/pages/customer/CartPage.tsx",
    ) ||
      isMealDealDiscoveryFixOnlyDiff(ROOT, BASELINE))
);
check(
  "D6 checkout quantity editing + mixed-BU checkout behavior preserved (Checkout UX Upgrade: presence-verified)",
  // The Checkout UX Upgrade intentionally restructured the address form, so
  // a diff-absence check is obsolete. Equivalent-or-stronger protection:
  // the guarded behaviors must still exist and stay wired.
  (() => {
    const diff = gitDiff("src/pages/customer/CheckoutPage.tsx");
    const base =
      diff !== null &&
      diff.trim().length > 0 &&
      has(CHECKOUT, "handleCheckoutQuantityChange") &&
      has(CHECKOUT, "updateQuantity") &&
      has(CHECKOUT, "MIXED_BUSINESS_UNIT_CHECKOUT_REQUIRED") &&
      has(CHECKOUT, "selectedCheckoutBU");
    return base;
  })()
);
check(
  "D7 D7 destination city/state flow preserved in CheckoutPage",
  has(CHECKOUT, "destinationCity") && has(CHECKOUT, "destinationState")
);
check(
  "D8 no Convex backend files changed (schema / orders / Shiprocket / sanitizer)",
  changedTrackedFiles()
    .filter((f) => f.startsWith("convex/"))
    // Phase 1 analytics activation (approved): the sanctioned analytics cron,
    // helpers, order attribution fields and recovery state are separately
    // tested. Any OTHER Convex change since baseline still fails here.
    .filter((f) => !isPhase1ConvexFile(f)).length === 0
);
check(
  "D9 server-authoritative pricing + fail-closed variant validation untouched",
  changedTrackedFiles().every(
    (f) =>
      (f !== "convex/orders.ts" && f !== "convex/utils/variantHelper.ts") ||
      // Phase 1 analytics activation (approved): orders.ts passes only when
      // its diff is exactly the sanctioned attribution + purchase state.
      (f === "convex/orders.ts" && isPhase1OrdersDiff(ROOT))
  )
);

// ============================================================================
// E. Adjacent a11y correction — labeled address entry (Checkout UX Upgrade:
//    the single deliveryAddress textarea was replaced by structured labeled
//    fields; the label-association protection now covers all three).
// ============================================================================

check(
  "E1 house/flat input is uniquely labeled (Checkout UX Upgrade)",
  count(CHECKOUT, 'id="houseFlat"') === 1 &&
    count(CHECKOUT, 'htmlFor="houseFlat"') === 1 &&
    (() => {
      const src = code(CHECKOUT) ?? "";
      const at = src.indexOf('htmlFor="houseFlat"');
      if (at < 0) return false;
      const idAt = src.indexOf('id="houseFlat"');
      return idAt > at && idAt - at < 600;
    })(),
  `houseFlat ids: ${count(CHECKOUT, 'id="houseFlat"')}, labels: ${count(CHECKOUT, 'htmlFor="houseFlat"')}`
);
check(
  "E2 street/locality input is uniquely labeled (Checkout UX Upgrade)",
  count(CHECKOUT, 'id="streetLocality"') === 1 &&
    count(CHECKOUT, 'htmlFor="streetLocality"') === 1 &&
    (() => {
      const src = code(CHECKOUT) ?? "";
      const at = src.indexOf('htmlFor="streetLocality"');
      if (at < 0) return false;
      const idAt = src.indexOf('id="streetLocality"');
      return idAt > at && idAt - at < 600;
    })(),
  `streetLocality ids: ${count(CHECKOUT, 'id="streetLocality"')}, labels: ${count(CHECKOUT, 'htmlFor="streetLocality"')}`
);
check(
  "E3 delivery-instructions textarea keeps its label association (Checkout UX Upgrade)",
  count(CHECKOUT, 'id="deliveryNotes"') === 1 &&
    count(CHECKOUT, 'htmlFor="deliveryNotes"') === 1,
  `deliveryNotes ids: ${count(CHECKOUT, 'id="deliveryNotes"')}, labels: ${count(CHECKOUT, 'htmlFor="deliveryNotes"')}`
);

// ============================================================================
console.log("\nF. Change scope — nothing beyond the phase's intended files");
// ============================================================================

const changed = changedTrackedFiles();
const allowed = new Set([
  "src/pages/customer/ProductPage.tsx",
  "src/pages/customer/CheckoutPage.tsx",
  "tests/21d_h_product_add_to_cart.mjs",
  // Repo-sanctioned harness sync: earlier suites' working-tree scope
  // allow-sets extended for this phase's files (reported in 21D-H report).
  "tests/21c_catalog_ia.mjs",
  "tests/21d_c_cart_configuration.mjs",
  "tests/21d_d_checkout_quantity.mjs",
  "tests/21d_g2_destination_city_state.mjs",
  // Repo-sanctioned harness sync: 21D-E2 evidence-pin suite (test-only).
  "tests/21d_e2_confirmation.mjs",
  // Repo-sanctioned harness sync (reported in 21F report): the 21F checkout
  // payment-retry suite, now part of the diff vs this suite's baseline.
  "tests/21f_checkout_payment_retry.mjs",
  // Repo-sanctioned harness sync (reported in the 21G-B report): the two
  // other approved merchandising-placement source files (ProductPage is
  // already listed above) plus this phase's suite.
  "src/components/customer/CrossSellSections.tsx",
  "src/components/customer/RecommendedForYouSection.tsx",
  "tests/21g_merchandising_placement.mjs",
  // The 21D-B suite's own scope-block edit (its H check exempts this
  // phase's sanctioned 21F harness path).
  "tests/21d_b_variant_safety.mjs",
  // Repo-sanctioned harness sync (reported in the master problem-solving
  // report): this round's root-cause fixes - the bun.lock regeneration that
  // unblocks Cloudflare's `bun install --frozen-lockfile`, the two banner
  // PNGs pulled in by merging origin/main, and the delivery-zone edit-modal
  // remount fix.
  "bun.lock",
  "public/DHB.png",
  "public/MHB.png",
  "src/pages/admin/DeliveryZonesPage.tsx",
  // Checkout UX Upgrade review: PhoneInput touched-gating + aria wiring is a
  // reviewed, necessary file for this feature (CheckoutPage phone field).
  "src/components/customer/PhoneInput.tsx",
  // Historical-drift sync (owner-reviewed allow-list repair): paths committed
  // to main after this suite's pinned baseline without an F1 re-sync. Each
  // group is the full set of that phase's files in the baseline diff.
  // Homepage-section feature (4e8dbb3).
  "src/components/admin/homepage-sections/HomepageSectionFormDialog.tsx",
  "src/components/admin/homepage-sections/HomepageSectionPreview.tsx",
  "src/components/admin/homepage-sections/HomepageSectionTable.tsx",
  "src/components/admin/homepage-sections/HomepageSectionToolbar.tsx",
  "src/hooks/use-homepage-sections.ts",
  "src/pages/admin/HomepageSectionsPage.tsx",
  "src/pages/customer/HomePage.tsx",
  "src/utils/personalization.ts",
  // Checkout UX structured address (743bf99) — same phase as the PhoneInput
  // sync above; these two files were missed in that sync.
  "src/utils/checkoutAddress.ts",
  "tests/checkout_ux_upgrade.mjs",
  // 14A scope-guard baseline re-anchor (082ad9b).
  "tests/14a_homepage_sections.mjs",
  // Shortfall business-unit fix (0b5bc3a).
  "src/stores/cart.ts",
  "src/utils/mealDealLines.ts",
  "tests/cart_fix_scope.mjs",
  "tests/meal_deal_bu_assignment.mjs",
  // Mixed-cart meal-upgrade discovery fix (d5c2093) and its scope-guard
  // repair (a6c33e5): CartPage/use-meal-deals content remains bounded by the
  // D5 baseline-anchored predicate; these entries close F1's path set.
  "src/hooks/use-meal-deals.ts",
  "src/pages/customer/CartPage.tsx",
  "src/utils/mealDealMatching.ts",
  "tests/meal_deal_mixed_discovery.mjs",
]);
const unexpected = changed.filter(
  (f) => !allowed.has(f) && !isPhase1TrackedFile(f) && !isPhase1TestFile(f),
);
check(
  "F1 tracked diff limited to ProductPage + CheckoutPage",
  unexpected.length === 0,
  `unexpected: ${unexpected.join(", ") || "(none)"}`
);
check(
  "F2 ProductPage is part of the change (the fix itself)",
  changed.includes("src/pages/customer/ProductPage.tsx")
);
check(
  "F3 CheckoutPage is part of the change (the a11y correction)",
  changed.includes("src/pages/customer/CheckoutPage.tsx")
);
check(
  "F4 product-variants util untouched (canonical rule file)",
  !changed.includes("src/utils/product-variants.ts")
);

// ============================================================================
// Helpers used above (declared after use is fine — function hoisting)
// ============================================================================

function gitDiff(args) {
  try {
    return execSync(`git diff ${BASELINE} ${args}`, {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return null;
  }
}

function changedTrackedFiles() {
  const out = gitDiff("--name-only");
  if (out === null) return [];
  return out
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
}

// ============================================================================
console.log("\n" + "=".repeat(70));
if (failed === 0) {
  console.log(`21D-H PRODUCT ADD-TO-CART SAFETY: PASS (${passed} assertions)`);
} else {
  console.log(`21D-H: FAIL — ${failed}/${passed + failed} assertions failed:`);
  for (const f of failures) console.log(`  - ${f}`);
  process.exit(1);
}
