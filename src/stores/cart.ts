import { useCallback, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { api } from "@convex/_generated/api";

import type { CartItem, CartState, CartAppliedMealDeal, EnrichedMealDeal } from "@/types";
import { STORAGE_KEYS } from "@/constants";
import { isCatalogItemId, safeJsonParse } from "@/utils";
import { buildMealDealShortfallLine } from "@/utils/mealDealLines";
import { trackEvent } from "@/utils/analytics";
import { convexClient } from "@/lib/convex";

// ============================================================================
// Cart Store — module-level singleton shared by every consumer of `useCart`.
//
// Each call to `useCart` subscribes to the SAME store, so adding, updating or
// clearing the cart in one component immediately re-renders the header badge,
// the cart page and every other subscribed consumer — no refresh required.
// ============================================================================

const CART_STORAGE_KEY = STORAGE_KEYS.CART;

/**
 * Rule 17: Check whether a parent catalog item is eligible for a meal deal.
 * - undefined or empty parentCatalogItemIds → all eligible parents allowed
 * - non-empty parentCatalogItemIds → only listed IDs allowed
 */
function isParentAllowed(
  parentCatalogItemId: string,
  parentCatalogItemIds?: string[],
): boolean {
  if (!parentCatalogItemIds || parentCatalogItemIds.length === 0) return true;
  return parentCatalogItemIds.includes(parentCatalogItemId);
}

// ============================================================================
// Active Meal Deal Definitions Cache — Business-Unit-Aware
//
// Components that fetch active deals (CartPage, BusinessUnitPage) call
// `setActiveDeals(deals, businessUnitId)` so that `reconcileCartState()`
// can recompute pricing from the canonical deal definitions rather than
// trusting stale persisted pricing fields.
//
// The cache tracks deals per Business Unit so that loading one BU's deals
// does not invalidate another BU's cached deals.
// ============================================================================

// Per-BU cache: businessUnitId → Map<dealId, EnrichedMealDeal>
let activeDealsByBu: Map<string, Map<string, EnrichedMealDeal>> = new Map();

// Flat lookup cache derived from activeDealsByBu (rebuilt on any change).
let activeDealsById: Map<string, EnrichedMealDeal> = new Map();

// Track which Business Units have had their Meal Deal queries resolve successfully.
// Used by reconcileCartState to distinguish "BU not queried yet" from "BU queried and empty".
// A deal belonging to an unqueried BU is PRESERVED; a deal belonging to a confirmed-empty BU is STRIPPED.
let loadedDealBusinessUnits: Set<string> = new Set();

function rebuildActiveDealsById(): void {
  const next = new Map<string, EnrichedMealDeal>();
  for (const buMap of activeDealsByBu.values()) {
    for (const [id, deal] of buMap) {
      next.set(id, deal);
    }
  }
  activeDealsById = next;
}

let cartLineCounter = 0;
function generateCartItemId(): string {
  return `cl_${Date.now().toString(36)}_${(++cartLineCounter).toString(36)}`;
}

const defaultCartState: CartState = {
  items: [],
  businessUnitIds: [],
  subtotal: 0,
  discount: 0,
  deliveryFee: 0,
  tax: 0,
  total: 0,
  note: undefined,
  mealDealSavings: 0,
};

function calculateSubtotal(items: CartItem[]): number {
  return items.reduce((sum, item) => sum + item.totalPrice, 0);
}

function computeTotal(
  subtotal: number,
  discount: number,
  deliveryFee: number,
  tax: number,
  mealDealSavings: number = 0,
): number {
  return Math.max(0, subtotal - discount - mealDealSavings + deliveryFee + tax);
}

function computeMealDealSavings(appliedMealDeals: CartAppliedMealDeal[] | undefined): number {
  if (!appliedMealDeals || appliedMealDeals.length === 0) return 0;
  return appliedMealDeals.reduce((sum, d) => sum + d.savings * d.quantity, 0);
}

/**
 * Enforce the core invariant: every appliedMealDeal must have qualifying items
 * with sufficient quantities AND (for legacy deals without parentCatalogItemIds)
 * the parent item must still be in the cart.  For Rule 17 multi-parent deals
 * (non-empty parentCatalogItemIds), parent existence is validated via
 * eligibleParentQty instead of sourceParentCatalogItemId, so removing the source
 * parent does NOT invalidate the deal if another targeted parent remains.
 * When the invariant is violated the deal is removed and affected items are
 * stripped of their meal-deal markers so they become normal solo products.
 *
 * Additionally, if the deal quantity exceeds the eligible parent quantity
 * (Rule 8), the deal is reconciled DOWN: deal.quantity is reduced,
 * consumedQuantities is recalculated, and excess items are stripped of their
 * deal markers.
 *
 * PHASE 24M: When active deal definitions are available (via the module-level
 * `activeDealsById` cache populated by `setActiveDeals()`), pricing is
 * recomputed from the current canonical deal definition + actual cart item
 * prices.  Persisted `effectiveDealPrice`, `savings`, and `dealPrice` are
 * NEVER trusted as authoritative.
 */
function reconcileCartState(prev: CartState): CartState {
  if (!prev.appliedMealDeals || prev.appliedMealDeals.length === 0) {
    // Ensure mealDealSavings is always set, even when no deals exist.
    if (prev.mealDealSavings === 0 || prev.mealDealSavings === undefined) return prev;
    return { ...prev, mealDealSavings: 0 };
  }

  let newItems = [...prev.items];
  const validDeals: CartAppliedMealDeal[] = [];
  let changed = false;

  for (const deal of prev.appliedMealDeals) {
    const dealId = deal.mealDealId;

    // ── PHASE 24M: Check if deal definition is still active ──
    const dealDef = activeDealsById.get(dealId);
    if (!dealDef) {
      // Deal not found in active deals cache. Determine whether to strip or preserve.
      //
      // Case 1: The deal's BU has NOT been confirmed loaded yet.
      //         → PRESERVE the deal temporarily. When the BU query resolves,
      //           reconciliation will run again and either validate or strip.
      //
      // Case 2: The deal's BU HAS been confirmed loaded and returned no definition.
      //         → The deal is genuinely inactive/removed/deactivated.
      //         → Strip ALL deal markers. Products remain as normal standalone items.
      if (!loadedDealBusinessUnits.has(deal.businessUnitId)) {
        // BU not confirmed yet — preserve deal as-is.
        validDeals.push(deal);
        continue;
      }
      // BU confirmed loaded, deal not found — strip.
      changed = true;
      newItems = newItems.map((item) => {
        if (item.mealDealId === dealId) {
          const { mealDealId: _m, mealDealName: _n, ...rest } = item;
          return rest;
        }
        return item;
      });
      continue;
    }

    // 1. At least one cart item must carry this deal's marker.
    const hasDealItems = newItems.some(
      (item) => item.mealDealId === dealId,
    );

    // 2. Parent must still exist — backward-compatible check.
    const isRule17Deal =
      deal.parentCatalogItemIds !== undefined &&
      deal.parentCatalogItemIds.length > 0;
    let parentInCart: boolean;
    if (!deal.sourceParentCatalogItemId) {
      parentInCart = true;
    } else if (isRule17Deal) {
      parentInCart = true;
    } else {
      parentInCart = newItems.some(
        (item) => item.catalogItemId === deal.sourceParentCatalogItemId,
      );
    }

    if (!hasDealItems || !parentInCart) {
      // ── Deal is completely invalid: strip ALL deal markers ──
      changed = true;
      newItems = newItems.map((item) => {
        if (item.mealDealId === dealId) {
          const { mealDealId: _m, mealDealName: _n, ...rest } = item;
          return rest;
        }
        return item;
      });
      continue;
    }

    // 3. Compute the maximum number of valid deal sets from ALL constraints.
    let maxValidDeals = deal.quantity;

    // Constraint A: Parent quantity cap (Rule 8 + Rule 17 targeted parents).
    const hasApplyToFlags =
      deal.applyToCombos !== undefined || deal.applyToPartyPacks !== undefined;
    if (hasApplyToFlags) {
      let eligibleParentQty = 0;
      if (deal.applyToCombos) {
        eligibleParentQty += newItems
          .filter(
            (i) =>
              i.itemType === "combo" &&
              i.quantity > 0 &&
              isParentAllowed(i.catalogItemId, deal.parentCatalogItemIds),
          )
          .reduce((sum, i) => sum + i.quantity, 0);
      }
      if (deal.applyToPartyPacks) {
        eligibleParentQty += newItems
          .filter(
            (i) =>
              i.itemType === "partyPack" &&
              i.quantity > 0 &&
              isParentAllowed(i.catalogItemId, deal.parentCatalogItemIds),
          )
          .reduce((sum, i) => sum + i.quantity, 0);
      }
      maxValidDeals = Math.min(maxValidDeals, eligibleParentQty);
    }

    // Constraint B: Per-product deal-tagged quantity sufficiency.
    for (const [itemId, totalConsumed] of Object.entries(
      deal.consumedQuantities,
    )) {
      const perDeal = totalConsumed / deal.quantity;
      if (perDeal <= 0) continue;
      const dealTaggedQty = newItems
        .filter(
          (i) => i.mealDealId === dealId && i.catalogItemId === itemId,
        )
        .reduce((sum, i) => sum + i.quantity, 0);
      maxValidDeals = Math.min(
        maxValidDeals,
        Math.floor(dealTaggedQty / perDeal),
      );
    }

    // ── PHASE 24M: Validate allocation against current deal definition ──
    // Verify that all consumed items are still qualifying items in the current
    // deal definition.  Items whose catalogItemId is no longer a qualifying
    // item or alternative must be stripped.
    let allocationValid = true;
    const allQualifyingIds = new Set<string>();
    for (const qi of dealDef.qualifyingItems) {
      allQualifyingIds.add(qi.catalogItemId);
      for (const alt of qi.alternatives ?? []) {
        allQualifyingIds.add(alt.catalogItemId);
      }
    }
    for (const itemId of Object.keys(deal.consumedQuantities)) {
      if (!allQualifyingIds.has(itemId)) {
        allocationValid = false;
        break;
      }
    }

    if (!allocationValid) {
      changed = true;
      newItems = newItems.map((item) => {
        if (item.mealDealId === dealId) {
          const { mealDealId: _m, mealDealName: _n, ...rest } = item;
          return rest;
        }
        return item;
      });
      continue;
    }

    // ── PHASE 24M: Recompute pricing from canonical deal definition ──
    // Reconstruct slot allocations from the deal definition + cart items,
    // then recompute effectiveDealPrice and savings from current prices.
    let recomputedEffectiveDealPrice = deal.effectiveDealPrice;
    let recomputedSavings = deal.savings;

    // Reconstruct which catalogItemId was selected per qualifying slot.
    const dealTaggedItems = newItems.filter((i) => i.mealDealId === dealId);
    const reconstructedSlotMap: Array<{ catalogItemId: string; variantName: string; quantity: number }> = [];
    const availableByCatalogId = new Map<string, CartItem[]>();
    for (const item of dealTaggedItems) {
      const existing = availableByCatalogId.get(item.catalogItemId) ?? [];
      existing.push(item);
      availableByCatalogId.set(item.catalogItemId, existing);
    }
    const claimedCartLineIds = new Set<string>();

    for (const qi of dealDef.qualifyingItems) {
      const needed = qi.quantity * deal.quantity;
      let allocated = 0;

      // Try primary qualifying item first.
      const primaryItems = availableByCatalogId.get(qi.catalogItemId) ?? [];
      for (const item of primaryItems) {
        if (claimedCartLineIds.has(item.cartItemId ?? "")) continue;
        const take = Math.min(item.quantity, needed - allocated);
        if (take > 0) {
          reconstructedSlotMap.push({
            catalogItemId: qi.catalogItemId,
            variantName: item.variantName,
            quantity: take,
          });
          if (item.cartItemId) claimedCartLineIds.add(item.cartItemId);
          allocated += take;
        }
        if (allocated >= needed) break;
      }

      // If not enough primary items, try alternatives.
      if (allocated < needed) {
        for (const alt of qi.alternatives ?? []) {
          if (allocated >= needed) break;
          const altItems = availableByCatalogId.get(alt.catalogItemId) ?? [];
          for (const item of altItems) {
            if (claimedCartLineIds.has(item.cartItemId ?? "")) continue;
            const take = Math.min(item.quantity, needed - allocated);
            if (take > 0) {
              reconstructedSlotMap.push({
                catalogItemId: alt.catalogItemId,
                variantName: item.variantName,
                quantity: take,
              });
              if (item.cartItemId) claimedCartLineIds.add(item.cartItemId);
              allocated += take;
            }
            if (allocated >= needed) break;
          }
        }
      }
    }

    // Compute individual total and surcharge from reconstructed allocations.
    // These are totals across ALL deal quantities — we need per-set values for savings.
    let individualTotalAllQty = 0;
    let totalSurchargeAllQty = 0;
    // Map EVERY allowed catalogItemId (primary + alternatives) to the slot's base price.
    // This ensures surcharge is computed as (alternativePrice - slotBasePrice), not (alternativePrice - 0).
    const basePriceMap = new Map<string, number>();
    for (const qi of dealDef.qualifyingItems) {
      const slotBasePrice = qi.basePrice ?? qi.price ?? 0;
      basePriceMap.set(qi.catalogItemId, slotBasePrice);
      for (const alt of qi.alternatives ?? []) {
        basePriceMap.set(alt.catalogItemId, slotBasePrice);
      }
    }

    for (const slot of reconstructedSlotMap) {
      const dealTaggedItem = dealTaggedItems.find(
        (i) =>
          i.catalogItemId === slot.catalogItemId &&
          i.variantName === slot.variantName &&
          claimedCartLineIds.has(i.cartItemId ?? ""),
      );
      const unitPrice = dealTaggedItem?.unitPrice ?? 0;
      individualTotalAllQty += unitPrice * slot.quantity;

      // Surcharge: difference between consumed item's price and base qualifying price.
      const basePrice = basePriceMap.get(slot.catalogItemId) ?? 0;
      totalSurchargeAllQty += Math.max(0, unitPrice - basePrice) * slot.quantity;
    }

    // Per-set values: savings field is per-set because computeMealDealSavings
    // multiplies by deal.quantity.  effectiveDealPrice is also per-set.
    const perSetIndividualTotal = deal.quantity > 0
      ? individualTotalAllQty / deal.quantity
      : 0;
    const perSetSurcharge = deal.quantity > 0
      ? totalSurchargeAllQty / deal.quantity
      : 0;

    recomputedEffectiveDealPrice = dealDef.dealPrice + perSetSurcharge;
    recomputedSavings = Math.max(0, perSetIndividualTotal - recomputedEffectiveDealPrice);

    // 4. Act on maxValidDeals.
    if (maxValidDeals <= 0) {
      // ── No valid deal sets remain: strip ALL deal markers ──
      changed = true;
      newItems = newItems.map((item) => {
        if (item.mealDealId === dealId) {
          const { mealDealId: _m, mealDealName: _n, ...rest } = item;
          return rest;
        }
        return item;
      });
      // Don't push to validDeals
    } else if (maxValidDeals < deal.quantity) {
      // ── Partial reduction: deal.quantity → maxValidDeals ──
      changed = true;
      const newDealQty = maxValidDeals;

      // Recalculate consumedQuantities for the reduced deal quantity.
      const newConsumed: Record<string, number> = {};
      for (const [itemId, totalConsumed] of Object.entries(
        deal.consumedQuantities,
      )) {
        const perDeal = totalConsumed / deal.quantity;
        newConsumed[itemId] = Math.round(perDeal * newDealQty);
      }

      // Strip deal markers from excess items.
      const strippedItems: typeof newItems = [];
      const keptPerType: Record<string, number> = {};

      for (const item of newItems) {
        if (item.mealDealId !== dealId) {
          strippedItems.push(item);
          continue;
        }

        const target = newConsumed[item.catalogItemId] ?? 0;
        const alreadyKept = keptPerType[item.catalogItemId] ?? 0;
        const keepQty = Math.min(
          item.quantity,
          Math.max(0, target - alreadyKept),
        );
        const stripQty = item.quantity - keepQty;

        if (keepQty > 0) {
          strippedItems.push({
            ...item,
            quantity: keepQty,
            totalPrice: item.unitPrice * keepQty,
          });
          keptPerType[item.catalogItemId] = alreadyKept + keepQty;
        }
        if (stripQty > 0) {
          strippedItems.push({
            ...item,
            quantity: stripQty,
            totalPrice: item.unitPrice * stripQty,
            mealDealId: undefined,
            mealDealName: undefined,
          });
        }
      }
      newItems = strippedItems;

      // Merge duplicate standalone items (same catalogItemId + variantName, no dealId)
      const merged: typeof newItems = [];
      for (const item of newItems) {
        if ("mealDealId" in item && item.mealDealId) {
          merged.push(item);
          continue;
        }
        const existingIdx = merged.findIndex(
          (m) =>
            m.catalogItemId === item.catalogItemId &&
            m.variantName === item.variantName &&
            !("mealDealId" in m && m.mealDealId),
        );
        if (existingIdx >= 0) {
          merged[existingIdx] = {
            ...merged[existingIdx],
            quantity: merged[existingIdx].quantity + item.quantity,
            totalPrice:
              merged[existingIdx].unitPrice *
              (merged[existingIdx].quantity + item.quantity),
          };
        } else {
          merged.push(item);
        }
      }
      newItems = merged;

      // Rebuild consumedCartLineIds from remaining deal-tagged items.
      const newConsumedCartLineIds = newItems
        .filter((i) => i.mealDealId === dealId && i.cartItemId)
        .map((i) => i.cartItemId!);

      // Recompute pricing for the reduced quantity.
      // reducedSavings is per-set (computeMealDealSavings multiplies by quantity).
      const reducedSavings = recomputedSavings;

      validDeals.push({
        ...deal,
        quantity: newDealQty,
        effectiveDealPrice: recomputedEffectiveDealPrice,
        savings: reducedSavings,
        consumedQuantities: newConsumed,
        consumedCartLineIds: newConsumedCartLineIds,
      });
    } else {
      // ── maxValidDeals === deal.quantity: deal is structurally valid ──
      // PHASE 24M: Recompute pricing and rebuild consumedCartLineIds.
      const newConsumedCartLineIds = newItems
        .filter((i) => i.mealDealId === dealId && i.cartItemId)
        .map((i) => i.cartItemId!);

      validDeals.push({
        ...deal,
        effectiveDealPrice: recomputedEffectiveDealPrice,
        savings: recomputedSavings,
        consumedCartLineIds: newConsumedCartLineIds,
      });
    }
  }

  // ── PHASE 24M: Always return with recomputed pricing ──
  // Even when no structural changes occurred (items stripped, quantity reduced),
  // pricing may have been recomputed from canonical deal definitions.
  // Use the validDeals array which contains recomputed effectiveDealPrice/savings.
  const subtotal = calculateSubtotal(newItems);
  const businessUnitIds =
    newItems.length > 0
      ? Array.from(new Set(newItems.map((item) => item.businessUnitId)))
      : [];
  const validMealDeals = validDeals.length > 0 ? validDeals : undefined;
  const mealDealSavings = computeMealDealSavings(validMealDeals);
  return {
    ...prev,
    items: newItems,
    businessUnitIds,
    appliedMealDeals: validMealDeals,
    subtotal,
    mealDealSavings,
    total: computeTotal(subtotal, prev.discount, prev.deliveryFee, prev.tax, mealDealSavings),
  };
}

function persistCart(state: CartState): void {
  try {
    // The `notice` is a one-time, in-memory heads-up after a stale-reference
    // cleanup — it is never persisted to localStorage.
    const { notice: _notice, ...persistable } = state;
    localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(persistable));
  } catch {
    // Storage full or unavailable - silently fail
  }
}

