import { expect, it, vi } from "vitest";
import { create } from "../../convex/orders";

it("retries an existing order within the selected store when a legacy key is shared", async () => {
  const rows = [
    { _id: "kitchen-order", businessUnitId: "kitchen", orderNumber: "MB-KITCHEN", customerPhone: "+919876543210", total: 199 },
    { _id: "mart-order", businessUnitId: "mart", orderNumber: "MB-MART", customerPhone: "+919876543210", total: 199 },
  ];
  type Condition = (row: Record<string, unknown>) => boolean;
  const expression = {
    field: (name: string) => name,
    eq: (field: string, value: unknown): Condition => (row) => row[field] === value,
    and: (...conditions: Condition[]): Condition => (row) => conditions.every((condition) => condition(row)),
  };
  const query = {
    withIndex: vi.fn().mockReturnThis(),
    filter: (build: (builder: typeof expression) => Condition) => ({
      first: async () => rows.find(build(expression)) ?? null,
    }),
  };
  const ctx = {
    auth: { getUserIdentity: async () => null },
    db: { query: vi.fn().mockReturnValue(query) },
  };
  const args = { businessUnitId: "mart", customerPhone: "+919876543210", total: 199, idempotencyKey: "legacy-key" };
  const run = (create as unknown as {
    _handler: (context: typeof ctx, input: typeof args) => Promise<unknown>;
  })._handler;
  await expect(run(ctx, args)).resolves.toEqual({
    orderId: "mart-order", orderNumber: "MB-MART", existing: true,
  });
});
