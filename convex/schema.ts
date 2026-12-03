// ============================================================================
// MB CRUNCHY - Convex Database Schema (v1.2 + Auth)
// Unified schema: auth tables + all business tables
// ============================================================================

import { authTables } from "@convex-dev/auth/server";
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

// ============================================================================
// AUTH TABLES (from @convex-dev/auth)
// ============================================================================

// Auth tables are spread in the defineSchema call below

// ============================================================================
// BUSINESS UNITS
// ============================================================================

const businessUnits = defineTable({
  name: v.string(),
  slug: v.string(),
  logo: v.optional(v.string()),
  banner: v.optional(v.string()),
  coverImage: v.optional(v.string()),
  icon: v.optional(v.string()),
  iconName: v.optional(v.string()),
  // Catalog mode determines which category catalog to use for this BU.
  // "food" = prepared meals / restaurant style
  // "grocery" = packaged goods / supermarket style
  // Undefined defaults to "food" for legacy records.
  catalogMode: v.optional(v.union(
    v.literal("food"),
    v.literal("grocery"),
  )),
  // Override label for the "products" tab on the BU page. e.g. "Solo Meals".
  catalogLabel: v.optional(v.string()),
  description: v.optional(v.string()),
  themeColor: v.string(),
  secondaryColor: v.optional(v.string()),
  homepageVisible: v.boolean(),
  displayOrder: v.number(),
  status: v.union(v.literal("active"), v.literal("inactive"), v.literal("archived")),
  enableCombos: v.boolean(),
  enablePartyPacks: v.boolean(),
  enableOffers: v.boolean(),
  enableSearch: v.boolean(),
  enableCheckout: v.boolean(),
  enableDelivery: v.boolean(),
  enablePickup: v.boolean(),
  // Delivery serviceability mode — determines how delivery availability is checked.
  // "coordinate_radius" = Kitchen model (origin + radius, Haversine check)
  // "pincode_region"    = Mart model (destination pincode, courier-based)
  // "manual"            = Custom/manual serviceability
  // Undefined on existing records defaults to "coordinate_radius" at runtime.
  serviceabilityMode: v.optional(v.union(
    v.literal("coordinate_radius"),
    v.literal("pincode_region"),
    v.literal("manual"),
  )),
  // Kitchen delivery origin and radius — optional, per-BU.
  originLatitude: v.optional(v.number()),
  originLongitude: v.optional(v.number()),
  deliveryRadiusKm: v.optional(v.number()),
  createdAt: v.number(),
  updatedAt: v.number(),
  deletedAt: v.optional(v.number()),
})
  .index("by_slug", ["slug"])
  .index("by_status", ["status"])
  .index("by_homepage_visible", ["homepageVisible", "displayOrder"]);

// ============================================================================
// CATEGORIES
// ============================================================================

const categories = defineTable({
  businessUnitId: v.id("businessUnits"),
  name: v.string(),
  slug: v.string(),
  description: v.optional(v.string()),
  images: v.array(v.string()),
  coverImage: v.optional(v.string()),
  thumbnail: v.optional(v.string()),
  displayOrder: v.number(),
  status: v.union(v.literal("active"), v.literal("inactive"), v.literal("archived")),
  metaTitle: v.optional(v.string()),
  metaDescription: v.optional(v.string()),
  metaKeywords: v.optional(v.string()),
  canonicalUrl: v.optional(v.string()),
  createdAt: v.number(),
  updatedAt: v.number(),
  deletedAt: v.optional(v.number()),
})
  .index("by_business_unit", ["businessUnitId", "displayOrder"])
  .index("by_business_unit_slug", ["businessUnitId", "slug"])
  .index("by_status", ["status"]);

// ============================================================================
// PRODUCTS (Catalog only — stock moved to inventory)
// ============================================================================

const productVariants = v.object({
  optionName: v.string(),
  optionValue: v.string(),
  price: v.number(),
  compareAtPrice: v.optional(v.number()),
  sku: v.optional(v.string()),
  barcode: v.optional(v.string()),
  stock: v.optional(v.number()),
  costPrice: v.optional(v.number()),
  taxPercentage: v.optional(v.number()),
  image: v.optional(v.string()),
  minOrderQty: v.optional(v.number()),
  isDefault: v.boolean(),
  sortOrder: v.number(),
  active: v.boolean(),
  netWeightGrams: v.optional(v.number()),
  volumeMl: v.optional(v.number()),
});

const products = defineTable({
  businessUnitId: v.id("businessUnits"),
  categoryId: v.id("categories"),
  name: v.string(),
  slug: v.string(),
  description: v.optional(v.string()),
  images: v.array(v.string()),
  coverImage: v.optional(v.string()),
  thumbnail: v.optional(v.string()),
  variants: v.array(productVariants),
  tags: v.array(v.string()),
  sku: v.optional(v.string()),
  stockQuantity: v.optional(v.number()),
  unit: v.optional(v.union(v.literal("pcs"), v.literal("kg"), v.literal("litre"), v.literal("pack"), v.literal("dozen"), v.literal("box"))),
  vegNonVeg: v.optional(v.union(v.literal("veg"), v.literal("non-veg"))),
  taxPercentage: v.optional(v.number()),
  // Shipping metadata — used for courier-based delivery (MB Mart).
  // weightGrams: required for courier rate calculation when shippable.
  // dimensions: optional, used for volumetric weight.
  // shippable: whether this product can be shipped via courier (default true).
  weightGrams: v.optional(v.number()),
  lengthCm: v.optional(v.number()),
  widthCm: v.optional(v.number()),
  heightCm: v.optional(v.number()),
  shippable: v.optional(v.boolean()),
  available: v.boolean(),
  metaTitle: v.optional(v.string()),
  metaDescription: v.optional(v.string()),
  metaKeywords: v.optional(v.string()),
  canonicalUrl: v.optional(v.string()),
  status: v.union(v.literal("active"), v.literal("inactive"), v.literal("archived")),
  featured: v.boolean(),
  displayOrder: v.number(),
  createdAt: v.number(),
  updatedAt: v.number(),
  deletedAt: v.optional(v.number()),
})
  .index("by_business_unit", ["businessUnitId", "displayOrder"])
  .index("by_category", ["categoryId", "displayOrder"])
  .index("by_slug_in_business_unit", ["businessUnitId", "slug"])
  .index("by_status", ["status"])
  .index("by_featured", ["businessUnitId", "featured"])
  .index("by_tags", ["tags"]);

