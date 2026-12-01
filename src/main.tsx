import { Toaster } from "@/components/ui/sonner";
import { ConvexAuthProvider } from "@convex-dev/auth/react";
import React, { StrictMode, useEffect, lazy, Suspense } from "react";
import { AdminAuthProvider } from "@/hooks/use-admin-auth";
import { KitchenAuthProvider } from "@/hooks/use-kitchen-auth";
import { BrandingProvider } from "@/hooks/use-branding";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigationType } from "react-router";
import { SITE_NAME } from "@/constants";
import { convexClient } from "@/lib/convex";
import { sanitizeCartForStaleReferences } from "@/stores/cart";
import { sanitizeRecentlyViewed } from "@/hooks/use-recently-viewed";
import { captureLandingUtm } from "@/utils/analytics";
import "./index.css";

// ============================================================================
// Lazy-Loaded Layouts & Pages
// ============================================================================

// Customer Layout & Pages
const CustomerLayout = lazy(() => import("@/layouts/customer/CustomerLayout"));
const HomePage = lazy(() => import("@/pages/customer/HomePage"));
const BusinessUnitPage = lazy(() => import("@/pages/customer/BusinessUnitPage"));
const CategoryPage = lazy(() => import("@/pages/customer/CategoryPage"));
const ProductPage = lazy(() => import("@/pages/customer/ProductPage"));
const CartPage = lazy(() => import("@/pages/customer/CartPage"));
const CheckoutPage = lazy(() => import("@/pages/customer/CheckoutPage"));
const OrderTrackingPage = lazy(() => import("@/pages/customer/OrderTrackingPage"));
const SearchPage = lazy(() => import("@/pages/customer/SearchPage"));

// Policy & Help Pages (Phase 21B — previously unrouted)
const PrivacyPolicyPage = lazy(() => import("@/pages/customer/policy/PrivacyPolicyPage"));
const TermsAndConditionsPage = lazy(() => import("@/pages/customer/policy/TermsAndConditionsPage"));
const ShippingPolicyPage = lazy(() => import("@/pages/customer/policy/ShippingPolicyPage"));
const RefundAndCancellationPolicyPage = lazy(
  () => import("@/pages/customer/policy/RefundAndCancellationPolicyPage"),
);
const HelpPage = lazy(() => import("@/pages/customer/help/HelpPage"));

// Account Pages
const AccountLayout = lazy(() => import("@/pages/customer/account/AccountLayout"));
const AccountDashboardPage = lazy(() => import("@/pages/customer/account/AccountDashboardPage"));
const ProfilePage = lazy(() => import("@/pages/customer/account/ProfilePage"));
const OrderHistoryPage = lazy(() => import("@/pages/customer/account/OrderHistoryPage"));
const AddressesPage = lazy(() => import("@/pages/customer/account/AddressesPage"));
const FavouritesPage = lazy(() => import("@/pages/customer/account/FavouritesPage"));

