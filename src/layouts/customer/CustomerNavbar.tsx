import { MART_ORDERING_LABEL } from "@/utils/storefront-food";
import { useState, useMemo } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { motion, AnimatePresence } from "framer-motion";
import {
  Menu,
  X,
  ShoppingCart,
  ChefHat,
  User,
  LogOut,
  Star,
  Package,
  UserCircle,
  Package as PackageIcon,
  MapPin,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Avatar,
  AvatarFallback,
} from "@/components/ui/avatar";
import { ROUTES } from "@/constants";
import { useBranding } from "@/hooks/use-branding";
import { cn } from "@/lib/utils";
import { checkKitchenServiceability } from "@/utils";

import { StoreStatusDot } from "@/components/customer/StoreStatusBadge";
import { LocationPickerModal } from "@/components/customer/LocationPickerModal";
import { useLocationStore } from "@/stores/location";

import type { BusinessUnit, BusinessUnitSettings } from "@/types";

interface CustomerNavbarProps {
  businessUnits: BusinessUnit[];
  cartItemCount?: number;
  settingsMap?: Map<string, BusinessUnitSettings>;
  isAuthenticated?: boolean;
  user?: { name?: string; email?: string } | null;
  onSignOut?: () => void;
}

export function CustomerNavbar({
  businessUnits,
  cartItemCount = 0,
  settingsMap,
  isAuthenticated = false,
  user,
  onSignOut,
}: CustomerNavbarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [locationPickerOpen, setLocationPickerOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { siteName, logo } = useBranding();
  const customerLocation = useLocationStore();

  const activeBusinessUnits = businessUnits.filter(
    (bu) => bu.status === "active" && bu.homepageVisible,
  );

  // Kitchen serviceability per BU — uses the location store
  const serviceabilityMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof checkKitchenServiceability>>();
    for (const bu of activeBusinessUnits) {
      if (bu.enableDelivery && bu.originLatitude !== undefined && bu.originLongitude !== undefined) {
        map.set(bu._id, checkKitchenServiceability(customerLocation.location, bu));
      }
    }
    return map;
  }, [activeBusinessUnits, customerLocation.location]);

  const userInitials = user?.name
    ? user.name
        .split(" ")
        .map((n) => n[0])
        .join("")
        .toUpperCase()
        .slice(0, 2)
    : "U";

  return (
    <header className="sticky top-0 z-50 w-full border-b border-border/60 bg-background/95 backdrop-blur-sm">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-16 items-center justify-between">
          {/* Logo */}
          <Link
            to={ROUTES.HOME}
            className="flex items-center gap-3 transition-opacity hover:opacity-80"
          >
            {logo ? (
              <img src={logo} alt={siteName} className="h-12 w-12 rounded-xl object-contain" />
            ) : (
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-primary-foreground">
                <ChefHat className="h-6 w-6" />
              </div>
            )}
            <span className="text-xl font-bold tracking-tight">
              {siteName}
            </span>
          </Link>

{/* Location — desktop */}
          <button
            type="button"
            onClick={() => setLocationPickerOpen(true)}
            aria-label="Check your PIN code for local MB Kitchen delivery and pan-India MB Mart shipping"
            title="Check local Kitchen delivery and pan-India Mart shipping"
            className="hidden md:flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground hover:bg-secondary"
          >
            <MapPin className="h-4 w-4 shrink-0" />
            <span className="max-w-[160px] truncate">
              {customerLocation.location?.zipCode
                ? `PIN ${customerLocation.location.zipCode}`
                : customerLocation.location?.city
                  ? customerLocation.location.city
                  : customerLocation.location?.address
                    ? customerLocation.location.address.slice(0, 24)
                    : "Check delivery PIN"}
            </span>
          </button>

          {/* Desktop Navigation */}
          <nav className="hidden md:flex items-center gap-1">
            {activeBusinessUnits.map((bu) => {
              const settings = settingsMap?.get(bu._id);
              const svc = serviceabilityMap.get(bu._id);
              return (
                <Link
                  key={bu._id}
                  to={`/${bu.slug}`}
                  className={cn(
                    "px-3 py-2 text-sm font-medium rounded-md transition-colors",
                    location.pathname === `/${bu.slug}`
                      ? "bg-accent/10 text-accent"
                      : "text-muted-foreground hover:text-foreground hover:bg-secondary",
                  )}
                >
                  <span className="flex items-center gap-1.5">
                    {bu.name}
                    {bu.slug === "mb-mart" ? (
                      <span className="text-[11px] text-foreground/80">{settings?.isOpen === false ? "Ordering paused" : MART_ORDERING_LABEL}</span>
                    ) : bu.slug === "mb-kitchen" && settings && (
                      <StoreStatusDot
                        isOpen={settings.isOpen}
                        openingHours={settings.openingHours}
                      />
                    )}
                    {svc && customerLocation.hasLocation && (
                      <span
                        className={cn(
                          "inline-block h-1.5 w-1.5 rounded-full",
                          svc.serviceable ? "bg-emerald-500" : "bg-red-400",
                        )}
                        title={
                          svc.serviceable
                            ? `Delivery available (~${svc.distanceKm} km)`
                            : svc.reason === "NO_CUSTOMER_COORDINATES"
                              ? "Set location to check delivery"
                              : `Not available (~${svc.distanceKm} km, radius ${svc.radiusKm} km)`
                        }
                      />
                    )}
                  </span>
                </Link>
              );
            })}
            <Link
              to={ROUTES.TRACK_ORDER}
              className={cn(
                "px-3 py-2 text-sm font-medium rounded-md transition-colors",
                location.pathname === ROUTES.TRACK_ORDER
                  ? "bg-accent/10 text-accent"
                  : "text-muted-foreground hover:text-foreground hover:bg-secondary",
              )}
            >
              <PackageIcon className="mr-1.5 h-4 w-4" />
              Track Order
            </Link>
          </nav>

          {/* Actions */}
          <div className="flex items-center gap-2">
            <Link to={ROUTES.CART}>
              <Button variant="ghost" size="icon" className="relative">
                <ShoppingCart className="h-5 w-5" />
                {cartItemCount > 0 && (
                  <Badge
                    variant="default"
                    className="absolute -right-1 -top-1 flex h-5 w-5 items-center justify-center rounded-full p-0 text-[10px] font-bold"
                  >
                    {cartItemCount > 99 ? "99+" : cartItemCount}
                  </Badge>
                )}
              </Button>
            </Link>

            {/* Auth: Desktop */}
            {isAuthenticated ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="ghost" size="icon" className="hidden sm:flex">
                    <Avatar className="h-8 w-8">
                      <AvatarFallback className="bg-primary/10 text-primary text-xs font-semibold">
                        {userInitials}
                      </AvatarFallback>
                    </Avatar>
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-48">
                  <DropdownMenuItem
                    onClick={() => navigate(ROUTES.ACCOUNT.ROOT)}
                  >
                    <UserCircle className="mr-2 h-4 w-4" />
                    My Account
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => navigate(ROUTES.ACCOUNT.ORDERS)}
                  >
                    <Package className="mr-2 h-4 w-4" />
                    My Orders
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onClick={() => navigate(ROUTES.ACCOUNT.LOYALTY)}
                  >
                    <Star className="mr-2 h-4 w-4" />
                    Loyalty
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={onSignOut}>
                    <LogOut className="mr-2 h-4 w-4" />
                    Sign Out
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              <Link to={ROUTES.AUTH} className="hidden sm:flex">
                <Button variant="default" size="sm">
                  Sign In
                </Button>
              </Link>
            )}

            {/* Mobile menu button */}
            <Button
              variant="ghost"
              size="icon"
              className="md:hidden"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            >
              {mobileMenuOpen ? (
                <X className="h-5 w-5" />
              ) : (
                <Menu className="h-5 w-5" />
              )}
            </Button>
          </div>
        </div>
      </div>

      {/* Mobile Navigation */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden border-t border-border/60"
          >
            <nav className="mx-auto max-w-7xl px-4 py-3 space-y-1">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setLocationPickerOpen(true);
                }}
                className="flex items-center gap-2 px-3 py-2.5 text-sm font-medium rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary w-full"
              >
                <MapPin className="h-4 w-4" />
                {customerLocation.location?.zipCode
                  ? `PIN ${customerLocation.location.zipCode}`
                  : customerLocation.location?.address
                    ? customerLocation.location.address.slice(0, 30)
                    : "Check Kitchen delivery & Mart shipping PIN"}
              </button>
              {activeBusinessUnits.map((bu) => {
                const settings = settingsMap?.get(bu._id);
                return (
                  <Link
                    key={bu._id}
                    to={`/${bu.slug}`}
                    onClick={() => setMobileMenuOpen(false)}
                    className={cn(
                      "flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-lg transition-colors",
                      location.pathname === `/${bu.slug}`
                        ? "bg-accent/10 text-accent"
                        : "text-muted-foreground hover:text-foreground hover:bg-secondary",
                    )}
                  >
                    <span>{bu.name}</span>
                    {bu.slug === "mb-mart" ? (
                      <span className="text-[11px] text-foreground/80">{settings?.isOpen === false ? "Ordering paused" : MART_ORDERING_LABEL}</span>
                    ) : bu.slug === "mb-kitchen" && settings && (
                      <StoreStatusDot
                        isOpen={settings.isOpen}
                        openingHours={settings.openingHours}
                      />
                    )}
                  </Link>
                );
              })}
              <div className="pt-2 space-y-1">
                {isAuthenticated ? (
                  <>
                    <Link
                      to={ROUTES.ACCOUNT.ROOT}
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex items-center gap-2 px-3 py-2.5 text-sm font-medium rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary"
                    >
                      <UserCircle className="h-4 w-4" />
                      My Account
                    </Link>
                    <Link
                      to={ROUTES.ACCOUNT.ORDERS}
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex items-center gap-2 px-3 py-2.5 text-sm font-medium rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary"
                    >
                      <Package className="h-4 w-4" />
                      My Orders
                    </Link>
                    <Link
                      to={ROUTES.ACCOUNT.LOYALTY}
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex items-center gap-2 px-3 py-2.5 text-sm font-medium rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary"
                    >
                      <Star className="h-4 w-4" />
                      Loyalty
                    </Link>
                    <Link
                      to={ROUTES.TRACK_ORDER}
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex items-center gap-2 px-3 py-2.5 text-sm font-medium rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary"
                    >
                      <PackageIcon className="h-4 w-4" />
                      Track Order
                    </Link>
                    <button
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onSignOut?.();
                      }}
                      className="flex items-center gap-2 px-3 py-2.5 text-sm font-medium rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary w-full"
                    >
                      <LogOut className="h-4 w-4" />
                      Sign Out
                    </button>
                  </>
                ) : (
                  <>
                    <Link
                      to={ROUTES.TRACK_ORDER}
                      onClick={() => setMobileMenuOpen(false)}
                      className="flex items-center gap-2 px-3 py-2.5 text-sm font-medium rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary"
                    >
                      <PackageIcon className="h-4 w-4" />
                      Track Order
                    </Link>
                    <Link
                      to={ROUTES.AUTH}
                      onClick={() => setMobileMenuOpen(false)}
                    >
                      <Button variant="default" size="sm" className="w-full">
                        Sign In
                      </Button>
                    </Link>
                  </>
                )}
              </div>
            </nav>
          </motion.div>
        )}
      </AnimatePresence>

      <LocationPickerModal
        open={locationPickerOpen}
        onOpenChange={setLocationPickerOpen}
        onLocationSelected={customerLocation.set}
        currentLocation={customerLocation.location}
      />
    </header>
  );
}