// ============================================================================
// COMBOS
// ============================================================================

const comboItems = v.object({
  catalogItemId: v.id("catalogItems"),
  quantity: v.number(),
});

const combos = defineTable({
  businessUnitId: v.id("businessUnits"),
  name: v.string(),
  slug: v.string(),
  description: v.optional(v.string()),
  images: v.array(v.string()),
  coverImage: v.optional(v.string()),
  thumbnail: v.optional(v.string()),
  items: v.array(comboItems),
  price: v.number(),
  compareAtPrice: v.optional(v.number()),
  savingsPercentage: v.optional(v.number()),
  status: v.union(v.literal("active"), v.literal("inactive"), v.literal("archived")),
  featured: v.boolean(),
  displayOrder: v.number(),
  metaTitle: v.optional(v.string()),
  metaDescription: v.optional(v.string()),
  metaKeywords: v.optional(v.string()),
  canonicalUrl: v.optional(v.string()),
  settings: v.optional(v.any()),
  createdAt: v.number(),
  updatedAt: v.number(),
  deletedAt: v.optional(v.number()),
})
  .index("by_business_unit", ["businessUnitId", "displayOrder"])
  .index("by_slug_in_business_unit", ["businessUnitId", "slug"])
  .index("by_status", ["status"])
  .index("by_featured", ["businessUnitId", "featured"]);

// ============================================================================
// PARTY PACKS
// ============================================================================

const partyPackItems = v.object({
  catalogItemId: v.id("catalogItems"),
  quantity: v.number(),
});

const partyPacks = defineTable({
  businessUnitId: v.id("businessUnits"),
  name: v.string(),
  slug: v.string(),
  description: v.optional(v.string()),
  images: v.array(v.string()),
  coverImage: v.optional(v.string()),
  thumbnail: v.optional(v.string()),
  items: v.array(partyPackItems),
  minServings: v.number(),
  maxServings: v.number(),
  price: v.number(),
  compareAtPrice: v.optional(v.number()),
  status: v.union(v.literal("active"), v.literal("inactive"), v.literal("archived")),
  featured: v.boolean(),
  displayOrder: v.number(),
  metaTitle: v.optional(v.string()),
  metaDescription: v.optional(v.string()),
  metaKeywords: v.optional(v.string()),
  canonicalUrl: v.optional(v.string()),
  createdAt: v.number(),
  updatedAt: v.number(),
  deletedAt: v.optional(v.number()),
})
  .index("by_business_unit", ["businessUnitId", "displayOrder"])
  .index("by_slug_in_business_unit", ["businessUnitId", "slug"])
  .index("by_status", ["status"])
  .index("by_featured", ["businessUnitId", "featured"]);

// ============================================================================
// CATALOG ITEMS (Unified index)
// ============================================================================

const catalogItems = defineTable({
  businessUnitId: v.id("businessUnits"),
  itemType: v.union(v.literal("product"), v.literal("combo"), v.literal("partyPack")),
  sourceId: v.string(),
  name: v.string(),
  slug: v.string(),
  description: v.optional(v.string()),
  price: v.number(),
  compareAtPrice: v.optional(v.number()),
  coverImage: v.optional(v.string()),
  thumbnail: v.optional(v.string()),
  tags: v.array(v.string()),
  status: v.union(v.literal("active"), v.literal("inactive"), v.literal("archived")),
  featured: v.boolean(),
  displayOrder: v.number(),
  metaTitle: v.optional(v.string()),
  metaDescription: v.optional(v.string()),
  metaKeywords: v.optional(v.string()),
  canonicalUrl: v.optional(v.string()),
  // Tax data for invoicing. Set in Admin > GST Setup; the catalog sync never
  // overwrites these. Prices are tax-inclusive (GST is carved out of the price).
  hsnCode: v.optional(v.string()),
  gstRatePercent: v.optional(v.number()),
  createdAt: v.number(),
  updatedAt: v.number(),
  deletedAt: v.optional(v.number()),
})
  .index("by_business_unit", ["businessUnitId", "displayOrder"])
  .index("by_slug_in_business_unit", ["businessUnitId", "slug"])
  .index("by_source", ["sourceId"])
  .index("by_item_type", ["itemType"])
  .index("by_status", ["status"])
  .index("by_featured", ["businessUnitId", "featured"])
  .index("by_tags", ["tags"]);

// ============================================================================
// INVENTORY (Separate from Catalog)
// ============================================================================

