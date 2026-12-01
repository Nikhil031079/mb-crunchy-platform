import { extract10Digit } from "@convex/utils/phone";

export {
  formatIndianPhoneForDisplay,
  normalizeIndianPhone,
  stripCountryCode,
  validateIndianPhone,
} from "@convex/utils/phone";

/**
 * Extract the raw 10-digit portion from user input for display in the
 * +91 | XXXXXXXXXX input component. Returns empty string if invalid.
 */
export function extractDigitsForInput(input: string): string {
  const digits = extract10Digit(input);
  return digits ?? "";
}
