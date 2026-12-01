import { afterEach, describe, expect, it, vi } from "vitest";
import { onRequest } from "../../functions/_middleware.js";

const convexUrl = "https://example.convex.cloud";

function requestPage(path, contentType = "text/html") {
  return onRequest({
    request: new Request(`https://example.pages.dev${path}`),
    env: { VITE_CONVEX_URL: convexUrl },
    next: async () => new Response("asset body", {
      headers: { "Content-Type": contentType },
    }),
  });
}

function mockCatalog(queries) {
  vi.stubGlobal("fetch", vi.fn(async (url, options) => {
    const { path, args } = JSON.parse(options.body);
    expect(url.href).toBe(`${convexUrl}/api/query`);
    return Response.json({ status: "success", value: queries[path](args) });
  }));
}

afterEach(() => vi.unstubAllGlobals());

describe("Cloudflare storefront middleware", () => {
  it("sets security headers on HTML and passes through crawl assets", async () => {
    const home = await requestPage("/");
    expect(home.status).toBe(200);
    expect(home.headers.get("Content-Security-Policy")).toContain("frame-ancestors 'self'");
    expect(home.headers.get("Content-Security-Policy-Report-Only")).toContain("https://*.razorpay.com");
    expect(home.headers.get("X-Frame-Options")).toBe("SAMEORIGIN");
    expect(home.headers.get("Strict-Transport-Security")).toBe("max-age=31536000");
    expect((await requestPage("/sitemap.xml", "application/xml")).status).toBe(200);
    expect((await requestPage("/assets/missing.js")).status).toBe(404);
  });

  it("returns 404 for missing catalog routes and preserves legacy product links", async () => {
    mockCatalog({
      "businessUnits:getBySlug": ({ slug }) => slug === "mb-kitchen" ? { _id: "store" } : null,
      "categories:getByBusinessUnit": () => [{ _id: "category", slug: "burgers" }],
      "products:getBySlug": ({ slug }) =>
        slug === "veg-burger" ? { categoryId: "category", status: "active" } : null,
    });
    expect((await requestPage("/missing-store")).status).toBe(404);
    expect((await requestPage("/mb-kitchen/burgers")).status).toBe(200);
    expect((await requestPage("/mb-kitchen/missing-category")).status).toBe(404);
    expect((await requestPage("/mb-kitchen/veg-burger")).status).toBe(200);
    expect((await requestPage("/mb-kitchen/burgers/veg-burger")).status).toBe(200);
    const missingProduct = await requestPage("/mb-kitchen/burgers/missing-product");
    expect(missingProduct.status).toBe(404);
    expect(missingProduct.headers.get("Cache-Control")).toBe("no-store");
  });

  it("leaves catalog routing to the storefront during backend outages", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("Offline")));
    expect((await requestPage("/mb-kitchen/burgers")).status).toBe(200);
  });
});