const inventory = defineTable({
  catalogItemId: v.id("catalogItems"),
  businessUnitId: v.id("businessUnits"),
  variantName: v.string(),
  sku: v.optional(v.string()),
  stockQuantity: v.number(),
  reservedStock: v.number(),
  available: v.boolean(),
  lowStockAlert: v.optional(v.number()),
  costPrice: v.optional(v.number()),
  supplier: v.optional(v.string()),
  barcode: v.optional(v.string()),
  lastRestocked: v.optional(v.number()),
  expiryDate: v.optional(v.number()),
  location: v.optional(v.string()),
  createdAt: v.number(),
  updatedAt: v.number(),
  deletedAt: v.optional(v.number()),
})
  .index("by_catalog_item", ["catalogItemId"])
  .index("by_business_unit", ["businessUnitId"])
  .index("by_sku", ["sku"])
  .index("by_available", ["available"])
  .index("by_barcode", ["barcode"]);

// ============================================================================
// STOCK MOVEMENTS (Audit trail for all inventory changes)
// ============================================================================

const stockMovements = defineTable({
  inventoryId: v.id("inventory"),
  businessUnitId: v.id("businessUnits"),
  type: v.union(
    v.literal("adjustment"),
    v.literal("reservation"),
    v.literal("reservation_release"),
    v.literal("deduction"),
    v.literal("restoration"),
    v.literal("restock"),
  ),
  quantity: v.number(),
  previousStock: v.number(),
  newStock: v.number(),
  reason: v.optional(v.string()),
  orderId: v.optional(v.id("orders")),
  performedBy: v.optional(v.string()),
  createdAt: v.number(),
})
  .index("by_inventory", ["inventoryId"])
  .index("by_business_unit", ["businessUnitId", "createdAt"])
  .index("by_order", ["orderId"])
  .index("by_type", ["type"]);

// ============================================================================
// OFFERS
// ============================================================================

const offers = defineTable({
  businessUnitId: v.id("businessUnits"),
  title: v.string(),
  description: v.optional(v.string()),
  code: v.optional(v.string()),
  discountType: v.union(v.literal("percentage"), v.literal("fixed")),
  discountValue: v.number(),
  minOrderValue: v.optional(v.number()),
  maxDiscount: v.optional(v.number()),
  startsAt: v.number(),
  endsAt: v.number(),
  applicableCatalogItemIds: v.array(v.id("catalogItems")),
  applicableCategoryIds: v.array(v.id("categories")),
  usageLimit: v.optional(v.number()),
  usedCount: v.number(),
  displayOrder: v.number(),
  status: v.union(v.literal("active"), v.literal("inactive"), v.literal("archived")),
  banner: v.optional(v.string()),
  settings: v.optional(v.any()),
  createdAt: v.number(),
  updatedAt: v.number(),
  deletedAt: v.optional(v.number()),
})
  .index("by_business_unit", ["businessUnitId", "displayOrder"])
  .index("by_code", ["code"])
  .index("by_status", ["status"])
  .index("by_active_period", ["startsAt", "endsAt"]);

// ============================================================================
// MEAL DEALS (Configurable promotional bundles)
// ============================================================================

const mealDealQualifyingItem = v.object({
  catalogItemId: v.id("catalogItems"),
  quantity: v.number(),
  alternatives: v.optional(v.array(v.id("catalogItems"))),
});

const mealDeals = defineTable({
  businessUnitId: v.id("businessUnits"),
  name: v.string(),
  status: v.union(v.literal("active"), v.literal("inactive")),
  dealPrice: v.number(),
  qualifyingItems: v.array(mealDealQualifyingItem),
  applyToCombos: v.boolean(),
  applyToPartyPacks: v.boolean(),
  parentCatalogItemIds: v.optional(v.array(v.id("catalogItems"))),
  cartSmartDetection: v.boolean(),
  displayOrder: v.number(),
  createdAt: v.number(),
  updatedAt: v.number(),
  deletedAt: v.optional(v.number()),
})
  .index("by_business_unit", ["businessUnitId", "displayOrder"])
  .index("by_status", ["status"]);

// ============================================================================
// DELIVERY POLICIES (Global — not BU-owned)
// ============================================================================

const deliveryPolicies = defineTable({
  name: v.string(),
  scope: v.union(v.literal("global")),
  serviceType: v.union(v.literal("local"), v.literal("manual")),
  status: v.union(v.literal("active"), v.literal("inactive")),
  feeType: v.union(v.literal("fixed"), v.literal("quote")),
  fixedFee: v.optional(v.number()),
  minimumOrder: v.optional(v.number()),
  freeDeliveryThreshold: v.optional(v.number()),
  estimatedMinutes: v.optional(v.number()),
  radius: v.optional(v.number()),
  requiresQuote: v.boolean(),
  instructions: v.optional(v.string()),
  createdAt: v.number(),
  updatedAt: v.number(),
  deletedAt: v.optional(v.number()),
});

// ============================================================================
// ORDERS
// ============================================================================

const orderItems = v.object({
  catalogItemId: v.id("catalogItems"),
  itemType: v.union(v.literal("product"), v.literal("combo"), v.literal("partyPack")),
  name: v.string(),
  variantName: v.string(),
  quantity: v.number(),
  unitPrice: v.number(),
  totalPrice: v.number(),
  image: v.optional(v.string()),
});