/**
 * Drop cart entries whose `catalogItemId` is not a catalogItems document ID
 * (e.g. a legacy source-table ID such as `combos_...` stored by an older
 * combo/party-pack add-to-cart path). Such references cannot be resolved and
 * crash Convex queries typed `v.id("catalogItems")`. Removed entries are
 * reported so the customer is told exactly what was removed.
 */
function sanitizeCartItems(
  items: CartItem[],
): { items: CartItem[]; dropped: string[] } {
  const valid: CartItem[] = [];
  const dropped: string[] = [];
  for (const item of items) {
    if (isCatalogItemId(item.catalogItemId)) {
      valid.push(item);
    } else {
      dropped.push(item.name || item.catalogItemId);
    }
  }
  return { items: valid, dropped };
}

function loadPersistedCart(): CartState | undefined {
  try {
    const stored = localStorage.getItem(CART_STORAGE_KEY);
    if (!stored) return undefined;

    const parsed = safeJsonParse<CartState | undefined>(stored, undefined);
    if (!parsed) return undefined;

    const { items: cleanItems, dropped } = sanitizeCartItems(parsed.items ?? []);

    // Migrate legacy items: add cartItemId if missing
    const migratedItems = cleanItems.map((item) =>
      item.cartItemId ? item : { ...item, cartItemId: generateCartItemId() }
    );

    // Normalize businessUnitIds to always be an array — old cart data from
    // before this feature was added may not have this key, resulting in undefined.
    // This fixes the runtime crash: "Cannot read properties of undefined (reading 'length')"
    // when CartPage accesses cart.businessUnitIds.length.
    const rawBuIds = parsed.businessUnitIds;
    const businessUnitIds = Array.isArray(rawBuIds)
      ? rawBuIds
      : rawBuIds
        ? [rawBuIds]
        : [];

    // Migrate old consumedItemIds to consumedQuantities
    let appliedMealDeals = parsed.appliedMealDeals;
    if (appliedMealDeals && appliedMealDeals.length > 0) {
      appliedMealDeals = appliedMealDeals.map((deal) => {
        // PHASE 24P: Ensure businessUnitId exists. Old persisted deals may lack it.
        // Infer from the deal's cart items if missing.
        const dealBuId = (deal as any).businessUnitId as string | undefined;
        const resolvedBuId = dealBuId
          ?? migratedItems.find((i) => i.mealDealId === deal.mealDealId)?.businessUnitId
          ?? "";

        if (deal.consumedCartLineIds) {
          // Already in new format — just ensure businessUnitId
          return resolvedBuId !== dealBuId ? { ...deal, businessUnitId: resolvedBuId } : deal;
        }
        // Initialize consumedCartLineIds from items in cart
        const consumedCartLineIds: string[] = [];
        for (const item of migratedItems) {
          if (item.mealDealId === deal.mealDealId && item.cartItemId) {
              consumedCartLineIds.push(item.cartItemId!);
          }
        }
        if (deal.consumedQuantities) {
          return { ...deal, consumedCartLineIds };
        }
        // Old format: migrate consumedItemIds to consumedQuantities
        // Build consumedQuantities from cart items carrying this deal's marker
        const consumedQuantities: Record<string, number> = {};
        for (const item of migratedItems) {
          if (item.mealDealId === deal.mealDealId) {
            const itemIndex = migratedItems.findIndex(
              (i) => i.cartItemId === item.cartItemId,
            );
            if (itemIndex >= 0) {
              consumedQuantities[item.catalogItemId] =
                (consumedQuantities[item.catalogItemId] ?? 0) + 1;
            }
          }
        }
        return { ...deal, businessUnitId: resolvedBuId, consumedQuantities, consumedCartLineIds };
      });
    }

    if (dropped.length > 0) {
      const subtotal = calculateSubtotal(migratedItems);
      const discount = parsed.discount ?? 0;
      const deliveryFee = parsed.deliveryFee ?? 0;
      const tax = parsed.tax ?? 0;
      const mealDealSavings = computeMealDealSavings(appliedMealDeals);
      const cleaned: CartState = {
        ...parsed,
        items: migratedItems,
        businessUnitIds,
        subtotal,
        total: computeTotal(subtotal, discount, deliveryFee, tax, mealDealSavings),
        notice: { type: "items_removed", itemNames: dropped },
        mealDealSavings,
      };
      persistCart(cleaned);
      return cleaned;
    }

    // Return the parsed state with normalized businessUnitIds.
    const safeState: CartState = {
      ...parsed,
      items: migratedItems,
      businessUnitIds,
      appliedMealDeals,
      mealDealSavings: computeMealDealSavings(appliedMealDeals),
    };
    return reconcileCartState(safeState);
  } catch {
    return undefined;
  }
}

