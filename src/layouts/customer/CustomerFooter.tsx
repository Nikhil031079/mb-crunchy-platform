import { COD_STATUS, MART_ORDERING_LABEL } from "@/utils/storefront-food";
import { Link } from "react-router";
import {
  ChefHat,
  Mail,
  Phone,
  MapPin,
  Heart,
  Clock,
  Store,
  Utensils,
  ShoppingBasket,
  Instagram,
  Facebook,
  Twitter,
} from "lucide-react";

import type { FunctionReturnType } from "convex/server";
import type { api } from "@convex/_generated/api";
import type { SupportContact } from "./CustomerLayout";

import { ROUTES } from "@/constants";
import { useBranding } from "@/hooks/use-branding";
import { StoreSchedule } from "@/components/customer/StoreStatusBadge";

import type { BusinessUnit, BusinessUnitSettings } from "@/types";

interface CustomerFooterProps {
  businessUnits?: BusinessUnit[];
  settingsMap?: Map<string, BusinessUnitSettings>;
  contact: SupportContact;
  businessProfile?: NonNullable<FunctionReturnType<typeof api.settings.getGlobalSettings>>["businessProfile"];
}

function SocialIconLink({
  href,
  label,
  icon,
}: {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}) {
  const Icon = icon;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={label}
      className="flex h-9 w-9 items-center justify-center rounded-full border border-border/60 bg-card text-muted-foreground transition-all duration-300 hover:-translate-y-0.5 hover:border-accent/40 hover:text-accent hover:shadow-sm"
    >
      <Icon className="h-4 w-4" />
    </a>
  );
}