const orders = defineTable({
  businessUnitId: v.id("businessUnits"),
  orderNumber: v.string(),
  customerId: v.optional(v.id("customers")),
  customerName: v.string(),
  customerPhone: v.string(),
  customerEmail: v.optional(v.string()),
  items: v.array(orderItems),
  subtotal: v.number(),
  discount: v.number(),
  deliveryFee: v.number(),
  tax: v.number(),
  total: v.number(),
  orderType: v.union(v.literal("delivery"), v.literal("pickup")),
  deliveryType: v.optional(v.union(v.literal("local"), v.literal("outside_area"))),
  deliveryAddress: v.optional(v.string()),
  deliveryZoneId: v.optional(v.id("deliveryZones")),
  deliveryNotes: v.optional(v.string()),
  // Destination pincode — required for Mart courier delivery, optional for Kitchen.
  destinationPincode: v.optional(v.string()),
  destinationCity: v.optional(v.string()),
  destinationState: v.optional(v.string()),
  deliveryQuoteRequired: v.optional(v.boolean()),
  deliveryQuoteStatus: v.optional(
    v.union(
      v.literal("pending"),
      v.literal("quoted"),
      v.literal("accepted"),
      v.literal("rejected")
    )
  ),
  deliveryQuoteAmount: v.optional(v.number()),
  deliveryQuoteNotes: v.optional(v.string()),
  deliveryQuoteUpdatedAt: v.optional(v.number()),
  status: v.union(
    v.literal("awaiting_payment"), v.literal("pending"), v.literal("confirmed"), v.literal("preparing"),
    v.literal("ready"), v.literal("out_for_delivery"), v.literal("delivered"),
    v.literal("cancelled"), v.literal("refunded")
  ),
  paymentStatus: v.union(
    v.literal("pending"), v.literal("paid"), v.literal("failed"), v.literal("refunded")
  ),
  paymentMethod: v.optional(v.string()),
  paymentReference: v.optional(v.string()),
  razorpayOrderId: v.optional(v.string()),
  razorpayKeyId: v.optional(v.string()),
  razorpayOrderClaim: v.optional(v.object({
    id: v.string(),
    expiresAt: v.number(),
  })),
  razorpayPaymentId: v.optional(v.string()),
  razorpaySignature: v.optional(v.string()),
  offerId: v.optional(v.id("offers")),
  offerCode: v.optional(v.string()),
  loyaltyPointsToRedeem: v.optional(v.number()),
  idempotencyKey: v.optional(v.string()),
  // Marketing attribution (Phase 1) — first-touch campaign parameters captured
  // on the landing page and passed through checkout. Purely informational:
  // never used for pricing, payment, inventory or authorization decisions.
  utmSource: v.optional(v.string()),
  utmMedium: v.optional(v.string()),
  utmCampaign: v.optional(v.string()),
  utmTerm: v.optional(v.string()),
  utmContent: v.optional(v.string()),
  gclid: v.optional(v.string()),
  // Analytics (Phase 1) — order-level purchase-event recording state. Set to
  // "pending" atomically with payment finalization, then "recorded" once the
  // purchase event is written. Undefined for orders created before this
  // feature. The recovery cron retries any order left "pending".
  purchaseAnalyticsState: v.optional(
    v.union(v.literal("pending"), v.literal("recorded"))
  ),
  // Shipping snapshot (26D-2) — frozen at order creation, immutable.
  shippingZoneId: v.optional(v.id("shippingZones")),
  shippingZoneName: v.optional(v.string()),
  shippingActualWeightGrams: v.optional(v.number()),
  shippingRateId: v.optional(v.id("shippingRates")),
  shippingRateName: v.optional(v.string()),
  terminalAt: v.optional(v.number()),
  createdAt: v.number(),
  updatedAt: v.number(),
  deletedAt: v.optional(v.number()),
})
  .index("by_business_unit", ["businessUnitId"])
  .index("by_order_number", ["orderNumber"])
  .index("by_customer", ["customerId"])
  .index("by_status", ["status"])
  .index("by_phone", ["customerPhone"])
  .index("by_idempotency_key", ["idempotencyKey"])
  .index("by_razorpayOrderId", ["razorpayOrderId"])
  .index("by_razorpayPaymentId", ["razorpayPaymentId"])
  .index("by_purchase_analytics_state", ["purchaseAnalyticsState"]);

// ============================================================================
// ORDER ACTIVITIES (Audit timeline for the order lifecycle)
// ============================================================================

const orderActivities = defineTable({
  orderId: v.id("orders"),
  businessUnitId: v.id("businessUnits"),
  action: v.union(
    v.literal("order_created"),
    v.literal("payment_pending"),
    v.literal("payment_verified"),
    v.literal("payment_failed"),
    v.literal("order_accepted"),
    v.literal("preparing"),
    v.literal("ready"),
    v.literal("out_for_delivery"),
    v.literal("delivered"),
    v.literal("cancelled"),
    v.literal("refund_initiated"),
    v.literal("refund_completed"),
    v.literal("manual_status_change"),
    v.literal("inventory_reserved"),
    v.literal("inventory_released"),
    v.literal("note_added"),
    v.literal("note_updated"),
    v.literal("note_deleted"),
  ),
  previousValue: v.optional(v.string()),
  newValue: v.optional(v.string()),
  actor: v.string(),
  actorId: v.optional(v.string()),
  visibleToCustomer: v.boolean(),
  createdAt: v.number(),
})
  .index("by_order", ["orderId", "createdAt"])
  .index("by_business_unit", ["businessUnitId", "createdAt"]);

// ============================================================================
// ORDER NOTES (Internal, admin-only)
// ============================================================================

const orderNotes = defineTable({
  orderId: v.id("orders"),
  businessUnitId: v.id("businessUnits"),
  author: v.string(),
  authorId: v.optional(v.string()),
  note: v.string(),
  createdAt: v.number(),
  updatedAt: v.number(),
  deletedAt: v.optional(v.number()),
})
  .index("by_order", ["orderId", "createdAt"]);

// ============================================================================
// CUSTOMERS
// ============================================================================

const customers = defineTable({
  authUserId: v.optional(v.string()),
  name: v.string(),
  email: v.optional(v.string()),
  phone: v.optional(v.string()),
  totalOrders: v.number(),
  totalSpent: v.number(),
  lastOrderAt: v.optional(v.number()),
  notes: v.optional(v.string()),
  status: v.union(v.literal("active"), v.literal("inactive"), v.literal("archived")),
  createdAt: v.number(),
  updatedAt: v.number(),
  deletedAt: v.optional(v.number()),
})
  .index("by_auth_user", ["authUserId"])
  .index("by_email", ["email"])
  .index("by_phone", ["phone"])
  .index("by_status", ["status"]);

