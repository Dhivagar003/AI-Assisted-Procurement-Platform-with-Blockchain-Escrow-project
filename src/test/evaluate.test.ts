import { test, expect } from "vitest";
import { evaluate } from "@/services/compute/evaluate";
const rows = Array.from({ length: 20 }, (_, i) => ({
  vendor: i % 2 ? "A" : "B",
  week: i + 1,
  onTime: !!(i % 2),
  units: i + 1,
  pricePaise: i === 19 ? 8000 : 1000,
}));
test("forecast uses temporal holdout and flags outlying prices", () => {
  const r = evaluate(JSON.stringify(rows));
  expect(r.count).toBe(4);
  expect(r.flags).toEqual([20]);
  expect(r.vendors[0]?.vendor).toBe("A");
  expect(r.mae).toBeLessThanOrEqual(r.baseline);
});
test("refuses insufficient or out-of-order history", () => {
  expect(() => evaluate("[]")).toThrow();
  expect(() => evaluate(JSON.stringify(rows.reverse()))).toThrow();
});
