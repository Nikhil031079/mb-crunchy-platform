import { beforeEach, describe, expect, it, vi } from "vitest";
import { getInventoryReportMovement, getSalesReportPage } from "../../convex/orders";
import { requireAdminRole } from "../../convex/utils/adminAuth";

vi.mock("../../convex/utils/adminAuth", () => ({
  requireAdminRole: vi.fn(),
  requireAdminSession: vi.fn(),
}));

function handler<TContext, TArgs, TResult>(query: unknown) {
  return (query as { _handler: (ctx: TContext, args: TArgs) => Promise<TResult> })._handler;
}

type SalesArgs = {
  sessionToken: string;
  start: number;
  end: number;
  paginationOpts: { cursor: string | null; numItems: number };
};

beforeEach(() => vi.resetAllMocks());

describe("Admin reports", () => {
  it("denies access before reading order data", async () => {
    vi.mocked(requireAdminRole).mockRejectedValueOnce(new Error("Insufficient permissions"));
    const ctx = { db: { query: vi.fn() } };
    const run = handler<typeof ctx, SalesArgs, unknown>(getSalesReportPage);
    await expect(run(ctx, {
      sessionToken: "fixture", start: 100, end: 200, paginationOpts: { cursor: null, numItems: 100 },
    })).rejects.toThrow("Insufficient permissions");
    expect(ctx.db.query).not.toHaveBeenCalled();
  });

  it("uses exclusive date bounds, preserves the cursor, and projects only report fields", async () => {
    const indexRange = { gte: vi.fn().mockReturnThis(), lt: vi.fn().mockReturnThis() };
    const filter = { field: vi.fn().mockReturnThis(), eq: vi.fn() };
    const order = {
      _id: "order1", orderNumber: "MB-FIXTURE", createdAt: 150, customerPhone: "fixture",
      deliveryAddress: { private: "fixture" }, razorpaySignature: "fixture",
      items: [{ catalogItemId: "catalog1", name: "Soup", quantity: 2, unitPrice: 80, image: "unused" }],
    };
    const query = {
      withIndex: vi.fn((_name, bounds) => { bounds(indexRange); return query; }),
      filter: vi.fn((predicate) => { predicate(filter); return query; }),
      order: vi.fn().mockReturnThis(),
      paginate: vi.fn().mockResolvedValue({ page: [order], continueCursor: "next-page", isDone: false }),
    };
    const ctx = { db: { query: vi.fn().mockReturnValue(query) } };
    const run = handler<typeof ctx, SalesArgs, { page: unknown[]; continueCursor: string; isDone: boolean }>(getSalesReportPage);
    const result = await run(ctx, {
      sessionToken: "fixture", start: 100, end: 200, paginationOpts: { cursor: "existing-page", numItems: 800 },
    });
    expect(query.withIndex).toHaveBeenCalledWith("by_created_at", expect.any(Function));
    expect(indexRange.gte).toHaveBeenCalledWith("createdAt", 100);
    expect(indexRange.lt).toHaveBeenCalledWith("createdAt", 200);
    expect(filter.field).toHaveBeenCalledWith("deletedAt");
    expect(query.paginate).toHaveBeenCalledWith(expect.objectContaining({ cursor: "existing-page", numItems: 100 }));
    expect(result).toMatchObject({ continueCursor: "next-page", isDone: false });
    expect(result.page[0]).not.toHaveProperty("deliveryAddress");
    expect(result.page[0]).not.toHaveProperty("razorpaySignature");
    expect(result.page[0]).toHaveProperty("items", [{ catalogItemId: "catalog1", name: "Soup", quantity: 2, unitPrice: 80 }]);
  });

  it("combines only the queried inventory variants without returning order records", async () => {
    const eligibleOrders = [
      { items: [{ catalogItemId: "catalog1", variantName: "Large", quantity: 2 }] },
      { items: [
        { catalogItemId: "catalog1", variantName: "Large", quantity: 3 },
        { catalogItemId: "catalog1", variantName: "Small", quantity: 1 },
      ] },
    ];
    const indexRange = { gte: vi.fn().mockReturnThis(), lte: vi.fn().mockReturnThis() };
    const filter = {
      field: (name: string) => name,
      and: vi.fn(),
      eq: vi.fn(),
      neq: vi.fn(),
    };
    const withIndex = vi.fn((_index, bounds) => {
      bounds(indexRange);
      return { filter: (predicate: (q: typeof filter) => void) => { predicate(filter); return eligibleOrders; } };
    });
    const ctx = { db: { query: vi.fn().mockReturnValue({ withIndex }) } };
    const run = handler<typeof ctx, { sessionToken: string; asOf: number }, [string, number][]>(getInventoryReportMovement);
    const asOf = Date.UTC(2026, 11, 1);
    await expect(run(ctx, { sessionToken: "fixture", asOf })).resolves.toEqual([
      ["catalog1::Large", 5], ["catalog1::Small", 1],
    ]);
    expect(indexRange.gte).toHaveBeenCalledWith("createdAt", asOf - 90 * 86_400_000);
    expect(indexRange.lte).toHaveBeenCalledWith("createdAt", asOf);
    expect(filter.eq).toHaveBeenCalledWith("paymentStatus", "paid");
    expect(filter.neq).toHaveBeenCalledWith("status", "cancelled");
    expect(filter.neq).toHaveBeenCalledWith("status", "refunded");
  });
});
