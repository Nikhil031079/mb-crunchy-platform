import { v } from "convex/values";
import { query } from "./_generated/server";
import { requireAdminRole } from "./utils/adminAuth";

const DAY_MS = 86_400_000;
const INDIA_OFFSET_MS = 19_800_000;
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export const getOverview = query({
  args: { sessionToken: v.string() },
  handler: async (ctx, { sessionToken }) => {
    await requireAdminRole(ctx, sessionToken, ["superadmin", "admin"]);

    const localNow = new Date(Date.now() + INDIA_OFFSET_MS);
    const year = localNow.getUTCFullYear();
    const month = localNow.getUTCMonth();
    const today = Date.UTC(year, month, localNow.getUTCDate()) - INDIA_OFFSET_MS;
    const monthStart = Date.UTC(year, month, 1) - INDIA_OFFSET_MS;
    const weekStart = today - 6 * DAY_MS;
    const days = Array.from({ length: 7 }, (_, index) => ({
      label: DAY_NAMES[new Date(weekStart + index * DAY_MS + INDIA_OFFSET_MS).getUTCDay()],
      revenuePaise: 0,
      orders: 0,
    }));
    const statusCounts: Record<string, number> = {};
    const itemSales = new Map<string, { name: string; count: number; revenuePaise: number }>();
    const orders = await ctx.db.query("orders")
      .filter((q) => q.eq(q.field("deletedAt"), undefined)).order("desc").collect();

    for (const order of orders) {
      statusCounts[order.status] = (statusCounts[order.status] ?? 0) + 1;
      const day = days[Math.floor((order.createdAt - weekStart) / DAY_MS)];
      if (day) {
        day.orders++;
        if (order.paymentStatus === "paid" && order.status !== "cancelled" && order.status !== "refunded") {
          day.revenuePaise += Math.round(order.total * 100);
        }
      }
      if (order.paymentStatus !== "paid" || order.status === "cancelled" || order.status === "refunded") continue;
      for (const item of order.items ?? []) {
        const sale = itemSales.get(item.name) ?? { name: item.name, count: 0, revenuePaise: 0 };
        sale.count += item.quantity;
        sale.revenuePaise += Math.round(item.unitPrice * 100) * item.quantity;
        itemSales.set(item.name, sale);
      }
    }

    const [products, customers, inventory] = await Promise.all([
      ctx.db.query("products").filter((q) => q.eq(q.field("deletedAt"), undefined)).collect(),
      ctx.db.query("customers").filter((q) => q.eq(q.field("deletedAt"), undefined)).collect(),
      ctx.db.query("inventory").filter((q) => q.eq(q.field("deletedAt"), undefined)).collect(),
    ]);
    const lowStock = inventory.filter((item) =>
      item.lowStockAlert !== undefined && item.stockQuantity <= item.lowStockAlert);
    const dailyRevenue = days.map(({ label, revenuePaise, orders }) => ({ label, revenue: revenuePaise / 100, orders }));
    const [yesterday, current] = dailyRevenue.slice(-2);
    const revenueChange = yesterday.revenue > 0
      ? ((current.revenue - yesterday.revenue) / yesterday.revenue) * 100
      : current.revenue > 0 ? 100 : 0;

    return {
      stats: {
        todayRevenue: current.revenue,
        revenueChange,
        todayOrderCount: current.orders,
        totalOrders: orders.length,
        totalCustomers: customers.length,
        newCustomersThisMonth: customers.filter((customer) => (customer.createdAt ?? 0) >= monthStart).length,
        totalProducts: products.length,
        lowStockCount: lowStock.length,
      },
      dailyRevenue,
      statusCounts,
      bestSellers: [...itemSales.values()].sort((a, b) => b.count - a.count).slice(0, 5)
        .map(({ name, count, revenuePaise }) => ({ name, count, revenue: revenuePaise / 100 })),
      lowStockItems: lowStock.slice(0, 5).map(({ _id, variantName, stockQuantity }) => ({ _id, variantName, stockQuantity })),
      recentOrders: orders.slice(0, 10).map(({ _id, customerName, total, status, createdAt }) =>
        ({ _id, customerName, total, status, createdAt })),
    };
  },
});
