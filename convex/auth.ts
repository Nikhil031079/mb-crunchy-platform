// Auth configuration for Convex 1.51.0 compatibility.
//
// The deployed backend doesn't support newer provider types (credentials, phone)
// from @convex-dev/auth@0.0.90. We use a minimal OIDC provider in auth.config.ts.
//
// Guest checkout works without authentication - see orders.create.
// Phone-based customer identification uses ensureCustomerByPhone.
//
// For account access, customers can log in via a separate authentication flow
// that will be implemented in a future phase.

import { convexAuth } from "@convex-dev/auth/server";

export const { auth, signIn, signOut, store, isAuthenticated } = convexAuth({
  providers: [],
});

/**
 * Sign in as anonymous guest.
 *
 * NOTE: This function is deprecated. Guest checkout does not require
 * authentication - the orders.create mutation handles guest identification
 * via phone number.
 *
 * Clients should NOT call this function for guest checkout.
 * Just navigate to the checkout page.
 */
export async function signInAsGuest(): Promise<void> {
  // No-op - guest checkout doesn't require auth
}

/**
 * Sign in with phone using OTP.
 *
 * NOTE: This function is not compatible with Convex 1.51.0 backend.
 * Phone OTP auth requires a custom implementation using the phoneOtp
 * provider from @convex-dev/auth@0.0.90, which generates the
 * `type: "phone"` provider format not supported by the deployed backend.
 *
 * For now, customers can still place orders as guests or identify themselves
 * by phone during checkout. Account features are pending implementation.
 */
export async function signInWithPhone(
  phone: string,
  code?: string,
): Promise<void> {
  // Not implemented - phone OTP requires backend upgrade
}