export function CustomerFooter({
  businessUnits = [],
  settingsMap,
  contact: { supportPhone, supportEmail, supportAddress: address },
  businessProfile,
}: CustomerFooterProps) {
  const currentYear = new Date().getFullYear();
  const { siteName, siteDescription, logo } = useBranding();

  const activeBusinessUnits = businessUnits.filter(
    (bu) => bu.status === "active" && bu.homepageVisible,
  );

  const firstSettings = activeBusinessUnits
    .map((bu) => settingsMap?.get(bu._id))
    .find((s) => s !== undefined);

  const socialLinks = firstSettings?.socialLinks;
  const kitchen = activeBusinessUnits.find((unit) => unit.slug === "mb-kitchen");
  const mart = activeBusinessUnits.find((unit) => unit.slug === "mb-mart");
  const kitchenSettings = kitchen && settingsMap?.get(kitchen._id);
  const martSettings = mart && settingsMap?.get(mart._id);
  const openingHours = kitchenSettings?.openingHours;

  return (
    <footer className="border-t border-white/60 bg-[#FFF8F6] backdrop-blur-xl supports-[backdrop-filter]:bg-white/70 dark:border-white/10 dark:bg-[#241C18] dark:supports-[backdrop-filter]:bg-[#241C18]/80">
      <div className="mx-auto max-w-7xl px-4 pb-8 pt-12 sm:px-6 sm:pt-14 lg:px-8">
        <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-12">
          {/* Brand */}
          <div className="space-y-4 lg:col-span-4">
            <Link
              to={ROUTES.HOME}
              className="flex items-center gap-3 transition-opacity hover:opacity-80"
            >
              {logo ? (
                <img
                  src={logo}
                  alt={siteName}
                  className="h-10 w-10 rounded-xl object-contain"
                />
              ) : (
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
                  <ChefHat className="h-5 w-5" />
                </div>
              )}
              <span className="font-culinary-heading text-lg font-bold tracking-tight">{siteName}</span>
            </Link>
            <p className="max-w-xs text-sm leading-relaxed text-muted-foreground">
              {siteDescription || "Fresh food & grocery delivered fast. Kitchen local delivery and Mart pan-India courier."}
            </p>

            {/* Social Links */}
            {(socialLinks?.instagram || socialLinks?.facebook || socialLinks?.twitter) && (
              <div className="flex items-center gap-2 pt-2">
                {socialLinks.instagram && (
                  <SocialIconLink href={socialLinks.instagram} label="Instagram" icon={Instagram} />
                )}
                {socialLinks.facebook && (
                  <SocialIconLink href={socialLinks.facebook} label="Facebook" icon={Facebook} />
                )}
                {socialLinks.twitter && (
                  <SocialIconLink href={socialLinks.twitter} label="Twitter" icon={Twitter} />
                )}
              </div>
            )}
          </div>

          {/* Dynamic BU columns */}
          {activeBusinessUnits.map((bu) => {
            const Icon = bu.iconName === "Utensils" ? Utensils
              : bu.iconName === "ShoppingBasket" ? ShoppingBasket
              : Store;
            return (
              <div key={bu._id} className="space-y-4 lg:col-span-2">
                <h4 className="flex items-center gap-2 font-culinary-heading text-sm font-semibold tracking-tight">
                  <Icon className="h-4 w-4 text-accent" />
                  {bu.name}
                </h4>
                <ul className="space-y-2.5">
                  <li>
                    <Link
                      to={`/${bu.slug}`}
                      className="text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {bu.name}
                    </Link>
                  </li>
                  {bu.description && (
                    <li className="text-xs text-muted-foreground/80">
                      {bu.description}
                    </li>
                  )}
                </ul>
              </div>
            );
          })}

          {/* Contact */}
          <div className="space-y-4 lg:col-span-2">
            <h4 className="font-culinary-heading text-sm font-semibold tracking-tight">Contact</h4>
            <ul className="space-y-3">
              {supportPhone && (
                <li className="flex items-start gap-2.5">
                  <Phone className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                  <a
                    href={`tel:${supportPhone}`}
                    className="text-sm text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {supportPhone}
                  </a>
                </li>
              )}
              {supportEmail && (
                <li className="flex items-start gap-2.5">
                  <Mail className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                  <a
                    href={`mailto:${supportEmail}`}
                    className="break-all text-sm text-muted-foreground transition-colors hover:text-foreground"
                  >
                    {supportEmail}
                  </a>
                </li>
              )}
              {address && (
                <li className="flex items-start gap-2.5">
                  <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                  <span className="text-sm text-foreground/80">{address}</span>
                </li>
              )}
              {!supportPhone && !supportEmail && !address && (
                <li className="flex items-start gap-2.5">
                  <Clock className="mt-0.5 h-4 w-4 shrink-0 text-accent" />
                  <span className="text-sm text-muted-foreground">
                    Get in touch with our team for support and inquiries.
                  </span>
                </li>
              )}
            </ul>
          </div>

          {/* Working Hours */}
          <div className="space-y-4 lg:col-span-2">
            <h4 className="flex items-center gap-2 font-culinary-heading text-sm font-semibold tracking-tight">
              <Clock className="h-4 w-4 text-accent" />
              Store Hours
            </h4>
            {kitchen && (
              <div className="space-y-2 text-sm text-foreground/80">
                <p className="font-semibold text-foreground">MB Kitchen</p>
                {openingHours ? <StoreSchedule openingHours={openingHours} isOpen={!!kitchenSettings?.isOpen} />
                  : <p>Check Kitchen for current delivery hours.</p>}
              </div>
            )}
            {mart && <p className="text-sm text-foreground/80"><strong>MB Mart</strong><br />
              {martSettings?.isOpen === false ? "Ordering paused" : MART_ORDERING_LABEL}</p>}
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="mt-12 flex flex-col items-center justify-between gap-4 border-t border-border/40 pt-6 sm:flex-row">
          <div className="space-y-1 text-center text-xs text-muted-foreground sm:text-left">
            <p>
              &copy; {currentYear} {siteName}. All rights reserved.
            </p>
            <p className="font-medium text-foreground/80">{COD_STATUS}</p>
            {(businessProfile?.fssaiNumber || businessProfile?.gstin) && (
              <p className="flex flex-wrap justify-center gap-x-4 gap-y-1 sm:justify-start">
                {businessProfile?.fssaiNumber && (
                  <span>FSSAI Licence No. {businessProfile.fssaiNumber}</span>
                )}
                {businessProfile?.gstin && (
                  <span>GSTIN: {businessProfile.gstin}</span>
                )}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
            <Link
              to={ROUTES.HOME}
              className="text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              Home
            </Link>
            <Link
              to={ROUTES.CART}
              className="text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              Cart
            </Link>
            <Link
              to={ROUTES.AUTH}
              className="text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              Sign In
            </Link>
            <Link
              to={ROUTES.POLICY.PRIVACY}
              className="text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              Privacy
            </Link>
            <Link
              to={ROUTES.POLICY.TERMS}
              className="text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              Terms
            </Link>
            <Link
              to={ROUTES.POLICY.SHIPPING}
              className="text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              Shipping
            </Link>
            <Link
              to={ROUTES.POLICY.REFUND}
              className="text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              Refunds
            </Link>
            <Link
              to={ROUTES.POLICY.HELP}
              className="text-xs text-muted-foreground transition-colors hover:text-foreground"
            >
              Help
            </Link>
          </div>
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            Made with <Heart className="h-3 w-3 text-accent" /> by the {siteName} team
          </p>
        </div>
      </div>
    </footer>
  );
}
