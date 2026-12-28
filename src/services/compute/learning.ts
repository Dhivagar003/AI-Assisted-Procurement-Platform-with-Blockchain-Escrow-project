// Fit a regularised time trend on one item's weekly counts. Keep the current
// rules for sparse series. Check rolling one-step errors before extrapolating.
export function learnDemand(history: number[]) {
  if (
    history.length < 8 ||
    history.some((x) => !Number.isFinite(x) || x < 0) ||
    history.filter((x) => x > 0).length < 5
  )
    return null;
  function predict(y: number[], ahead: number) {
    const mean = y.reduce((a, b) => a + b, 0) / y.length;
    const centre = (y.length - 1) / 2;
    const slope =
      y.reduce((s, v, i) => s + (i - centre) * (v - mean), 0) /
      (4 + y.reduce((s, _, i) => s + (i - centre) ** 2, 0));
    return Math.max(0, Math.round(mean + slope * (centre + ahead)));
  }
  let error = 0,
    base = 0;
  for (let i = history.length - 3; i < history.length; i++) {
    error += Math.abs(history[i]! - predict(history.slice(0, i), 1));
    base += Math.abs(history[i]! - history[i - 1]!);
  }
  if (error >= base) return null;
  return {
    forecast: [1, 2, 3, 4].map((k) => predict(history, k)),
    mae: error / 3,
    baseline: base / 3,
  };
}

// A single-item reference distribution fitted on past completed orders only.
export function fitPrice(samples: number[], price: number) {
  if (
    samples.length < 10 ||
    samples.some((x) => !Number.isFinite(x) || x <= 0) ||
    !Number.isFinite(price)
  )
    return null;
  const median = (vs: number[]) => {
    const a = vs.slice().sort((x, y) => x - y);
    return (a[Math.floor(a.length / 2)]! + a[Math.floor((a.length - 1) / 2)]!) / 2;
  };
  const mid = median(samples),
    mad = median(samples.map((x) => Math.abs(x - mid)));
  const radius = Math.max(0.1 * mid, 3 * 1.4826 * mad);
  return {
    low: Math.max(0, mid - radius),
    high: mid + radius,
    mid,
    unusual: Math.abs(price - mid) > radius,
  };
}