// ----------------------------------------------------------------------------
// Authoritative catalog-items verification (server-side, table-aware)
// ----------------------------------------------------------------------------

/**
 * Ask the backend which of the given strings are real, non-deleted
 * catalogItems document IDs. Convex IDs are table-encoded, so a combos or
 * party-packs ID returns `false` regardless of ID format. On a transient
 * query/network failure we return an empty map so callers decide how to fail.
 */
async function verifyCatalogItemIds(ids: string[]): Promise<Record<string, boolean>> {
  if (ids.length === 0) return {};
  try {
    return await convexClient.query(api.catalogItems.verifyCatalogItemIds, {
      ids,
    });
  } catch {
    return {};
  }
}

/**
 * Drop cart entries whose `catalogItemId` does not resolve to a real
 * catalogItems document (e.g. legacy combo/party-pack references stored by an
 * older add-to-cart path). Such references cannot be resolved and would crash
 * Convex queries typed `v.id("catalogItems")`. Runs once after the cart is
 * hydrated and reports removed entries so the customer is told what happened.
 */
let hydrationSanitized = false;

export function sanitizeCartForStaleReferences(): void {
  if (hydrationSanitized) return;
  hydrationSanitized = true;

  const snapshotIds = Array.from(
    new Set(state.items.map((item) => item.catalogItemId)),
  );
  if (snapshotIds.length === 0) return;

  void verifyCatalogItemIds(snapshotIds).then((result) => {
    // Empty result = transient query/network failure — leave the cart alone
    // rather than risk dropping everything.
    if (Object.keys(result).length === 0) return;

    // Only IDs that were part of the hydrated snapshot and came back invalid
    // are dropped; items added after hydration are untouched.
    const invalidIds = new Set(
      snapshotIds.filter((id) => result[id] !== true),
    );
    if (invalidIds.size === 0) return;

    const dropped = state.items.filter((item) =>
      invalidIds.has(item.catalogItemId),
    );
    if (dropped.length === 0) return;

    const droppedNames = dropped.map((item) => item.name || item.catalogItemId);
    setState((prev) => {
      const cleanItems = prev.items.filter(
        (item) => !invalidIds.has(item.catalogItemId),
      );
      const businessUnitIds = Array.from(
        new Set(cleanItems.map((item) => item.businessUnitId)),
      );
      const subtotal = calculateSubtotal(cleanItems);
      return reconcileCartState({
        ...prev,
        items: cleanItems,
        businessUnitIds,
        subtotal,
        total: computeTotal(subtotal, prev.discount, prev.deliveryFee, prev.tax),
        notice: { type: "items_removed", itemNames: droppedNames },
      });
    });
  });
}

