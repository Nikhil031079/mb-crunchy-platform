import { useEffect, useMemo } from "react";
import { Outlet } from "react-router";
import { useQuery, useMutation } from "convex/react";

import { api } from "@convex/_generated/api";

import { useCart } from "@/stores/cart";
import { useAuth } from "@/hooks/use-auth";

import { CustomerNavbar } from "./CustomerNavbar";
import { CustomerFooter } from "./CustomerFooter";
import { MobileBottomBar } from "@/components/customer/MobileBottomBar";

import type { BusinessUnit, BusinessUnitSettings } from "@/types";

export interface SupportContact {
  supportPhone?: string;
  supportEmail?: string;
  supportAddress?: string;
  fssaiNumber?: string;
  whatsappNumber?: string;
}

export function CustomerLayout() {
  const globalSettings = useQuery(api.settings.getGlobalSettings);
  const businessUnits =
    (useQuery(api.businessUnits.getActive) as BusinessUnit[] | undefined) ?? [];
  const { itemCount } = useCart();
  const { isAuthenticated, user, signOut } = useAuth();
  const ensureCustomer = useMutation(api.customers.ensureCustomerForAuthUser);

  // Ensure a customer record exists for the current auth user.
  // Idempotent: returns existing customer if already linked.
  useEffect(() => {
    if (isAuthenticated) {
      ensureCustomer();
    }
  }, [isAuthenticated, ensureCustomer]);

  const buIds = useMemo(
    () => businessUnits.map((bu) => bu._id),
    [businessUnits],
  );

  const s1 = useQuery(
    api.settings.getBusinessUnitSettings,
    buIds[0] ? { businessUnitId: buIds[0] as any } : "skip",
  );
  const s2 = useQuery(
    api.settings.getBusinessUnitSettings,
    buIds[1] ? { businessUnitId: buIds[1] as any } : "skip",
  );
  const s3 = useQuery(
    api.settings.getBusinessUnitSettings,
    buIds[2] ? { businessUnitId: buIds[2] as any } : "skip",
  );

  const settingsMap = useMemo(() => {
    const map = new Map<string, BusinessUnitSettings>();
    if (s1) map.set(buIds[0]!, s1 as BusinessUnitSettings);
    if (s2) map.set(buIds[1]!, s2 as BusinessUnitSettings);
    if (s3) map.set(buIds[2]!, s3 as BusinessUnitSettings);
    return map;
  }, [buIds, s1, s2, s3]);

  const firstSettings = businessUnits
    .filter((bu) => bu.status === "active" && bu.homepageVisible)
    .map((bu) => settingsMap.get(bu._id))
    .find((settings) => settings !== undefined);
  const kitchen = businessUnits.find((unit) => unit.slug === "mb-kitchen");
  const kitchenSettings = kitchen ? settingsMap.get(kitchen._id) : undefined;
  const contact: SupportContact = {
    supportPhone: globalSettings?.supportPhone ?? kitchenSettings?.phone ?? firstSettings?.phone,
    supportAddress: kitchenSettings?.address ?? firstSettings?.address ?? globalSettings?.businessProfile?.registeredAddress,
    fssaiNumber: globalSettings?.businessProfile?.fssaiNumber,
    supportEmail: globalSettings?.supportEmail ?? firstSettings?.email,
    whatsappNumber: globalSettings?.paymentConfig?.whatsappNumber,
  };

  return (
    // Culinary Glass Tier 0 canvas (Phase 3) — base storefront layer.
    // Individual pages keep their own surfaces for now and adopt the
    // canvas progressively in later phases; layout/spacing untouched.
    <div className="flex min-h-screen flex-col culinary-canvas">
      <CustomerNavbar
        businessUnits={businessUnits}
        cartItemCount={itemCount}
        settingsMap={settingsMap}
        isAuthenticated={isAuthenticated}
        user={user}
        onSignOut={() => signOut()}
      />
      <main className="flex-1 pb-16 lg:pb-0">
        <Outlet context={contact} />
      </main>
      <div className="pb-14 lg:pb-0">
        <CustomerFooter businessUnits={businessUnits} settingsMap={settingsMap} contact={contact} businessProfile={globalSettings?.businessProfile} />
      </div>
      <MobileBottomBar />
    </div>
  );
}

export default CustomerLayout;
