import { beforeEach, describe, expect, it, vi } from "vitest";
import { getAdminOrderExport, getAdminOrderPage, getAdminOrderSelection } from "../../convex/orders";
import { requireAdminRole } from "../../convex/utils/adminAuth";

vi.mock("../../convex/utils/adminAuth", () => ({
  requireAdminRole: vi.fn(),
  requireAdminSession: vi.fn(),
}));

const filters = { query: "", status: "all", paymentStatus: "all", businessUnitId: "all", orderType: "all" };
const args = { sessionToken: "fixture", filters, sort: "total", direction: "desc", page: 1, kitchen: false };

function fixture() {
  const orders = Array.from({ length: 45 }, (_, index) => ({
    _id: `order-${index}`, _creationTime: index, createdAt: index,
    orderNumber: `MB-FIXTURE-${index}`, customerName: index % 2 ? "Taylor" : "River",
    customerPhone: "fixture", deliveryAddress: "private",
    status: index < 4 ? "preparing" : "delivered", paymentStatus: "paid", orderType: "pickup",
    total: index % 3, items: [{ quantity: 2 }],
  }));
  const query = {
    withIndex: vi.fn().mockReturnThis(),
    filter: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    collect: vi.fn(async () => [...orders]),
  };
  return { ctx: { db: { query: vi.fn().mockReturnValue(query) } }, orders, query };
}

function handler<TArgs, TResult>(fn: unknown) {
  return (fn as {
    _handler: (ctx: ReturnType<typeof fixture>["ctx"], args: TArgs) => Promise<TResult>;
  })._handler;
}

type Page = { rows: { _id: string; total: number }[]; page: number; pageCount: number; matchingCount: number };

beforeEach(() => vi.resetAllMocks());

describe("Admin order pages", () => {
  it("globally sorts matching orders with stable ties and clamps an outdated page", async () => {
    const { ctx } = fixture();
    const page = handler<typeof args, Page>(getAdminOrderPage);
    const first = await page(ctx, args);
    const second = await page(ctx, { ...args, page: 2 });
    const last = await page(ctx, { ...args, page: 10 });
    expect(first).toMatchObject({ page: 1, pageCount: 3, matchingCount: 45 });
    expect([first.rows.length, second.rows.length, last.rows.length]).toEqual([20, 20, 5]);
    expect(last.page).toBe(3);
    const rows = [...first.rows, ...second.rows, ...last.rows];
    expect(new Set(rows.map((row) => row._id)).size).toBe(45);
    expect(rows.map((row) => row.total)).toEqual(rows.map((row) => row.total).sort((a, b) => b - a));
    expect(first.rows[0]._id).toBe("order-44");
  });

  it("retains the active kitchen queue independently of table page", async () => {
    const { ctx } = fixture();
    const page = handler<typeof args, Page>(getAdminOrderPage);
    const result = await page(ctx, { ...args, page: 3, kitchen: true });
    expect(result.rows.map((row) => row._id)).toEqual(["order-0", "order-1", "order-2", "order-3"]);
    expect(result.matchingCount).toBe(45);
  });

  it("selects and exports all search matches across page boundaries", async () => {
    const { ctx } = fixture();
    const search = { ...args, filters: { ...filters, query: " river " } };
    const select = handler<typeof args, object[]>(getAdminOrderSelection);
    const exportOrders = handler<typeof args, { total: number; itemCount: number }[]>(getAdminOrderExport);
    const selected = await select(ctx, search);
    const exported = await exportOrders(ctx, search);
    expect(selected).toHaveLength(23);
    expect(exported).toHaveLength(23);
    expect(selected[0]).toEqual({
      id: "order-0", status: "preparing", paymentStatus: "paid", orderType: "pickup",
    });
    expect(exported[0]).toMatchObject({ total: 2, itemCount: 2 });
    expect(exported[0]).not.toHaveProperty("deliveryAddress");
  });

  it("checks staff permissions before querying orders", async () => {
    vi.mocked(requireAdminRole).mockRejectedValueOnce(new Error("Insufficient permissions"));
    const { ctx } = fixture();
    const page = handler<typeof args, Page>(getAdminOrderPage);
    await expect(page(ctx, args)).rejects.toThrow("Insufficient permissions");
    expect(ctx.db.query).not.toHaveBeenCalled();
  });
});