// ----------------------------------------------------------------------------
// Module-level state + subscription registry
// ----------------------------------------------------------------------------

let state: CartState = loadPersistedCart() ?? defaultCartState;

const listeners = new Set<() => void>();

function emit(): void {
  persistCart(state);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): CartState {
  return state;
}

function getServerSnapshot(): CartState {
  return defaultCartState;
}

function setState(updater: (prev: CartState) => CartState): void {
  const next = updater(state);
  if (next === state) return;
  state = next;
  emit();
}

// ============================================================================
// Active Meal Deal Definitions — setter + re-reconciliation trigger
// ============================================================================

/**
 * Feed the currently-active meal deal definitions for a specific Business Unit
 * into the cart store.  Must be called by any component that fetches deals via
 * `useMealDeals()` so that reconciliation can recompute pricing from canonical
 * definitions.
 *
 * Replaces only the given BU's cached deals.  Other BUs' deals are preserved.
 * If the set of active deals changed, the cart is immediately re-reconciled.
 *
 * @param deals - The active deals for this BU, or undefined if still loading.
 *                - undefined: query is still loading — do NOT mark BU as confirmed.
 *                - []: query succeeded with no deals — mark BU as confirmed-empty.
 *                - [...]: query succeeded with deals — mark BU as confirmed.
 * @param businessUnitId - The BU these deals belong to.
 * @param confirmed - Whether the query has resolved successfully (not loading, not error).
 *                    When false, the BU is NOT added to loadedDealBusinessUnits,
 *                    meaning deals from this BU will be preserved during reconciliation
 *                    rather than stripped.
 */
export function setActiveDeals(
  deals: EnrichedMealDeal[] | undefined,
  businessUnitId: string,
  confirmed: boolean = true,
): void {
  const prev = activeDealsByBu.get(businessUnitId);
  const next = new Map((deals ?? []).map((d) => [d._id, d]));
  activeDealsByBu.set(businessUnitId, next);
  rebuildActiveDealsById();

  // Only mark BU as confirmed when the query has actually resolved.
  // undefined (loading) or error states must NOT mark BU as confirmed,
  // so that reconciliation preserves deals from unqueried BUs.
  if (confirmed) {
    loadedDealBusinessUnits.add(businessUnitId);
  }

  if (!buMapEquals(prev, next)) {
    setState((s) => reconcileCartState(s));
  }
}

function buMapEquals(
  a: Map<string, EnrichedMealDeal> | undefined,
  b: Map<string, EnrichedMealDeal>,
): boolean {
  if (!a || a.size !== b.size) return false;
  for (const [key, val] of a) {
    if (b.get(key)?.updatedAt !== val.updatedAt) return false;
  }
  return true;
}

// ============================================================================
// Cart Hook
// ============================================================================

