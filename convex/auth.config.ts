import type { AuthConfig } from "convex/server";

// The deployed Convex backend (CLI 1.51.0) only supports:
// - OIDC: { domain, applicationID }
// - Custom JWT: { type: "customJwt", issuer, jwks, algorithm, applicationID? }
//
// The @convex-dev/auth@0.0.90 generates newer provider types (credentials, phone)
// that are not recognized by the old backend. We use a minimal OIDC provider
// and handle auth flows via the API layer instead.

// NOTE: Phone OTP and Anonymous providers are not supported by Convex 1.51.0.
// Guest checkout works without authentication - see orders.create.
// Phone-based customer identification uses ensureCustomerByPhone.

const siteUrl = process.env.CONVEX_SITE_URL ?? "http://localhost:5173";

export default {
  providers: [
    {
      domain: siteUrl,
      applicationID: "convex",
    },
  ],
} satisfies AuthConfig;