// ============================================================================
// CUSTOMER ADDRESSES (Separate collection)
// ============================================================================

const addresses = defineTable({
  customerId: v.id("customers"),
  label: v.string(),
  address: v.string(),
  city: v.optional(v.string()),
  state: v.optional(v.string()),
  zipCode: v.optional(v.string()),
  landmark: v.optional(v.string()),
  deliveryInstructions: v.optional(v.string()),
  deliveryZone: v.optional(v.string()),
  isDefault: v.boolean(),
  latitude: v.optional(v.number()),
  longitude: v.optional(v.number()),
  createdAt: v.number(),
  updatedAt: v.number(),
  deletedAt: v.optional(v.number()),
})
  .index("by_customer", ["customerId"])
  .index("by_default", ["customerId", "isDefault"]);

// ============================================================================
// LOYALTY SETTINGS (Single record — configurable loyalty program)
// ============================================================================

const loyaltySettings = defineTable({
  pointsPerRupee: v.number(),
  rupeesPerPointRedemption: v.number(),
  minRedeemPoints: v.number(),
  maxRedeemPercentOfOrder: v.number(),
  tierThresholds: v.object({
    silver: v.number(),
    gold: v.number(),
    platinum: v.number(),
  }),
  tierMultipliers: v.object({
    bronze: v.number(),
    silver: v.number(),
    gold: v.number(),
    platinum: v.number(),
  }),
  pointsExpiryDays: v.optional(v.number()),
  createdAt: v.number(),
  updatedAt: v.number(),
});

// ============================================================================
// LOYALTY ACCOUNTS (Per-customer loyalty state)
// ============================================================================

const loyaltyAccounts = defineTable({
  customerId: v.id("customers"),
  pointsBalance: v.number(),
  totalEarned: v.number(),
  totalRedeemed: v.number(),
  tier: v.union(
    v.literal("bronze"),
    v.literal("silver"),
    v.literal("gold"),
    v.literal("platinum"),
  ),
  createdAt: v.number(),
  updatedAt: v.number(),
  deletedAt: v.optional(v.number()),
})
  .index("by_customer", ["customerId"]);

// ============================================================================
// LOYALTY TRANSACTIONS (Immutable ledger)
// ============================================================================

const loyaltyTransactions = defineTable({
  customerId: v.id("customers"),
  orderId: v.optional(v.id("orders")),
  type: v.union(
    v.literal("earned"),
    v.literal("redeemed"),
    v.literal("expired"),
    v.literal("adjusted"),
  ),
  points: v.number(),
  description: v.string(),
  balanceAfter: v.number(),
  createdAt: v.number(),
})
  .index("by_customer", ["customerId"])
  .index("by_order", ["orderId"]);

// ============================================================================
// CUSTOMER COLLECTIONS (Generic — favorites, wishlist, recently viewed, etc.)
// ============================================================================

const customerCollections = defineTable({
  customerId: v.id("customers"),
  collectionType: v.union(
    v.literal("favorites"),
    v.literal("wishlist"),
    v.literal("recentlyViewed"),
    v.literal("savedForLater"),
  ),
  itemType: v.union(
    v.literal("product"),
    v.literal("combo"),
    v.literal("partyPack"),
  ),
  itemId: v.id("catalogItems"),
  createdAt: v.number(),
  updatedAt: v.number(),
  deletedAt: v.optional(v.number()),
})
  .index("by_customer_item", ["customerId", "collectionType", "itemType", "itemId"])
  .index("by_customer_type", ["customerId", "collectionType"]);

// ============================================================================
// DELIVERY ZONES
// ============================================================================

const deliveryZones = defineTable({
  businessUnitId: v.id("businessUnits"),
  name: v.string(),
  radius: v.number(),
  charge: v.number(),
  minOrder: v.optional(v.number()),
  freeDeliveryThreshold: v.optional(v.number()),
  estimatedMinutes: v.optional(v.number()),
  isDefault: v.optional(v.boolean()),
  status: v.union(v.literal("active"), v.literal("inactive")),
  createdAt: v.number(),
  updatedAt: v.number(),
  deletedAt: v.optional(v.number()),
})
  .index("by_business_unit", ["businessUnitId"])
  .index("by_is_default", ["isDefault"]);

// ============================================================================
// CONTENT (Generic — replaces banners with hero, promo, announcement, etc.)
// ============================================================================

const content = defineTable({
  businessUnitId: v.optional(v.id("businessUnits")),
  contentType: v.union(
    v.literal("hero"),
    v.literal("promotion"),
    v.literal("offer"),
    v.literal("homepageCard"),
    v.literal("announcement"),
    v.literal("popup"),
    v.literal("seasonal")
  ),
  title: v.string(),
  subtitle: v.optional(v.string()),
  body: v.optional(v.string()),
  images: v.array(v.string()),
  coverImage: v.optional(v.string()),
  thumbnail: v.optional(v.string()),
  buttonText: v.optional(v.string()),
  buttonLink: v.optional(v.string()),
  displayOrder: v.number(),
  status: v.union(v.literal("active"), v.literal("inactive"), v.literal("archived")),
  startDate: v.optional(v.number()),
  endDate: v.optional(v.number()),
  settings: v.optional(v.any()),
  createdAt: v.number(),
  updatedAt: v.number(),
  deletedAt: v.optional(v.number()),
})
  .index("by_business_unit", ["businessUnitId", "displayOrder"])
  .index("by_content_type", ["contentType"])
  .index("by_status", ["status"])
  .index("by_active_range", ["status", "startDate", "endDate"]);