export function useCart() {
  const cart = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const addItem = useCallback(
    async (item: Omit<CartItem, "totalPrice" | "cartItemId">): Promise<boolean> => {
      // Guard: never store a non-catalogItems reference in the cart. Combos,
      // party packs and products are synced into catalogItems — their source
      // table IDs are invalid cart references and would break checkout + the
      // homepage catalog queries. The authoritative, table-aware check runs
      // server-side via `catalogItems:verifyCatalogItemIds`.
      if (!isCatalogItemId(item.catalogItemId)) {
        toast.error("Item unavailable", {
          description: `${item.name || "This item"} is no longer available.`,
        });
        return false;
      }

      const result = await verifyCatalogItemIds([item.catalogItemId]);
      // An explicit `false` means the ID is definitively not a catalogItems
      // reference. An `undefined` entry means the verification query itself
      // failed (network / transient error) — fail open rather than block valid
      // adds; the persisted cart is still sanitized on load and stock is
      // re-validated at checkout.
      if (result[item.catalogItemId] === false) {
        toast.error("Item unavailable", {
          description: `${item.name || "This item"} is no longer available.`,
        });
        return false;
      }

      setState((prev) => {
      // Support multiple business units in cart - don't clear when adding from different BU
      const businessUnitIds = prev.businessUnitIds.includes(item.businessUnitId)
        ? prev.businessUnitIds
        : [...prev.businessUnitIds, item.businessUnitId];

      // Check if item already exists (same catalogItemId + variant)
      const existingIndex = prev.items.findIndex(
        (i) => i.catalogItemId === item.catalogItemId && i.variantName === item.variantName
      );

      let newItems: CartItem[];

      if (existingIndex >= 0) {
        newItems = prev.items.map((existing, index) => {
          if (index !== existingIndex) return existing;
          const newQty = existing.quantity + item.quantity;
          return {
            ...existing,
            quantity: newQty,
            totalPrice: existing.unitPrice * newQty,
          };
        });
      } else {
        newItems = [
          ...prev.items,
          { ...item, cartItemId: generateCartItemId(), totalPrice: item.unitPrice * item.quantity },
        ];
      }

      const subtotal = calculateSubtotal(newItems);

      return {
        ...prev,
        items: newItems,
        businessUnitIds,
        subtotal,
        total: computeTotal(subtotal, prev.discount, prev.deliveryFee, prev.tax, prev.mealDealSavings),
        mealDealSavings: computeMealDealSavings(prev.appliedMealDeals),
      };
    });

    // Analytics (Phase 1) — best-effort, fire-and-forget. A failed event can
    // never affect the cart, which has already been updated above.
    trackEvent({
      businessUnitId: item.businessUnitId,
      eventType: "add_to_cart",
      catalogItemId: item.catalogItemId,
      metadata: { quantity: item.quantity },
    });

    return true;
  }, []);

  const updateQuantity = useCallback(
    (cartItemId: string, quantity: number) => {
      setState((prev) => {
        if (quantity <= 0) {
          return removeItemInternal(prev, cartItemId);
        }

        const targetItem = prev.items.find((i) => i.cartItemId === cartItemId);
        if (!targetItem) return prev;

        let newItems: CartItem[];

        if (targetItem.mealDealId && quantity > targetItem.quantity) {
          // CASE A — Increasing a deal-tagged line.
          // Keep the deal line at its current quantity (the amount allocated
          // to the meal deal). The additional quantity becomes a standalone line
          // so it remains available for future meal deal allocation.
          const extra = quantity - targetItem.quantity;

          newItems = prev.items.map((item) => {
            if (item.cartItemId !== cartItemId) return item;
            return { ...item }; // unchanged — deal allocation preserved
          });

          // Add the extra as a new standalone line.
          const extraCartItemId = generateCartItemId();
          newItems.push({
            ...targetItem,
            cartItemId: extraCartItemId,
            quantity: extra,
            totalPrice: targetItem.unitPrice * extra,
            mealDealId: undefined,
            mealDealName: undefined,
          });
        } else {
          // CASE B — Decreasing OR non-deal increase: simple quantity update.
          newItems = prev.items.map((item) => {
            if (item.cartItemId !== cartItemId) return item;
            return {
              ...item,
              quantity,
              totalPrice: item.unitPrice * quantity,
            };
          });
        }

        // Merge duplicate standalone lines (same catalogItemId + variantName, no dealId).
        const merged: CartItem[] = [];
        for (const item of newItems) {
          if (item.mealDealId) {
            merged.push(item);
            continue;
          }
          const existingIdx = merged.findIndex(
            (m) =>
              m.catalogItemId === item.catalogItemId &&
              m.variantName === item.variantName &&
              !m.mealDealId,
          );
          if (existingIdx >= 0) {
            merged[existingIdx] = {
              ...merged[existingIdx],
              quantity: merged[existingIdx].quantity + item.quantity,
              totalPrice:
                merged[existingIdx].unitPrice *
                (merged[existingIdx].quantity + item.quantity),
            };
          } else {
            merged.push(item);
          }
        }

        const subtotal = calculateSubtotal(merged);

        const reconciled = reconcileCartState({
          ...prev,
          items: merged,
          subtotal,
          total: computeTotal(subtotal, prev.discount, prev.deliveryFee, prev.tax),
        });
        return reconciled;
      });
    },
    []
  );

  /**
   * Phase 21D-C — update a cart line's variant configuration (or refresh a
   * captured price) in one atomic transition (single setState → single
   * persist + notify).
   *
   * - Meal-deal lines are refused: their pricing belongs to the deal.
   * - Quantity, cartItemId, name, image and businessUnitId are preserved.
   * - Variant change: the line is re-identified in place; if a standalone
   *   line already holds the resulting catalogItemId + variantName, the
   *   quantities merge into that line at the freshly resolved unit price so
   *   no duplicate identity is created.
   * - Subtotal/total are recomputed and the result passes through
   *   reconcileCartState so deal-consistency rules stay intact.
   *
   * Returns true when the requested configuration is now in effect.
   */
  const updateVariant = useCallback(
    (
      cartItemId: string,
      next: { variantName: string; unitPrice: number },
    ): boolean => {
      let applied = false;
      setState((prev) => {
        const targetIdx = prev.items.findIndex(
          (i) => i.cartItemId === cartItemId,
        );
        if (targetIdx < 0) return prev;
        const target = prev.items[targetIdx];

        if (target.mealDealId) return prev;
        if (typeof next.variantName !== "string" || next.variantName.length === 0) {
          return prev;
        }
        if (!Number.isFinite(next.unitPrice) || next.unitPrice < 0) return prev;

        if (
          target.variantName === next.variantName &&
          target.unitPrice === next.unitPrice
        ) {
          applied = true;
          return prev;
        }

        // A standalone line already holding the requested identity — merge
        // into it instead of creating a duplicate catalogItemId+variantName.
        const siblingIdx = prev.items.findIndex(
          (i, idx) =>
            idx !== targetIdx &&
            !i.mealDealId &&
            i.catalogItemId === target.catalogItemId &&
            i.variantName === next.variantName,
        );

        let newItems: CartItem[];
        if (siblingIdx >= 0) {
          const sibling = prev.items[siblingIdx];
          const mergedQuantity = sibling.quantity + target.quantity;
          newItems = prev.items
            .filter((_, idx) => idx !== targetIdx)
            .map((i, idx) =>
              idx === (siblingIdx > targetIdx ? siblingIdx - 1 : siblingIdx)
                ? {
                    ...sibling,
                    unitPrice: next.unitPrice,
                    quantity: mergedQuantity,
                    totalPrice: next.unitPrice * mergedQuantity,
                  }
                : i,
            );
        } else {
          newItems = prev.items.map((i, idx) =>
            idx === targetIdx
              ? {
                  ...target,
                  variantName: next.variantName,
                  unitPrice: next.unitPrice,
                  totalPrice: next.unitPrice * target.quantity,
                }
              : i,
          );
        }

        applied = true;
        const subtotal = calculateSubtotal(newItems);
        return reconcileCartState({
          ...prev,
          items: newItems,
          subtotal,
          total: computeTotal(
            subtotal,
            prev.discount,
            prev.deliveryFee,
            prev.tax,
            prev.mealDealSavings,
          ),
        });
      });
      return applied;
    },
    []
  );

  const removeItem = useCallback((cartItemId: string) => {
    setState((prev) => removeItemInternal(prev, cartItemId));
  }, []);

  const clearCart = useCallback(() => {
    setState(() => defaultCartState);
    try {
      localStorage.removeItem(CART_STORAGE_KEY);
    } catch {
      // Silently fail
    }
  }, []);

  const dismissNotice = useCallback(() => {
    setState((prev) =>
      prev.notice ? { ...prev, notice: undefined } : prev,
    );
  }, []);

  const applyMealDeal = useCallback(
    async (
      deal: EnrichedMealDeal,
      quantity: number = 1,
      sourceParentCatalogItemId?: string,
      variantSelections?: Record<string, string>,
      itemSelections?: Record<string, string>,
    ): Promise<boolean> => {
      // Rule 17: Validate source parent is allowed by parentCatalogItemIds.
      if (
        sourceParentCatalogItemId &&
        !isParentAllowed(sourceParentCatalogItemId, deal.parentCatalogItemIds)
      ) {
        return false;
      }

      // Verify all qualifying items (including selected alternatives) are available.
      const allAllowedIds: string[] = [];
      for (const qi of deal.qualifyingItems) {
        allAllowedIds.push(qi.catalogItemId);
        if (qi.alternatives) {
          for (const alt of qi.alternatives) {
            allAllowedIds.push(alt.catalogItemId);
          }
        }
      }
      const verificationResult = await verifyCatalogItemIds(allAllowedIds);
      for (const id of allAllowedIds) {
        if (verificationResult[id] === false) {
          const qi = deal.qualifyingItems.find((q) => q.catalogItemId === id);
          const alt = deal.qualifyingItems.flatMap((q) => q.alternatives ?? []).find((a) => a.catalogItemId === id);
          toast.error("Meal deal unavailable", {
            description: `${(alt?.name ?? qi?.name) ?? "An item"} is no longer available.`,
          });
          return false;
        }
      }

      // Capture actual savings for toast (setState is synchronous).
      let computedSavings = deal.savings;

      setState((prev) => {
        const newItems = [...prev.items];
        const consumedQuantities: Record<string, number> = {};
        const consumedCartLineIds: string[] = [];
        const consumedVariants: Record<string, string> = {};
        const consumedItems: Record<string, string> = {};
        let actualIndividualTotal = 0;
        let totalSurcharge = 0;

        deal.qualifyingItems.forEach((qi, idx) => {
          const slotKey = String(idx);
          const needed = qi.quantity * quantity;
          let remaining = needed;

          // 1. Determine selected catalogItemId for this slot.
          const selectedCatalogItemId = itemSelections?.[slotKey] ?? qi.catalogItemId;
          consumedItems[slotKey] = selectedCatalogItemId;

          // 2. Determine selected product data: primary or alternative.
          const isAlternative = selectedCatalogItemId !== qi.catalogItemId;
          const selectedAlt = isAlternative
            ? qi.alternatives?.find((a) => a.catalogItemId === selectedCatalogItemId)
            : undefined;

          const selectedProductName = isAlternative && selectedAlt
            ? (selectedAlt.name ?? qi.name ?? "Qualifying Item")
            : (qi.name ?? "Qualifying Item");

          const selectedProductPrice = isAlternative && selectedAlt
            ? selectedAlt.price
            : (qi.price ?? 0);

          const selectedVariants = isAlternative && selectedAlt
            ? selectedAlt.variants
            : qi.variants;

          const selectedProductDefaultVariant = isAlternative && selectedAlt
            ? selectedAlt.defaultVariantName
            : qi.defaultVariantName;

          // 3. Determine selected variant using the selected product's own defaults.
          const selectedVariant =
            variantSelections?.[slotKey] ??
            selectedProductDefaultVariant ??
            "Default";
          consumedVariants[selectedCatalogItemId] = selectedVariant;

          // 4. Resolve variant price from the selected product's variants.
          const variantInfo = selectedVariants?.find(
            (v) => v.optionValue === selectedVariant,
          );
          const variantUnitPrice = variantInfo?.price ?? selectedProductPrice;

          // 5. Accumulate surcharge: difference between selected and base qualifying price.
          const basePrice = qi.basePrice ?? qi.price ?? 0;
          totalSurcharge += Math.max(0, variantUnitPrice - basePrice) * needed;

          // 6. Accumulate actual individual total from selected prices.
          actualIndividualTotal += variantUnitPrice * needed;

          // Find all standalone (non-deal) items matching this selected product + variant.
          for (let i = 0; i < newItems.length && remaining > 0; i++) {
            const ci = newItems[i];
            if (
              ci.catalogItemId === selectedCatalogItemId &&
              ci.variantName === selectedVariant &&
              !ci.mealDealId
            ) {
              const take = Math.min(ci.quantity, remaining);
              if (take === ci.quantity) {
                newItems[i] = {
                  ...ci,
                  mealDealId: deal._id,
                  mealDealName: deal.name,
                };
                consumedCartLineIds.push(ci.cartItemId ?? generateCartItemId());
              } else {
                const dealCartItemId = generateCartItemId();
                newItems[i] = {
                  ...ci,
                  quantity: ci.quantity - take,
                  totalPrice: ci.unitPrice * (ci.quantity - take),
                };
                newItems.push({
                  ...ci,
                  cartItemId: dealCartItemId,
                  quantity: take,
                  totalPrice: ci.unitPrice * take,
                  mealDealId: deal._id,
                  mealDealName: deal.name,
                });
                consumedCartLineIds.push(dealCartItemId);
              }
              remaining -= take;
            }
          }

          // Add any remaining shortfall as new deal-tagged items.
          // The line's BU is the deal's BU (server-validated same-BU for
          // all components) — never the cart's first BU, which misroutes
          // Kitchen-combo upgrades into Mart whenever a Mart line exists.
          if (remaining > 0) {
            const dealCartItemId = generateCartItemId();
            newItems.push(
              buildMealDealShortfallLine({
                cartItemId: dealCartItemId,
                catalogItemId: selectedCatalogItemId,
                name: selectedProductName,
                variantName: selectedVariant,
                quantity: remaining,
                unitPrice: variantUnitPrice,
                mealDealId: deal._id,
                mealDealName: deal.name,
                dealBusinessUnitId: deal.businessUnitId,
              }),
            );
            consumedCartLineIds.push(dealCartItemId);
          }

          consumedQuantities[selectedCatalogItemId] =
            (consumedQuantities[selectedCatalogItemId] ?? 0) + needed;
        });

        // Compute effective deal price with alternative surcharges and derive savings.
        const effectiveDealPrice = deal.dealPrice + totalSurcharge;
        const actualSavings = Math.max(0, actualIndividualTotal - effectiveDealPrice);
        computedSavings = actualSavings;

        // Track the applied meal deal with per-item consumed quantities
        const appliedDeal: CartAppliedMealDeal = {
          mealDealId: deal._id,
          name: deal.name,
          businessUnitId: deal.businessUnitId,
          dealPrice: deal.dealPrice,
          effectiveDealPrice,
          savings: actualSavings,
          quantity,
          consumedQuantities,
          consumedCartLineIds,
          ...(Object.keys(consumedVariants).length > 0
            ? { consumedVariants }
            : {}),
          ...(Object.keys(consumedItems).length > 0
            ? { consumedItems }
            : {}),
          applyToCombos: deal.applyToCombos,
          applyToPartyPacks: deal.applyToPartyPacks,
          ...(deal.parentCatalogItemIds
            ? { parentCatalogItemIds: deal.parentCatalogItemIds }
            : {}),
          ...(sourceParentCatalogItemId
            ? { sourceParentCatalogItemId }
            : {}),
        };

        const prevApplied = prev.appliedMealDeals ?? [];
        // Check if this deal is already applied (increment quantity and merge consumed quantities)
        const existingDealIndex = prevApplied.findIndex(
          (d) => d.mealDealId === deal._id
        );
        let newApplied: CartAppliedMealDeal[];
        if (existingDealIndex >= 0) {
          const existing = prevApplied[existingDealIndex];
          const mergedConsumed: Record<string, number> = {
            ...existing.consumedQuantities,
          };
          for (const [key, val] of Object.entries(consumedQuantities)) {
            mergedConsumed[key] = (mergedConsumed[key] ?? 0) + val;
          }
          newApplied = prevApplied.map((d, i) =>
            i === existingDealIndex
              ? {
                  ...d,
                  quantity: d.quantity + quantity,
                  consumedQuantities: mergedConsumed,
                  consumedCartLineIds: [...(d.consumedCartLineIds ?? []), ...consumedCartLineIds],
                  consumedVariants: {
                    ...(d.consumedVariants ?? {}),
                    ...consumedVariants,
                  },
                  consumedItems: {
                    ...(d.consumedItems ?? {}),
                    ...consumedItems,
                  },
                }
              : d
          );
        } else {
          newApplied = [...prevApplied, appliedDeal];
        }

        const subtotal = calculateSubtotal(newItems);
        const businessUnitIds = prev.businessUnitIds.includes(Object.keys(consumedQuantities ?? {})[0] ?? "")
          ? prev.businessUnitIds
          : prev.businessUnitIds;
        const mealDealSavings = computeMealDealSavings(newApplied);

        return {
          ...prev,
          items: newItems,
          businessUnitIds,
          appliedMealDeals: newApplied,
          subtotal,
          total: computeTotal(subtotal, prev.discount, prev.deliveryFee, prev.tax, mealDealSavings),
          mealDealSavings,
        };
      });

      toast.success(`${deal.name} applied!`, {
        description: `You're saving ${new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(computedSavings * quantity)}`,
      });

      return true;
    },
    [],
  );

  const allocateExistingMealDeal = useCallback(
    async (deal: EnrichedMealDeal, sourceParentCatalogItemId?: string): Promise<boolean> => {
      // Rule 17: Validate source parent is allowed by parentCatalogItemIds.
      if (
        sourceParentCatalogItemId &&
        !isParentAllowed(sourceParentCatalogItemId, deal.parentCatalogItemIds)
      ) {
        return false;
      }

      for (const qi of deal.qualifyingItems) {
        const allowedIds = [qi.catalogItemId, ...(qi.alternatives?.map((a) => a.catalogItemId) ?? [])];
        const result = await verifyCatalogItemIds(allowedIds);
        for (const id of allowedIds) {
          if (result[id] === false) {
            const alt = qi.alternatives?.find((a) => a.catalogItemId === id);
            toast.error("Meal deal unavailable", {
              description: `${alt?.name ?? qi.name} is no longer available.`,
            });
            return false;
          }
        }
      }

      // Capture actual savings for toast (setState is synchronous).
      let allocComputedSavings = deal.savings;

      setState((prev) => {
        // Find existing qualifying items (not already part of a deal).
        // Consider primary catalogItemId AND alternatives for each slot.
        const availableByQi: Array<{
          qi: (typeof deal.qualifyingItems)[number];
          indices: number[];
        }> = [];

        for (const qi of deal.qualifyingItems) {
          const allowedIds = [qi.catalogItemId, ...(qi.alternatives?.map((a) => a.catalogItemId) ?? [])];
          const indices: number[] = [];
          for (let i = 0; i < prev.items.length; i++) {
            const ci = prev.items[i];
            if (
              allowedIds.includes(ci.catalogItemId) &&
              !ci.mealDealId
            ) {
              indices.push(i);
            }
          }
          availableByQi.push({ qi, indices });
        }

        // How many complete sets can we form?
        let setsAvailable = Infinity;
        for (const { qi, indices } of availableByQi) {
          const totalAvailable = indices.reduce(
            (sum, idx) => sum + prev.items[idx].quantity,
            0,
          );
          setsAvailable = Math.min(
            setsAvailable,
            Math.floor(totalAvailable / qi.quantity),
          );
        }

        if (setsAvailable <= 0 || setsAvailable === Infinity) {
          return prev; // nothing to allocate
        }

        // Allocate exactly 1 set per Apply click (Rule 3: existing quantities only).
        const setsToAllocate = 1;
        const newItems = [...prev.items];
        const consumedQuantities: Record<string, number> = {};
        const consumedCartLineIds: string[] = [];
        const consumedVariants: Record<string, string> = {};
        const consumedItems: Record<string, string> = {};
        let allocIndividualTotal = 0;
        let allocTotalSurcharge = 0;

        deal.qualifyingItems.forEach((qi, idx) => {
          const slotKey = String(idx);
          const allowedIds = [qi.catalogItemId, ...(qi.alternatives?.map((a) => a.catalogItemId) ?? [])];
          const indices = availableByQi[idx]?.indices ?? [];

          let remaining = qi.quantity * setsToAllocate;
          for (const idx of indices) {
            if (remaining <= 0) break;
            const item = newItems[idx];
            const take = Math.min(item.quantity, remaining);
            if (take === item.quantity) {
              newItems[idx] = {
                ...item,
                mealDealId: deal._id,
                mealDealName: deal.name,
              };
              consumedCartLineIds.push(item.cartItemId ?? generateCartItemId());
            } else {
              const dealCartItemId = generateCartItemId();
              newItems[idx] = {
                ...item,
                quantity: item.quantity - take,
                totalPrice: item.unitPrice * (item.quantity - take),
              };
              newItems.push({
                ...item,
                cartItemId: dealCartItemId,
                quantity: take,
                totalPrice: item.unitPrice * take,
                mealDealId: deal._id,
                mealDealName: deal.name,
              });
              consumedCartLineIds.push(dealCartItemId);
            }
            remaining -= take;

            // Track which product was actually consumed for this slot.
            if (!consumedItems[slotKey]) {
              consumedItems[slotKey] = item.catalogItemId;
              consumedVariants[item.catalogItemId] = item.variantName;
              consumedQuantities[item.catalogItemId] = (consumedQuantities[item.catalogItemId] ?? 0) + take;
            } else {
              consumedQuantities[item.catalogItemId] = (consumedQuantities[item.catalogItemId] ?? 0) + take;
            }

            // Accumulate surcharge: difference between consumed item price and base qualifying price.
            const basePrice = qi.basePrice ?? qi.price ?? 0;
            allocTotalSurcharge += Math.max(0, item.unitPrice - basePrice) * take;

            // Accumulate actual individual total from the consumed items' prices.
            allocIndividualTotal += item.unitPrice * take;
          }
        });

        // Compute effective deal price with alternative surcharges and derive savings.
        const allocEffectiveDealPrice = deal.dealPrice + allocTotalSurcharge;
        const allocActualSavings = Math.max(0, allocIndividualTotal - allocEffectiveDealPrice);
        allocComputedSavings = allocActualSavings;

        const appliedDeal: CartAppliedMealDeal = {
          mealDealId: deal._id,
          name: deal.name,
          businessUnitId: deal.businessUnitId,
          dealPrice: deal.dealPrice,
          effectiveDealPrice: allocEffectiveDealPrice,
          savings: allocActualSavings,
          quantity: setsToAllocate,
          consumedQuantities,
          consumedCartLineIds,
          ...(Object.keys(consumedVariants).length > 0
            ? { consumedVariants }
            : {}),
          ...(Object.keys(consumedItems).length > 0
            ? { consumedItems }
            : {}),
          applyToCombos: deal.applyToCombos,
          applyToPartyPacks: deal.applyToPartyPacks,
          ...(deal.parentCatalogItemIds
            ? { parentCatalogItemIds: deal.parentCatalogItemIds }
            : {}),
          ...(sourceParentCatalogItemId
            ? { sourceParentCatalogItemId }
            : {}),
        };

        const prevApplied = prev.appliedMealDeals ?? [];
        const existingDealIndex = prevApplied.findIndex(
          (d) => d.mealDealId === deal._id,
        );
        let newApplied: CartAppliedMealDeal[];
        if (existingDealIndex >= 0) {
          const existing = prevApplied[existingDealIndex];
          const mergedConsumed: Record<string, number> = {
            ...existing.consumedQuantities,
          };
          for (const [key, val] of Object.entries(consumedQuantities)) {
            mergedConsumed[key] = (mergedConsumed[key] ?? 0) + val;
          }
          newApplied = prevApplied.map((d, i) =>
            i === existingDealIndex
              ? {
                  ...d,
                  quantity: d.quantity + setsToAllocate,
                  consumedQuantities: mergedConsumed,
                  consumedCartLineIds: [...(d.consumedCartLineIds ?? []), ...consumedCartLineIds],
                  consumedVariants: {
                    ...(d.consumedVariants ?? {}),
                    ...consumedVariants,
                  },
                  consumedItems: {
                    ...(d.consumedItems ?? {}),
                    ...consumedItems,
                  },
                }
              : d,
          );
        } else {
          newApplied = [...prevApplied, appliedDeal];
        }

        const subtotal = calculateSubtotal(newItems);
        const mealDealSavings = computeMealDealSavings(newApplied);
        return {
          ...prev,
          items: newItems,
          appliedMealDeals: newApplied,
          subtotal,
          total: computeTotal(subtotal, prev.discount, prev.deliveryFee, prev.tax, mealDealSavings),
          mealDealSavings,
        };
      });

      toast.success(`${deal.name} applied!`, {
        description: `You're saving ${new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR" }).format(allocComputedSavings)}`,
      });

      return true;
    },
    [],
  );

  const removeMealDeal = useCallback(
    (mealDealId: string) => {
      setState((prev) => {
        // Strip mealDealId/mealDealName from allocated items (keep them as
        // normal solo products). Items that were added by Path A and have no
        // standalone presence should be removed — but allocated items
        // (Smart Detection) were pre-existing and must be preserved.
        const newItems = prev.items
          .map((item) => {
            if (item.mealDealId === mealDealId) {
              const { mealDealId: _m, mealDealName: _n, ...rest } = item;
              return rest;
            }
            return item;
          })
          .filter((item) => {
            // After stripping, if an item would be a duplicate (same
            // catalogItemId + variantName, both without mealDealId), merge
            // quantities into the first occurrence.
            return true;
          });

        // Merge duplicates that resulted from stripping deal markers
        const merged: CartItem[] = [];
        for (const item of newItems) {
          const existingIdx = merged.findIndex(
            (m) =>
              m.catalogItemId === item.catalogItemId &&
              m.variantName === item.variantName &&
              !("mealDealId" in m && m.mealDealId),
          );
          if (existingIdx >= 0 && !("mealDealId" in item && item.mealDealId)) {
            merged[existingIdx] = {
              ...merged[existingIdx],
              quantity: merged[existingIdx].quantity + item.quantity,
              totalPrice:
                merged[existingIdx].unitPrice *
                (merged[existingIdx].quantity + item.quantity),
            };
          } else {
            merged.push(item);
          }
        }

        const newApplied = (prev.appliedMealDeals ?? []).filter(
          (d) => d.mealDealId !== mealDealId,
        );

        const businessUnitIds =
          merged.length > 0
            ? Array.from(new Set(merged.map((item) => item.businessUnitId)))
            : [];

        const subtotal = calculateSubtotal(merged);
        const validApplied = newApplied.length > 0 ? newApplied : undefined;
        const mealDealSavings = computeMealDealSavings(validApplied);
        return {
          ...prev,
          items: merged,
          businessUnitIds,
          appliedMealDeals: validApplied,
          subtotal,
          total: computeTotal(subtotal, prev.discount, prev.deliveryFee, prev.tax, mealDealSavings),
          mealDealSavings,
        };
      });
    },
    [],
  );

  const itemCount = cart.items.reduce((sum, item) => sum + item.quantity, 0);

  const removeByBusinessUnit = useCallback((businessUnitId: string) => {
    setState((prev) => {
      const remaining = prev.items.filter(
        (item) => item.businessUnitId !== businessUnitId,
      );
      if (remaining.length === prev.items.length) return prev; // nothing removed
      const businessUnitIds = remaining.length > 0
        ? Array.from(new Set(remaining.map((item) => item.businessUnitId)))
        : [];
      const subtotal = calculateSubtotal(remaining);
      return reconcileCartState({
        ...prev,
        items: remaining,
        businessUnitIds,
        subtotal,
        total: computeTotal(subtotal, prev.discount, prev.deliveryFee, prev.tax),
      });
    });
  }, []);

  return {
    cart,
    addItem,
    updateQuantity,
    updateVariant,
    removeItem,
    clearCart,
    dismissNotice,
    applyMealDeal,
    allocateExistingMealDeal,
    removeMealDeal,
    removeByBusinessUnit,
    itemCount,
  };
}

