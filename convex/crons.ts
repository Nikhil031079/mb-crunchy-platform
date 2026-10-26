// ============================================================================
// MB CRUNCHY - Scheduled Jobs
// Registered crons run in the Convex backend on a fixed schedule. All crons
// delegate to internal mutations so the request path never depends on them.
// ============================================================================

import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Releases stock reserved by orders abandoned at the payment step before the
// reservation timeout elapses. Runs every 15 minutes; the timeout itself is
// configured via the RESERVATION_TIMEOUT_MINUTES environment variable.
//
// Before cancelling, the cron queries the Razorpay API for stale Razorpay
// orders to prevent a race where the cron cancels an order that was actually
// paid (webhook delayed). See maintenance.ts for details.
crons.interval(
  "cleanup-expired-reservations",
  { minutes: 15 },
  internal.maintenance.cleanupExpiredReservationsWithRazorpayCheck,
);

// Recovery for order-level purchase analytics (Phase 1). Purchase events are
// recorded immediately after payment finalization via the scheduler; if that
// run fails, the order's marker stays "pending". This sweep retries those
// orders so a transient analytics failure never loses a purchase event.
// Idempotent — orders already marked "recorded" are never selected.
crons.interval(
  "recover-purchase-analytics",
  { minutes: 30 },
  internal.analytics.recoverPendingPurchaseEvents,
  {},
);

export default crons;