// ============================================================================
// HOMEPAGE SECTIONS (Layout builder)
// ============================================================================

const homepageSections = defineTable({
  businessUnitId: v.id("businessUnits"),
  sectionType: v.union(
    v.literal("hero"),
    v.literal("businessUnits"),
    v.literal("featuredProducts"),
    v.literal("combos"),
    v.literal("partyPacks"),
    v.literal("offers"),
    v.literal("content"),
    v.literal("testimonials"),
    v.literal("footer")
  ),
  title: v.optional(v.string()),
  displayOrder: v.number(),
  visible: v.boolean(),
  settings: v.optional(v.any()),
  createdAt: v.number(),
  updatedAt: v.number(),
  deletedAt: v.optional(v.number()),
})
  .index("by_business_unit", ["businessUnitId", "displayOrder"])
  .index("by_visible", ["businessUnitId", "visible"]);

// ============================================================================
// NOTIFICATIONS (Separate module from Settings)
// ============================================================================

const notifications = defineTable({
  businessUnitId: v.id("businessUnits"),
  channel: v.union(
    v.literal("whatsapp"),
    v.literal("sms"),
    v.literal("email"),
    v.literal("push")
  ),
  enabled: v.boolean(),
  config: v.optional(v.any()),
  createdAt: v.number(),
  updatedAt: v.number(),
  deletedAt: v.optional(v.number()),
})
  .index("by_business_unit", ["businessUnitId"])
  .index("by_channel", ["businessUnitId", "channel"]);

// ============================================================================
// ANALYTICS — Daily Metrics
// ============================================================================

const dailyMetrics = defineTable({
  businessUnitId: v.id("businessUnits"),
  date: v.string(),
  totalOrders: v.number(),
  totalRevenue: v.number(),
  averageOrderValue: v.number(),
  topProducts: v.optional(v.any()),
  topCombos: v.optional(v.any()),
  popularCategories: v.optional(v.any()),
  mostSearched: v.optional(v.any()),
  createdAt: v.number(),
  updatedAt: v.number(),
})
  .index("by_business_unit", ["businessUnitId", "date"])
  .index("by_date", ["date"]);

// ============================================================================
// Analytics — Event Log (for raw view/search data)
// ============================================================================

const analyticsEvents = defineTable({
  businessUnitId: v.id("businessUnits"),
  eventType: v.union(
    v.literal("view"),
    v.literal("search"),
    v.literal("add_to_cart"),
    v.literal("purchase"),
    v.literal("share")
  ),
  catalogItemId: v.optional(v.id("catalogItems")),
  sessionId: v.optional(v.string()),
  metadata: v.optional(v.any()),
  createdAt: v.number(),
})
  .index("by_business_unit", ["businessUnitId", "createdAt"])
  .index("by_event_type", ["eventType"])
  .index("by_catalog_item", ["catalogItemId"]);

// ============================================================================
// SETTINGS (Simplified — WhatsApp moved to notifications)
// ============================================================================

const settings = defineTable({
  businessUnitId: v.id("businessUnits"),
  currency: v.string(),
  taxRate: v.number(),
  deliveryFee: v.number(),
  freeDeliveryThreshold: v.optional(v.number()),
  openingHours: v.optional(v.any()),
  isOpen: v.boolean(),
  phone: v.optional(v.string()),
  email: v.optional(v.string()),
  address: v.optional(v.string()),
  socialLinks: v.optional(
    v.object({
      instagram: v.optional(v.string()),
      facebook: v.optional(v.string()),
      twitter: v.optional(v.string()),
    })
  ),
  createdAt: v.number(),
  updatedAt: v.number(),
  deletedAt: v.optional(v.number()),
})
  .index("by_business_unit", ["businessUnitId"]);

// ============================================================================
// GLOBAL SETTINGS
// ============================================================================

const globalSettings = defineTable({
  siteName: v.string(),
  siteDescription: v.optional(v.string()),
  logo: v.optional(v.string()),
  favicon: v.optional(v.string()),
  primaryColor: v.string(),
  supportEmail: v.optional(v.string()),
  supportPhone: v.optional(v.string()),
  paymentConfig: v.optional(
    v.object({
      mode: v.union(v.literal("upi_qr"), v.literal("razorpay")),
      upiId: v.optional(v.string()),
      merchantName: v.optional(v.string()),
      whatsappNumber: v.optional(v.string()),
      qrDisplayName: v.optional(v.string()),
      paymentInstructions: v.optional(v.string()),
    })
  ),
  // Legal / tax identity used on invoices and the storefront footer.
  // All fields optional: GSTIN stays blank until registration is complete.
  businessProfile: v.optional(
    v.object({
      legalName: v.optional(v.string()),
      gstin: v.optional(v.string()),
      stateCode: v.optional(v.string()),
      registeredAddress: v.optional(v.string()),
      fssaiNumber: v.optional(v.string()),
      invoicePrefix: v.optional(v.string()),
    })
  ),
  createdAt: v.number(),
  updatedAt: v.number(),
  deletedAt: v.optional(v.number()),
});

// ============================================================================
// INVOICES (immutable snapshots; numbers are sequential per financial year)
// ============================================================================

const invoiceLine = v.object({
  kind: v.union(v.literal("item"), v.literal("delivery")),
  description: v.string(),
  hsnCode: v.optional(v.string()),
  quantity: v.number(),
  ratePercent: v.number(),
  taxableValuePaise: v.number(),
  cgstPaise: v.number(),
  sgstPaise: v.number(),
  igstPaise: v.number(),
  totalPaise: v.number(),
});

