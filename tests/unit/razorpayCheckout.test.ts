import { createHmac } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { claimRazorpayOrder, updateRazorpayOrderId } from "../../convex/orders";
import { createOrder } from "../../convex/razorpay";
import { encodeWebhookSignature } from "../../convex/razorpayWebhook";

function handler<TCtx, TArgs, TResult>(fn: unknown) {
  return (fn as { _handler: (ctx: TCtx, args: TArgs) => Promise<TResult> })._handler;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Razorpay webhook verification", () => {
  it("encodes a raw body HMAC in Razorpay's documented hexadecimal format", async () => {
    const rawBody = '{"event":"payment.captured"}';
    const secret = "fixture-secret";
    const encoder = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
    );
    const digest = await crypto.subtle.sign("HMAC", key, encoder.encode(rawBody));
    expect(encodeWebhookSignature(digest)).toBe(createHmac("sha256", secret).update(rawBody).digest("hex"));
  });
});

describe("Razorpay order creation", () => {
  const claim = { orderId: "order", amount: 19900, keyId: "rzp_test_fixture", claimId: "attempt" };

  it("keeps one active claim and reuses the linked order on subsequent attempts", async () => {
    const order = {
      _id: "order", orderNumber: "MB-FIXTURE", total: 199,
      status: "awaiting_payment", paymentStatus: "pending", paymentMethod: "razorpay",
    };
    const ctx = { db: {
      get: async () => order,
      patch: async (_id: string, fields: object) => { Object.assign(order, fields); },
    } };
    const reserve = handler<typeof ctx, typeof claim, object>(claimRazorpayOrder);
    const complete = handler<typeof ctx, typeof claim & { razorpayOrderId?: string }, void>(updateRazorpayOrderId);

    await expect(reserve(ctx, claim)).resolves.toMatchObject({ kind: "claimed", amount: 19900 });
    await expect(reserve(ctx, { ...claim, claimId: "other" })).resolves.toEqual({ kind: "busy" });
    await expect(complete(ctx, { ...claim, claimId: "other", razorpayOrderId: "order_stale" })).rejects.toThrow("expired");
    await complete(ctx, { ...claim, razorpayOrderId: "order_gateway" });
    await expect(reserve(ctx, claim)).resolves.toEqual({ kind: "existing", razorpayOrderId: "order_gateway", verifyGatewayOrder: false });
    await expect(reserve(ctx, { ...claim, amount: 100 })).rejects.toThrow("order total");
    await expect(reserve(ctx, { ...claim, keyId: "rzp_live_fixture" })).rejects.toThrow("configuration changed");
  });

  it("reuses a saved gateway order without issuing another gateway request", async () => {
    vi.stubEnv("RAZORPAY_KEY_ID", claim.keyId);
    vi.stubEnv("RAZORPAY_KEY_SECRET", "fixture-secret");
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const ctx = { runMutation: vi.fn().mockResolvedValue({
      kind: "existing", razorpayOrderId: "order_gateway",
    }) };
    const start = handler<typeof ctx, { orderId: string; amount: number }, object>(createOrder);
    await expect(start(ctx, claim)).resolves.toEqual({ razorpayOrderId: "order_gateway", keyId: claim.keyId });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("blocks a legacy gateway order whose amount no longer matches", async () => {
    vi.stubEnv("RAZORPAY_KEY_ID", claim.keyId);
    vi.stubEnv("RAZORPAY_KEY_SECRET", "fixture-secret");
    const fetch = vi.fn().mockResolvedValue(Response.json({ amount: 100, currency: "INR" }));
    vi.stubGlobal("fetch", fetch);
    const ctx = { runMutation: vi.fn().mockResolvedValue({
      kind: "existing", razorpayOrderId: "order_gateway", verifyGatewayOrder: true,
    }) };
    const start = handler<typeof ctx, { orderId: string; amount: number }, object>(createOrder);
    await expect(start(ctx, claim)).rejects.toThrow("needs review");
    expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/orders\/order_gateway$/), expect.any(Object));
    expect(ctx.runMutation).toHaveBeenCalledTimes(1);
  });
});

describe("Razorpay browser checkout", () => {
  it("uses the key returned for this order and treats dismissal as a retryable cancellation", async () => {
    const { openRazorpayCheckout } = await import("../../src/hooks/use-razorpay");
    const onOpen = vi.fn();
    class Gateway {
      constructor(private readonly options: { key: string; order_id: string; modal: { ondismiss: () => void } }) {}
      on() {}
      open() {
        onOpen(this.options);
        this.options.modal.ondismiss();
      }
    }
    vi.stubGlobal("window", { Razorpay: Gateway });
    const createRazorpayOrder = vi.fn().mockResolvedValue({
      razorpayOrderId: "order_gateway", keyId: "rzp_test_from_server",
    });
    const verifyRazorpayPayment = vi.fn();

    const result = await openRazorpayCheckout({
      orderId: "fixture" as Parameters<typeof openRazorpayCheckout>[0]["orderId"],
      amount: 199,
      businessName: "MB Crunchy",
      createRazorpayOrder,
      verifyRazorpayPayment,
    });

    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({
      key: "rzp_test_from_server", order_id: "order_gateway", amount: 19900,
    }));
    expect(result).toEqual({ success: false });
    expect(verifyRazorpayPayment).not.toHaveBeenCalled();
  });
});
