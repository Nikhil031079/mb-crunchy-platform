import type { ProductVariant } from "@/types";

export const KITCHEN_STORE_BADGE = "MB Kitchen · Local Hot Food";
export const MART_STORE_BADGE = "MB Mart · Pan-India Organic";
export const MART_ORDERING_LABEL = "Ships Pan-India · 24/7 Ordering";
// The storefront currently offers prepaid checkout only.
export const COD_STATUS = "Cash on delivery (COD) is unavailable. Prepaid orders only.";

export function foodTagValue(tags: readonly string[], key: string): string | undefined {
  const prefix = `${key.toLowerCase()}:`;
  return tags.find((tag) => tag.trim().toLowerCase().startsWith(prefix))
    ?.trim().slice(prefix.length).trim() || undefined;
}

export function foodDiet(value?: string, tags: readonly string[] = []): "veg" | "non-veg" | undefined {
  const labels = value ? [value] : tags;
  for (const label of labels) {
    switch (label.trim().toLowerCase().replace(/[\s_]+/g, "-")) {
      case "nonveg":
      case "non-veg":
      case "non-vegetarian": return "non-veg";
      case "veg":
      case "vegetarian": return "veg";
    }
  }
  return undefined;
}

export function foodSize(variant: ProductVariant | undefined, tags: readonly string[], mart: boolean): string | undefined {
  if (mart && variant?.volumeMl && variant.volumeMl > 0) {
    return variant.volumeMl < 1000 ? `${variant.volumeMl} ml` : `${variant.volumeMl / 1000} L`;
  }
  if (mart && variant?.netWeightGrams && variant.netWeightGrams > 0) {
    return variant.netWeightGrams < 1000 ? `${variant.netWeightGrams} g` : `${variant.netWeightGrams / 1000} kg`;
  }

  const option = variant?.optionValue.trim();
  if (mart) {
    return option && /^\d+(?:\.\d+)?\s*(?:ml|l|g|kg)$/i.test(option) ? option : undefined;
  }
  return foodTagValue(tags, "portion") || (option && !/^default$/i.test(option) ? option : undefined);
}

export function extractionDetails(tags: readonly string[], description?: string): string | undefined {
  const explicit = foodTagValue(tags, "extraction");
  if (explicit) return explicit;
  const text = [...tags, description ?? ""].join(" ").toLowerCase();
  const methods = [
    [/\bwood(?:en)?[ -]pressed\b/, "Wood-pressed"],
    [/\bcold[ -]pressed\b/, "Cold-pressed"],
    [/\bunrefined\b/, "Unrefined"],
    [/\bsingle[ -]origin\b/, "Single-origin"],
  ] as const;
  return methods.filter(([pattern]) => pattern.test(text)).map(([, label]) => label).join(" · ") || undefined;
}
