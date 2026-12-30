export function metricChange(before, after, ratio = false) {
  const delta = after - before;
  if (before !== 0) return { value: delta / before * 100, unit: '%' };
  if (ratio) return { value: delta * 100, unit: 'ポイント' };
  return { value: delta ? Infinity * Math.sign(delta) : 0, unit: '%' };
}