const invoices = defineTable({
  orderId: v.id("orders"),
  orderNumber: v.string(),
  invoiceNumber: v.string(),
  docType: v.union(v.literal("tax_invoice"), v.literal("bill_of_supply")),
  financialYear: v.string(),
  issuedAt: v.number(),
  seller: v.object({
    siteName: v.string(),
    legalName: v.optional(v.string()),
    gstin: v.optional(v.string()),
    address: v.optional(v.string()),
    stateCode: v.optional(v.string()),
    fssaiNumber: v.optional(v.string()),
  }),
  buyer: v.object({
    name: v.string(),
    phone: v.string(),
    email: v.optional(v.string()),
    address: v.optional(v.string()),
    stateName: v.optional(v.string()),
    stateCode: v.optional(v.string()),
  }),
  supplyType: v.union(v.literal("intra_state"), v.literal("inter_state"), v.literal("not_applicable")),
  placeOfSupplyStateCode: v.optional(v.string()),
  lines: v.array(invoiceLine),
  totals: v.object({
    taxableValuePaise: v.number(),
    cgstPaise: v.number(),
    sgstPaise: v.number(),
    igstPaise: v.number(),
    totalTaxPaise: v.number(),
    grandTotalPaise: v.number(),
  }),
  paymentMethod: v.optional(v.string()),
  createdAt: v.number(),
})
  .index("by_order", ["orderId"])
  .index("by_invoice_number", ["invoiceNumber"]);

const invoiceCounters = defineTable({
  // "<financial year>:<docType>", e.g. "2026-27:tax_invoice"
  key: v.string(),
  lastSequence: v.number(),
  updatedAt: v.number(),
}).index("by_key", ["key"]);

// ============================================================================
// ADMIN SESSIONS
// ============================================================================

const adminSessions = defineTable({
  adminId: v.id("admins"),
  // 10F: plaintext bearer token retained ONLY for pre-migration legacy rows
  // during the 24h dual-read window. New rows store tokenHash only.
  token: v.optional(v.string()),
  // SHA-256 hex of the presented JWT. Server-side only; never sent to clients.
  tokenHash: v.optional(v.string()),
  expiresAt: v.number(),
  createdAt: v.number(),
})
  .index("by_token", ["token"])
  .index("by_token_hash", ["tokenHash"])
  .index("by_admin", ["adminId"]);

// ============================================================================
// ADMINS
// ============================================================================

// ============================================================================
// REVIEWS
// ============================================================================

const reviews = defineTable({
  businessUnitId: v.id("businessUnits"),
  catalogItemId: v.id("catalogItems"),
  customerId: v.id("customers"),
  orderId: v.optional(v.id("orders")),
  rating: v.number(),
  title: v.optional(v.string()),
  body: v.optional(v.string()),
  images: v.array(v.string()),
  verifiedPurchase: v.boolean(),
  helpfulCount: v.number(),
  status: v.union(v.literal("active"), v.literal("hidden"), v.literal("flagged")),
  createdAt: v.number(),
  updatedAt: v.number(),
  deletedAt: v.optional(v.number()),
})
  .index("by_catalog_item", ["catalogItemId", "createdAt"])
  .index("by_customer", ["customerId"])
  .index("by_business_unit", ["businessUnitId", "createdAt"])
  .index("by_order", ["orderId"]);

// ============================================================================
// IN-APP NOTIFICATIONS
// ============================================================================

const inAppNotifications = defineTable({
  userId: v.string(),
  title: v.string(),
  body: v.string(),
  type: v.union(
    v.literal("order_update"),
    v.literal("promotion"),
    v.literal("system"),
    v.literal("low_stock"),
  ),
  link: v.optional(v.string()),
  read: v.boolean(),
  metadata: v.optional(v.any()),
  createdAt: v.number(),
})
  .index("by_user", ["userId", "createdAt"])
  .index("by_user_read", ["userId", "read"]);

// ============================================================================
// ADMINS
// ============================================================================

const admins = defineTable({
  username: v.string(),
  passwordHash: v.string(),
  passwordSalt: v.string(),
  role: v.union(v.literal("superadmin"), v.literal("admin"), v.literal("kitchen")),
  active: v.boolean(),
  recoveryKeyHash: v.optional(v.string()),
  recoveryKeySalt: v.optional(v.string()),
  businessUnitIds: v.optional(v.array(v.id("businessUnits"))),
  lastLoginAt: v.optional(v.number()),
  failedLoginAttempts: v.optional(v.number()),
  firstFailedLoginAt: v.optional(v.number()),
  createdAt: v.number(),
  updatedAt: v.number(),
})
  .index("by_username", ["username"]);

// ============================================================================
// MART PINCODE SERVICEABILITY (Per-BU pincode coverage for courier delivery)
// ============================================================================

const martPincodeServiceability = defineTable({
  businessUnitId: v.id("businessUnits"),
  pincode: v.string(),
  city: v.optional(v.string()),
  state: v.optional(v.string()),
  status: v.union(v.literal("active"), v.literal("inactive")),
  deliveryDays: v.optional(v.number()),
  shippingZoneId: v.optional(v.id("shippingZones")),
  createdAt: v.number(),
  updatedAt: v.number(),
  deletedAt: v.optional(v.number()),
})
  .index("by_bu_pincode", ["businessUnitId", "pincode"])
  .index("by_business_unit", ["businessUnitId", "status"]);

// ============================================================================
// SHIPPING ZONES (Courier delivery zone routing for MB Mart)
// ============================================================================

