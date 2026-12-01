// ============================================================================
// MB CRUNCHY - Client Analytics & Attribution (Phase 1)
//
// Thin, best-effort wrapper around the existing `analytics.trackEvent`
// mutation plus landing-page UTM capture. Every function is fire-and-forget:
// analytics can never block, delay or break cart, checkout, pricing,
// payments or any other customer flow. Failures are swallowed.
// ============================================================================

import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { convexClient } from "@/lib/convex";

const ANALYTICS_SESSION_STORAGE_KEY = "mb_analytics_session_id";
const UTM_STORAGE_KEY = "mb_utm_attribution";

// Bounds mirrored from convex/analytics.ts so the client never emits a value
// that the server would reject.
const SESSION_ID_MAX_LENGTH = 128;
const UTM_VALUE_MAX_LENGTH = 100;
const SEARCH_QUERY_MAX_LENGTH = 100;

export type AnalyticsEventType =
  | "view"
  | "search"
  | "add_to_cart"
  | "purchase"
  | "share";

export interface TrackEventArgs {
  businessUnitId: string;
  eventType: AnalyticsEventType;
  catalogItemId?: string;
  metadata?: Record<string, unknown>;
}

/**
 * Campaign attribution captured from a landing URL. Only a fixed set of
 * standard keys is ever read, so no arbitrary query params leak into the
 * order or the analytics event.
 */
export interface UtmAttribution {
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  utmTerm?: string;
  utmContent?: string;
  gclid?: string;
}

/**
 * Trim, drop control characters, cap length and collapse blanks to undefined.
 * Applied to every captured UTM value (defense-in-depth; the server
 * re-validates on order creation).
 */
function sanitizeAttributionValue(value: string | null): string | undefined {
  if (value === null) return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0) return undefined;
  if (trimmed.length > UTM_VALUE_MAX_LENGTH) return undefined;
  for (let i = 0; i < trimmed.length; i++) {
    const code = trimmed.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return undefined;
  }
  return trimmed;
}

/**
 * Parse the fixed set of campaign parameters out of a query string.
 * Pure and side-effect free; returns null when nothing was captured.
 */
export function parseUtmFromSearch(search: string): UtmAttribution | null {
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(search);
  } catch {
    return null;
  }

  const attribution: UtmAttribution = {
    utmSource: sanitizeAttributionValue(params.get("utm_source")),
    utmMedium: sanitizeAttributionValue(params.get("utm_medium")),
    utmCampaign: sanitizeAttributionValue(params.get("utm_campaign")),
    utmTerm: sanitizeAttributionValue(params.get("utm_term")),
    utmContent: sanitizeAttributionValue(params.get("utm_content")),
    gclid: sanitizeAttributionValue(params.get("gclid")),
  };

  const hasValue = Object.values(attribution).some(
    (value) => value !== undefined,
  );
  return hasValue ? attribution : null;
}

/**
 * Persist the first-touch attribution for the browser session.
 *
 * Attribution rule: first-touch within a session wins. The first landing URL
 * that carries campaign parameters is stored once; later internal navigation
 * (including revisits without params) never overwrites it. Storage is
 * session-scoped (sessionStorage) — no cookies, no cross-session tracking.
 */
export function captureLandingUtm(search?: string): void {
  try {
    if (typeof window === "undefined") return;
    const source = search ?? window.location.search;
    const parsed = parseUtmFromSearch(source);
    if (!parsed) return;
    if (sessionStorage.getItem(UTM_STORAGE_KEY)) return;
    sessionStorage.setItem(UTM_STORAGE_KEY, JSON.stringify(parsed));
  } catch {
    // Storage unavailable — attribution is optional, never block the app.
  }
}

/** Read the persisted first-touch attribution for this session, if any. */
export function getUtmAttribution(): UtmAttribution | undefined {
  try {
    if (typeof window === "undefined") return undefined;
    const raw = sessionStorage.getItem(UTM_STORAGE_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as UtmAttribution;
    if (typeof parsed !== "object" || parsed === null) return undefined;
    return parsed;
  } catch {
    return undefined;
  }
}

/** Stable, anonymous per-tab session id. Never derived from personal data. */
export function getAnalyticsSessionId(): string {
  try {
    const existing = sessionStorage.getItem(ANALYTICS_SESSION_STORAGE_KEY);
    if (existing) return existing;
    const generated =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    const bounded = generated.slice(0, SESSION_ID_MAX_LENGTH);
    sessionStorage.setItem(ANALYTICS_SESSION_STORAGE_KEY, bounded);
    return bounded;
  } catch {
    // Storage unavailable (private mode / SSR) — fall back to an ephemeral id.
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  }
}

/**
 * Record one analytics event. Fire-and-forget: returns immediately, never
 * throws, never awaits. Callers are free to invoke this from React effects,
 * stores or event handlers without any error handling of their own.
 */
export function trackEvent(args: TrackEventArgs): void {
  try {
    const sessionId = getAnalyticsSessionId();
    void convexClient
      .mutation(api.analytics.trackEvent, {
        businessUnitId: args.businessUnitId as Id<"businessUnits">,
        eventType: args.eventType,
        ...(args.catalogItemId !== undefined
          ? { catalogItemId: args.catalogItemId as Id<"catalogItems"> }
          : {}),
        sessionId,
        ...(args.metadata !== undefined ? { metadata: args.metadata } : {}),
      })
      .catch(() => {
        // Best-effort — a rejected analytics event is never surfaced.
      });
  } catch {
    // Synchronous failure (e.g. missing Convex URL) — swallow.
  }
}

/**
 * Bound and trim a raw search query before it is attached to a `search`
 * event. Keeps the payload minimal and free of control characters.
 */
export function normalizeSearchQuery(query: string): string | undefined {
  const trimmed = query.trim();
  if (trimmed.length === 0) return undefined;
  return trimmed.slice(0, SEARCH_QUERY_MAX_LENGTH);
}
