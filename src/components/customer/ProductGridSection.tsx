import { KITCHEN_STORE_BADGE, MART_STORE_BADGE } from "@/utils/storefront-food";
import { useMemo } from "react";
import { useQuery } from "convex/react";
import type { LucideIcon } from "lucide-react";

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";

import { cn } from "@/lib/utils";
import { useProductCategorySlugs } from "@/hooks/use-product-routes";
import { useDefaultVariantNames } from "@/hooks/use-default-variant-names";

import { SectionHeader } from "./SectionHeader";
import { ProductCard, ProductCardSkeleton } from "./ProductCard";

import type { CatalogItem } from "@/types";
import type { CardProduct } from "./ProductCard";

// ============================================================================
// ProductGridSection — shared labeled product row used by merchandising
// sections (recently viewed, continue shopping, recommendations, trending…).
// ============================================================================

interface ProductGridSectionProps {
  id?: string;
  eyebrow?: string;
  eyebrowIcon?: LucideIcon;
  title: string;
  subtitle?: string;
  action?: { label: string; onClick: () => void };
  items: CatalogItem[];
  buSlugsById: Map<string, string>;
  onAddToCart: (product: CatalogItem | CardProduct) => void;
  loading?: boolean;
  skeletonCount?: number;
  variant?: "default" | "secondary";
  /** Called when a card body is clicked — opens universal ItemDetailsModal */
  onOpenItemDetails?: (item: CatalogItem) => void;
}

export function ProductGridSection({
  id,
  eyebrow,
  eyebrowIcon: EyebrowIcon,
  title,
  subtitle,
  action,
  items,
  buSlugsById,
  onAddToCart,
  loading = false,
  skeletonCount = 5,
  variant = "default",
  onOpenItemDetails,
}: ProductGridSectionProps) {
  const itemIds = useMemo(
    () => items.map((item) => item._id as Id<"catalogItems">),
    [items],
  );

  const ratingsMap = useQuery(
    api.reviews.getAverageByCatalogItemIds,
    !loading && itemIds.length > 0 ? { ids: itemIds } : "skip",
  ) as Record<string, { average: number; count: number }> | undefined;

  const categorySlugBySourceId = useProductCategorySlugs(items);
  const defaultVariantNameBySourceId = useDefaultVariantNames(items);

  if (loading) {
    return (
      <section id={id} className="py-12 sm:py-16">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="mb-2 h-1 w-8 animate-pulse rounded-full bg-secondary" />
          <div className="mb-6 h-7 w-44 animate-pulse rounded bg-secondary" />
          {/* Stitch 4-column desktop grid (Phase 4C); mobile grid unchanged */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-4">
            {Array.from({ length: skeletonCount }, (_, i) => (
              <ProductCardSkeleton key={i} compact />
            ))}
          </div>
        </div>
      </section>
    );
  }

  if (items.length === 0) return null;

  return (
    <section
      id={id}
      className={cn(
        "py-12 sm:py-16 scroll-mt-24",
        variant === "secondary" && "bg-secondary/20"
      )}
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {eyebrow && EyebrowIcon && (
          <div className="mb-2 flex items-center gap-2">
            <EyebrowIcon className="h-4 w-4 text-accent" />
            <span className="text-xs font-semibold uppercase tracking-wider text-accent">
              {eyebrow}
            </span>
          </div>
        )}
        <SectionHeader title={title} subtitle={subtitle} action={action} size="sm" />
        <div className="mt-3 flex flex-wrap gap-2">
          {["mb-kitchen", "mb-mart"].filter((slug) =>
            items.some((item) => buSlugsById.get(item.businessUnitId) === slug)).map((slug) => (
            <span key={slug} className="rounded-full border bg-card px-3 py-1.5 text-xs font-semibold text-foreground">
              {slug === "mb-kitchen" ? KITCHEN_STORE_BADGE : MART_STORE_BADGE}
            </span>
          ))}
        </div>
        <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-4">
          {items.map((item, index) => (
            <ProductCard
              key={item._id}
              product={item}
              businessUnitSlug={buSlugsById.get(item.businessUnitId)}
              categorySlug={categorySlugBySourceId.get(item.sourceId)}
              index={index}
              compact
              onAddToCart={onAddToCart}
              rating={ratingsMap?.[item._id]}
              onOpenItemDetails={onOpenItemDetails}
              defaultVariantName={defaultVariantNameBySourceId.get(item.sourceId)}
              foodFacts={defaultVariantNameBySourceId.factsBySourceId.get(item.sourceId)}
              className={cn(index >= 4 && "hidden sm:block")}
            />
          ))}
        </div>
      </div>
    </section>
  );
}