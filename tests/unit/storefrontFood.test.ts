import { afterEach, describe, expect, it, vi } from "vitest";
import { extractionDetails, foodDiet, foodSize, foodTagValue } from "../../src/utils/storefront-food";
import { isStoreCurrentlyOpen as clientOpen } from "../../src/utils/store-hours";
import { isStoreCurrentlyOpen as serverOpen } from "../../convex/utils/storeHours";
import type { ProductVariant } from "../../src/types";

const variant: ProductVariant = {
  optionName: "", optionValue: "Default", price: 100, isDefault: true, sortOrder: 0, active: true,
};

afterEach(() => vi.useRealTimers());

describe("Storefront food information", () => {
  it("uses food classifications and keeps unknown diets unknown", () => {
    expect(foodDiet("non-veg", ["vegetarian"])).toBe("non-veg");
    expect(foodDiet(undefined, ["vegetarian"])).toBe("veg");
    expect(foodDiet(undefined, ["cooking oil"])).toBeUndefined();
  });
  it("uses measured pack volume or net weight and keeps unknown portions unknown", () => {
    expect(foodSize({ ...variant, volumeMl: 500, netWeightGrams: 650 }, [], true)).toBe("500 ml");
    expect(foodSize({ ...variant, netWeightGrams: 250 }, [], true)).toBe("250 g");
    expect(foodSize({ ...variant, optionValue: "1 L" }, [], true)).toBe("1 L");
    expect(foodSize(variant, ["portion: 6 pieces"], false)).toBe("6 pieces");
    expect(foodSize(variant, [], false)).toBeUndefined();
  });
  it("shows authored packaging and explicit extraction claims only", () => {
    expect(extractionDetails(["cold-pressed"])).toBe("Cold-pressed");
    expect(extractionDetails(["extraction: Wood-pressed, unrefined"])).toBe("Wood-pressed, unrefined");
    expect(extractionDetails(["spice", "natural"])).toBeUndefined();
    expect(foodTagValue([" Packaging: Leak-proof & tamper-evident packaging"], "packaging")).toBe("Leak-proof & tamper-evident packaging");
  });
});

it("leaves Kitchen schedules and the manual pause enforced while Mart accepts orders after hours", () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-02T04:00:00Z"));
  const settings = { isOpen: true, openingHours: { wednesday: { open: "11:00", close: "21:00" } } };
  for (const open of [clientOpen, serverOpen]) {
    expect(open(settings)).toBe(false);
    expect(open(settings, true)).toBe(true);
    expect(open({ ...settings, isOpen: false }, true)).toBe(false);
  }
});
