import { fitPrice, learnDemand } from "./learning";
// One product, one observation per week, oldest first. Hold out the newest 20%.
export function evaluate(text: string) {
  const data = JSON.parse(text);
  if (!Array.isArray(data) || data.length < 15 || data.length > 5000) throw Error();
  const rows = data.map((r: any, i) => {
    if (
      !r ||
      typeof r.vendor !== "string" ||
      !r.vendor.trim() ||
      r.vendor.length > 80 ||
      typeof r.onTime !== "boolean" ||
      !Number.isSafeInteger(r.units) ||
      r.units < 0 ||
      !Number.isSafeInteger(r.pricePaise) ||
      r.pricePaise <= 0 ||
      !Number.isSafeInteger(r.week) ||
      r.week < 1 ||
      (i && r.week !== data[i - 1].week + 1)
    )
      throw Error();
    return {
      week: Number(r.week),
      vendor: String(r.vendor).trim(),
      ok: Number(r.onTime),
      units: Number(r.units),
      price: Number(r.pricePaise),
    };
  });
  function train(xs: typeof rows) {
    const counts = new Map<string, { n: number; success: number; cost: number }>();
    for (const x of xs) {
      const a = counts.get(x.vendor) ?? { n: 0, success: 0, cost: 0 };
      a.n++;
      a.success += x.ok;
      a.cost += x.price;
      counts.set(x.vendor, a);
    }
    const mean = xs.reduce((s, r) => s + r.price, 0) / xs.length;
    return [...counts]
      .map(([vendor, a]) => {
        const probability = (a.success + 1) / (a.n + 2);
        return {
          vendor,
          probability,
          n: a.n,
          score: 0.75 * probability + 0.25 * Math.min(1, mean / (a.cost / a.n)),
        };
      })
      .sort((a, b) => b.score - a.score);
  }
  const n = Math.floor(rows.length * 0.8),
    trainSet = rows.slice(0, n),
    test = rows.slice(n);
  const model = train(trainSet);
  let error = 0,
    base = 0,
    brier = 0;
  for (const [j, r] of test.entries()) {
    const prior = rows.slice(0, n + j).map((x) => x.units),
      last = prior.at(-1)!;
    const demand = learnDemand(prior)?.forecast[0] ?? last;
    error += Math.abs(demand - r.units);
    base += Math.abs(last - r.units);
    brier += ((model.find((m) => m.vendor === r.vendor)?.probability ?? 0.5) - r.ok) ** 2;
  }
  const prices = trainSet.map((r) => r.price);
  return {
    vendors: train(rows),
    count: test.length,
    brier: brier / test.length,
    mae: error / test.length,
    baseline: base / test.length,
    flags: test.filter((r) => fitPrice(prices, r.price)?.unusual).map((r) => r.week),
    next: learnDemand(rows.map((r) => r.units))?.forecast[0] ?? rows.at(-1)!.units,
  };
}