// Admin Layout & Pages
const AdminLayout = lazy(() => import("@/layouts/admin/AdminLayout"));
const DashboardPage = lazy(() => import("@/pages/admin/DashboardPage"));
const BusinessUnitsPage = lazy(() => import("@/pages/admin/BusinessUnitsPage"));
const CategoriesPage = lazy(() => import("@/pages/admin/CategoriesPage"));
const ProductsPage = lazy(() => import("@/pages/admin/ProductsPage"));
const CombosPage = lazy(() => import("@/pages/admin/CombosPage"));
const PartyPacksPage = lazy(() => import("@/pages/admin/PartyPacksPage"));
const OffersPage = lazy(() => import("@/pages/admin/OffersPage"));
const OrdersPage = lazy(() => import("@/pages/admin/OrdersPage"));
const ReportsPage = lazy(() => import("@/pages/admin/ReportsPage"));
const InventoryPage = lazy(() => import("@/pages/admin/InventoryPage"));
const CustomersPage = lazy(() => import("@/pages/admin/CustomersPage"));
const DeliveryZonesPage = lazy(() => import("@/pages/admin/DeliveryZonesPage"));
const MartPincodeServiceabilityPage = lazy(() => import("@/pages/admin/MartPincodeServiceabilityPage"));
const ShippingZonesPage = lazy(() => import("@/pages/admin/ShippingZonesPage"));
const ShippingRatesPage = lazy(() => import("@/pages/admin/ShippingRatesPage"));
const ShippingConfigPage = lazy(() => import("@/pages/admin/ShippingConfigPage"));
const GstSetupPage = lazy(() => import("@/pages/admin/GstSetupPage"));
const InvoicePage = lazy(() => import("@/pages/InvoicePage"));
const ShipmentsPage = lazy(() => import("@/pages/admin/ShipmentsPage"));
const SettingsPage = lazy(() => import("@/pages/admin/SettingsPage"));
const BannersPage = lazy(() => import("@/pages/admin/BannersPage"));
const HomepageSectionsPage = lazy(() => import("@/pages/admin/HomepageSectionsPage"));
const FlashSalesPage = lazy(() => import("@/pages/admin/FlashSalesPage"));
const HappyHourPage = lazy(() => import("@/pages/admin/HappyHourPage"));
const MealDealsPage = lazy(() => import("@/pages/admin/MealDealsPage"));

// Kitchen Layout & Pages
const KitchenLayout = lazy(() => import("@/layouts/kitchen/KitchenLayout"));
const KitchenLoginPage = lazy(() => import("@/pages/kitchen/KitchenLoginPage"));
const KitchenDashboardPage = lazy(() => import("@/pages/kitchen/KitchenDashboardPage"));

// Shared Pages
const AuthPage = lazy(() => import("@/pages/Auth.tsx"));
const AdminLoginPage = lazy(() => import("@/pages/admin/AdminLoginPage"));
const AdminSetupPage = lazy(() => import("@/pages/admin/AdminSetupPage"));
const AdminForgotPasswordPage = lazy(() => import("@/pages/admin/AdminForgotPasswordPage"));
const NotFound = lazy(() => import("@/pages/NotFound.tsx"));

// ============================================================================
// Shared Components
// ============================================================================

function RouteLoading() {
  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="animate-pulse text-muted-foreground">Loading...</div>
    </div>
  );
}

// ============================================================================
// Error Boundaries
// ============================================================================

class RootErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string; stack: string }
> {
  state = { hasError: false, message: "", stack: "" };
  static getDerivedStateFromError(error: Error) {
    return {
      hasError: true,
      message: error.message || "Unknown runtime error",
      stack: error.stack || "",
    };
  }
  componentDidCatch(err: Error) {
    console.error("[RootErrorBoundary] Uncaught error:", err);
  }
  render() {
    if (this.state.hasError) {
      if (import.meta.env.DEV) {
        return (
          <div className="min-h-screen flex items-center justify-center bg-background text-foreground p-6">
            <div className="max-w-lg text-center">
              <p className="text-sm font-semibold">Development error</p>
              <p className="mt-2 text-xs text-muted-foreground break-words">
                {this.state.message}
              </p>
              {this.state.stack && (
                <pre className="mt-3 text-left text-[10px] leading-4 text-muted-foreground/80 max-h-40 overflow-auto rounded border border-border/60 p-2">
                  {this.state.stack}
                </pre>
              )}
            </div>
          </div>
        );
      }
      return (
        <div className="min-h-screen flex items-center justify-center bg-background text-foreground p-6">
          <div className="max-w-lg text-center">
            <p className="text-sm font-semibold">Something went wrong</p>
            <p className="mt-2 text-xs text-muted-foreground">
              Please try again. If the problem persists, contact support.
            </p>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

// ============================================================================
// Convex Client
// ============================================================================

const convex = convexClient;

// ============================================================================
// Route Syncer (for iframe communication)
// ============================================================================

const storefrontPageTitles: ReadonlyMap<string, string> = new Map([
  ["/help", "Help & Contact"],
  ["/policy/privacy", "Privacy Policy"],
  ["/policy/terms", "Terms & Conditions"],
  ["/policy/shipping", "Shipping & Delivery Policy"],
  ["/policy/refund", "Refund & Cancellation Policy"],
  ["/search", "Search"],
  ["/track-order", "Track Your Order"],
]);

function RouteSyncer() {
  const location = useLocation();
  const navigationType = useNavigationType();

  useEffect(() => {
    const pageTitle = storefrontPageTitles.get(location.pathname.replace(/\/+$/, "").toLowerCase());
    if (!pageTitle) return;
    const previousTitle = document.title;
    const title = `${pageTitle} | ${SITE_NAME}`;
    document.title = title;
    return () => {
      if (document.title === title) document.title = previousTitle;
    };
  }, [location.pathname]);
  useEffect(() => {
    window.parent.postMessage(
      { type: "iframe-route-change", path: location.pathname },
      window.location.origin,
    );
  }, [location.pathname]);

  // Scroll to top on SPA navigation (PUSH/REPLACE), but preserve scroll
  // position on back/forward (POP) so the browser can restore it.
  useEffect(() => {
    if (navigationType !== "POP") {
      window.scrollTo({ top: 0, left: 0, behavior: "auto" });
    }
  }, [location.pathname, navigationType]);

  useEffect(() => {
    function handleMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return;
      if (event.data?.type === "navigate") {
        if (event.data.direction === "back") window.history.back();
        if (event.data.direction === "forward") window.history.forward();
      }
    }
    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, []);

  return null;
}

// ============================================================================
// Cart store init - authoritatively sanitizes the hydrated cart (drops stale
// source-table references that no longer resolve to catalogItems docs).
// ============================================================================

function CartStoreSanitizer() {
  useEffect(() => {
    sanitizeCartForStaleReferences();
  }, []);
  return null;
}

// ============================================================================
// Recently-viewed sanitizer - authoritatively removes stale source-table IDs
// from localStorage before they reach catalogItems.getByIds validators.
// ============================================================================

function RecentlyViewedSanitizer() {
  useEffect(() => {
    sanitizeRecentlyViewed();
  }, []);
  return null;
}

// ============================================================================
// Routes exported as a component (required for lazy loading layouts)
// ============================================================================

function AppRoutes() {
  return (
    <Suspense fallback={<RouteLoading />}>
      <Routes>
        {/* ============ Kitchen Auth (standalone) ============ */}
        <Route path="/kitchen/login" element={<KitchenAuthProvider><KitchenLoginPage /></KitchenAuthProvider>} />

        {/* ============ Kitchen Routes ============ */}
        <Route path="/kitchen" element={<KitchenAuthProvider><KitchenLayout /></KitchenAuthProvider>}>
          <Route index element={<KitchenDashboardPage />} />
          <Route path="dashboard" element={<KitchenDashboardPage />} />
        </Route>

        {/* ============ Admin Auth ============ */}
        <Route path="/admin/login" element={<AdminAuthProvider><AdminLoginPage /></AdminAuthProvider>} />
        <Route path="/admin/setup" element={<AdminAuthProvider><AdminSetupPage /></AdminAuthProvider>} />
        <Route path="/admin/forgot-password" element={<AdminAuthProvider><AdminForgotPasswordPage /></AdminAuthProvider>} />

        {/* ============ Admin Routes ============ */}
        <Route path="/admin" element={<AdminAuthProvider><AdminLayout /></AdminAuthProvider>}>
          <Route index element={<DashboardPage />} />
          <Route path="dashboard" element={<DashboardPage />} />
          <Route path="business-units" element={<BusinessUnitsPage />} />
          <Route path="categories" element={<CategoriesPage />} />
          <Route path="products" element={<ProductsPage />} />
          <Route path="combos" element={<CombosPage />} />
          <Route path="party-packs" element={<PartyPacksPage />} />
          <Route path="offers" element={<OffersPage />} />
          <Route path="orders" element={<OrdersPage />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="inventory" element={<InventoryPage />} />
          <Route path="customers" element={<CustomersPage />} />
          <Route path="delivery-zones" element={<DeliveryZonesPage />} />
          <Route path="mart-pincodes" element={<MartPincodeServiceabilityPage />} />
          <Route path="shipping-zones" element={<ShippingZonesPage />} />
          <Route path="shipping-rates" element={<ShippingRatesPage />} />
          <Route path="shipping-config" element={<ShippingConfigPage />} />
          <Route path="gst-setup" element={<GstSetupPage />} />
          <Route path="shiprocket" element={<ShipmentsPage />} />
          <Route path="settings" element={<SettingsPage />} />
          <Route path="banners" element={<BannersPage />} />
          <Route path="homepage-sections" element={<HomepageSectionsPage />} />
          <Route path="flash-sales" element={<FlashSalesPage />} />
          <Route path="happy-hour" element={<HappyHourPage />} />
          <Route path="meal-deals" element={<MealDealsPage />} />
        </Route>

        {/* ============ Auth ============ */}
        <Route path="/auth" element={<AuthPage redirectAfterAuth="/" />} />

        {/* ============ Customer Routes ============ */}
        <Route element={<CustomerLayout />}>
          <Route path="/" element={<HomePage />} />

          {/* Policy & Help — static routes declared before the dynamic store
              routes so /policy/* and /help never resolve to a business unit */}
          <Route path="/policy" element={<Navigate to="/policy/privacy" replace />} />
          <Route path="/policy/privacy" element={<PrivacyPolicyPage />} />
          <Route path="/policy/terms" element={<TermsAndConditionsPage />} />
          <Route path="/policy/shipping" element={<ShippingPolicyPage />} />
          <Route path="/policy/refund" element={<RefundAndCancellationPolicyPage />} />
          <Route path="/help" element={<HelpPage />} />

          <Route path="/:businessUnitSlug" element={<BusinessUnitPage />} />
          <Route path="/:businessUnitSlug/:categorySlug" element={<CategoryPage />} />
          <Route
            path="/:businessUnitSlug/:categorySlug/:productSlug"
            element={<ProductPage />}
          />
          <Route path="/cart" element={<CartPage />} />
          <Route path="/checkout" element={<CheckoutPage />} />
          <Route path="/track-order" element={<OrderTrackingPage />} />
          <Route path="/search" element={<SearchPage />} />

          {/* Account Routes (nested under CustomerLayout) */}
          <Route path="/account" element={<AccountLayout />}>
            <Route index element={<AccountDashboardPage />} />
            <Route path="profile" element={<ProfilePage />} />
            <Route path="orders" element={<OrderHistoryPage />} />
            <Route path="addresses" element={<AddressesPage />} />
            <Route path="favourites" element={<FavouritesPage />} />
          </Route>
        </Route>

        {/* ============ 404 ============ */}
        <Route path="/invoice/:orderNumber" element={<AdminAuthProvider><InvoicePage /></AdminAuthProvider>} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}

// ============================================================================
// Bootstrap
// ============================================================================

// Analytics (Phase 1): capture first-touch campaign attribution from the
// landing URL once, before the app renders. Session-scoped and best-effort.
captureLandingUtm();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RootErrorBoundary>
      <ConvexAuthProvider client={convex}>
        <BrandingProvider>
          <BrowserRouter>
            <RouteSyncer />
            <CartStoreSanitizer />
            <RecentlyViewedSanitizer />
            <AppRoutes />
          </BrowserRouter>
          <Toaster />
        </BrandingProvider>
      </ConvexAuthProvider>
    </RootErrorBoundary>
  </StrictMode>,
);