// Internal helper to avoid recreating the logic
function removeItemInternal(
  prev: CartState,
  cartItemId: string,
): CartState {
  const newItems = prev.items.filter(
    (item) => item.cartItemId !== cartItemId,
  );

  // Merge duplicate standalone items (same catalogItemId + variantName, no dealId)
  // that may result from stripping deal markers.
  const merged: CartItem[] = [];
  for (const item of newItems) {
    if (item.mealDealId) {
      merged.push(item);
      continue;
    }
    const existingIdx = merged.findIndex(
      (m) =>
        m.catalogItemId === item.catalogItemId &&
        m.variantName === item.variantName &&
        !m.mealDealId,
    );
    if (existingIdx >= 0) {
      merged[existingIdx] = {
        ...merged[existingIdx],
        quantity: merged[existingIdx].quantity + item.quantity,
        totalPrice:
          merged[existingIdx].unitPrice *
          (merged[existingIdx].quantity + item.quantity),
      };
    } else {
      merged.push(item);
    }
  }

  const businessUnitIds =
    merged.length > 0
      ? Array.from(new Set(merged.map((item) => item.businessUnitId)))
      : [];
  const subtotal = calculateSubtotal(merged);

  // reconcileCartState handles all deal invalidation: parent removal,
  // qualifying item removal, quantity sufficiency, parent quantity cap,
  // deal marker stripping, consumedCartLineIds rebuild, and
  // mealDealSavings computation.
  return reconcileCartState({
    ...prev,
    items: merged,
    businessUnitIds,
    subtotal,
    total: computeTotal(subtotal, prev.discount, prev.deliveryFee, prev.tax),
  });
}