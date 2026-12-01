const appRoutes = new Set([
  "/", "/auth", "/cart", "/checkout", "/search", "/track-order", "/help",
  "/policy", "/policy/privacy", "/policy/terms", "/policy/shipping", "/policy/refund",
  "/account", "/account/profile", "/account/orders", "/account/addresses", "/account/favourites",
  "/kitchen", "/kitchen/login", "/kitchen/dashboard",
  "/admin", "/admin/login", "/admin/setup", "/admin/forgot-password", "/admin/dashboard",
  "/admin/business-units", "/admin/categories", "/admin/products", "/admin/combos",
  "/admin/party-packs", "/admin/offers", "/admin/orders", "/admin/reports",
  "/admin/inventory", "/admin/customers", "/admin/delivery-zones", "/admin/mart-pincodes",
  "/admin/shipping-zones", "/admin/shipping-rates", "/admin/shipping-config", "/admin/gst-setup",
  "/admin/shiprocket", "/admin/settings", "/admin/banners", "/admin/homepage-sections",
  "/admin/flash-sales", "/admin/happy-hour", "/admin/meal-deals",
]);

const securityHeaders = {
  "Content-Security-Policy": "base-uri 'self'; object-src 'none'; frame-ancestors 'self'",
  // Observe third-party resource requirements before enforcing their allowlist.
  "Content-Security-Policy-Report-Only": [
    "default-src 'self'",
    "script-src 'self' https://*.razorpay.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    "connect-src 'self' https://*.convex.cloud wss://*.convex.cloud https://*.convex.site https://*.razorpay.com",
    "frame-src 'self' https://*.razorpay.com",
  ].join("; "),
  "X-Frame-Options": "SAMEORIGIN",
  "Strict-Transport-Security": "max-age=31536000",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Content-Type-Options": "nosniff",
};

async function queryCatalog(origin, path, args, signal) {
  const response = await fetch(new URL("/api/query", origin), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ path, args, format: "json" }),
    signal,
  });
  if (!response.ok) throw new Error("Catalog lookup unavailable");
  const result = await response.json();
  if (result.status !== "success") throw new Error("Catalog lookup failed");
  return result.value;
}

async function routeExists(pathname, convexUrl) {
  if (appRoutes.has(pathname.toLowerCase()) || /^\/invoice\/[^/]+$/i.test(pathname)) {
    return true;
  }
  const parts = pathname.slice(1).split("/");
  if (parts.length > 3) return false;
  if (!convexUrl) return true;

  try {
    const [slug, categorySlug, productSlug] = parts.map(decodeURIComponent);
    const signal = AbortSignal.timeout(1800);
    const store = await queryCatalog(convexUrl, "businessUnits:getBySlug", { slug }, signal);
    if (!store) return false;
    if (!categorySlug) return true;

    const businessUnitId = store._id;
    if (productSlug) {
      return Boolean(await queryCatalog(
        convexUrl, "products:getBySlug", { businessUnitId, slug: productSlug }, signal,
      ));
    }

    const categories = await queryCatalog(
      convexUrl, "categories:getByBusinessUnit", { businessUnitId }, signal,
    );
    if (categories.length === 0 || categories.some((category) => category.slug === categorySlug)) {
      return true;
    }
    // The customer router also accepts legacy two-segment product links.
    const product = await queryCatalog(
      convexUrl, "products:getBySlug", { businessUnitId, slug: categorySlug }, signal,
    );
    return product?.status === "active" && categories.some((category) => category._id === product.categoryId);
  } catch {
    // Let the storefront handle routing when the catalog cannot be reached.
    return true;
  }
}

export async function onRequest(context) {
  const url = new URL(context.request.url);
  const isDocument = context.request.method === "GET" || context.request.method === "HEAD";
  // Keep catalog URLs stable and serve smaller images to compatible browsers.
  const image = /^\/((?:BU\d+|C\d+|[DM]HB|K-[CP]\d+|M-C\d+|MRT-\d+|PP\d+)\.png)$/.exec(url.pathname);
  if (isDocument && image) {
    const acceptsWebp = (context.request.headers.get("Accept") ?? "").split(",").some((entry) => {
      const [type, ...params] = entry.toLowerCase().split(";").map((part) => part.trim());
      return type === "image/webp" && !params.some((param) => /^q=0(?:\.0+)?$/.test(param));
    });
    if (acceptsWebp) {
      const optimized = new URL(`/optimized/${image[1].replace(/\.png$/, ".webp")}`, url);
      const asset = await context.env.ASSETS.fetch(new Request(optimized, context.request));
      if (asset.status === 304 || (asset.ok && asset.headers.get("Content-Type")?.startsWith("image/webp"))) {
        const headers = new Headers(asset.headers);
        headers.append("Vary", "Accept");
        return new Response(asset.body, { status: asset.status, headers });
      }
    }
    const original = await context.next();
    const headers = new Headers(original.headers);
    headers.append("Vary", "Accept");
    return new Response(original.body, { status: original.status, headers });
  }

  const response = await context.next();
  if (!response.headers.get("content-type")?.includes("text/html")) return response;

  const pathname = url.pathname.replace(/\/+$/, "") || "/";
  const missing = isDocument && response.status === 200 &&
    (pathname.startsWith("/assets/") ||
      !(await routeExists(pathname, context.env.VITE_CONVEX_URL)));
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(securityHeaders)) headers.set(name, value);

  if (missing) headers.set("Cache-Control", "no-store");

  return new Response(response.body, {
    status: missing ? 404 : response.status,
    headers,
  });
}