const shippingZones = defineTable({
  businessUnitId: v.id("businessUnits"),
  name: v.string(),
  code: v.optional(v.string()),
  status: v.union(v.literal("active"), v.literal("inactive")),
  createdAt: v.number(),
  updatedAt: v.number(),
  deletedAt: v.optional(v.number()),
})
  .index("by_business_unit", ["businessUnitId", "status"]);

// ============================================================================
// SHIPPING RATES (Static weight-slab pricing per zone)
// ============================================================================

const shippingRates = defineTable({
  shippingZoneId: v.id("shippingZones"),
  businessUnitId: v.id("businessUnits"),
  name: v.string(),
  minWeightGrams: v.number(),
  maxWeightGrams: v.number(),
  charge: v.number(),
  status: v.union(v.literal("active"), v.literal("inactive")),
  createdAt: v.number(),
  updatedAt: v.number(),
  deletedAt: v.optional(v.number()),
})
  .index("by_zone", ["shippingZoneId", "status"])
  .index("by_business_unit", ["businessUnitId", "status"]);

// ============================================================================
// SHIPPING CONFIG (Per-BU shipping configuration)
// ============================================================================

const shippingConfig = defineTable({
  businessUnitId: v.id("businessUnits"),
  minimumBillableWeightGrams: v.number(),
  status: v.union(v.literal("active"), v.literal("inactive")),
  createdAt: v.number(),
  updatedAt: v.number(),
})
  .index("by_business_unit", ["businessUnitId"]);

// ============================================================================
// SHIPMENTS (Courier shipment lifecycle for Mart orders)
// ============================================================================

const shipments = defineTable({
  orderId: v.id("orders"),
  businessUnitId: v.id("businessUnits"),
  // Provider is extensible: "shiprocket" today, others in future.
  provider: v.union(v.literal("shiprocket")),
  providerShipmentId: v.optional(v.string()),
  shipmentStatus: v.union(
    v.literal("pending"),
    v.literal("processing"),
    v.literal("booked"),
    v.literal("shipped"),
    v.literal("in_transit"),
    v.literal("out_for_delivery"),
    v.literal("delivered"),
    v.literal("cancelled"),
    v.literal("failed"),
  ),
  // Courier details populated after booking/assignment.
  courierName: v.optional(v.string()),
  awbNumber: v.optional(v.string()),
  trackingUrl: v.optional(v.string()),
  // Shipping address snapshot — immutable reference for this shipment.
  shippingAddress: v.optional(v.string()),
  destinationPincode: v.optional(v.string()),
  destinationCity: v.optional(v.string()),
  destinationState: v.optional(v.string()),
  // Metadata from provider (booking status, errors, etc.)
  providerMetadata: v.optional(v.any()),
  createdAt: v.number(),
  updatedAt: v.number(),
  deletedAt: v.optional(v.number()),
})
  .index("by_order", ["orderId"])
  .index("by_business_unit", ["businessUnitId"])
  .index("by_status", ["shipmentStatus"])
  .index("by_awb", ["awbNumber"]);

// ============================================================================
// TRACKING EVENTS (Individual tracking events for a shipment)
// ============================================================================

const trackingEvents = defineTable({
  shipmentId: v.id("shipments"),
  orderId: v.id("orders"),
  // Provider-specific event idempotency key (e.g. Shiprocket event ID).
  providerEventId: v.optional(v.string()),
  // Normalized internal status at time of event.
  status: v.union(
    v.literal("pending"),
    v.literal("processing"),
    v.literal("booked"),
    v.literal("shipped"),
    v.literal("in_transit"),
    v.literal("out_for_delivery"),
    v.literal("delivered"),
    v.literal("cancelled"),
    v.literal("failed"),
  ),
  // Raw provider status string — for debugging, never exposed to customers.
  providerStatus: v.optional(v.string()),
  description: v.optional(v.string()),
  location: v.optional(v.string()),
  // When the event occurred at the provider (may differ from createdAt).
  eventTimestamp: v.number(),
  createdAt: v.number(),
})
  .index("by_shipment", ["shipmentId", "eventTimestamp"])
  .index("by_order", ["orderId", "eventTimestamp"])
  .index("by_provider_event_id", ["providerEventId"]);

// ============================================================================
// WEBHOOK EVENTS (Razorpay webhook delivery idempotency — 10D)
//
// Razorpay webhooks carry no unique delivery identifier, so the handler
// derives a deterministic key (event type + payment/order entity id) and
// claims it here before processing. One row per delivered event; concurrent
// duplicate deliveries serialize on the by_event_key lookup inside a single
// mutation transaction. Minimal fields only — no payload stored.
// ============================================================================

const webhookEvents = defineTable({
  eventKey: v.string(),
  eventType: v.string(),
  processedAt: v.number(),
}).index("by_event_key", ["eventKey"]);

// ============================================================================
// Export Schema (auth tables + business tables merged)
// ============================================================================

export default defineSchema({
  ...authTables,
  businessUnits,
  categories,
  products,
  combos,
  partyPacks,
  catalogItems,
  inventory,
  stockMovements,
  offers,
  mealDeals,
  orders,
  orderActivities,
  orderNotes,
  customers,
  addresses,
  loyaltySettings,
  loyaltyAccounts,
  loyaltyTransactions,
  customerCollections,
  deliveryZones,
  deliveryPolicies,
  content,
  homepageSections,
  notifications,
  dailyMetrics,
  analyticsEvents,
  settings,
  globalSettings,
  invoices,
  invoiceCounters,
  admins,
  adminSessions,
  reviews,
  inAppNotifications,
  martPincodeServiceability,
  shippingZones,
  shippingRates,
  shippingConfig,
  shipments,
  trackingEvents,
  webhookEvents,
}, {
  schemaValidation: false,
});
