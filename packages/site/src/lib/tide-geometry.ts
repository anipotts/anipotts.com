export const HORIZONS = 4;
const points = Array.from({ length: 13 }, (_, i) => i * 144 - 144);
const n = (value: number) => value.toFixed(1);
export function crest(
  index: number,
  travel = 0,
  drift = 0,
  far = false,
  energy = 0,
) {
  const base = ((index + 0.55) / HORIZONS) * 860;
  // Both depths start at the authored shoreline. A longer swell runs
  // ahead of the ripples, exposing and then absorbing a lighter edge.
  const depth = 1 - index * 0.065;
  const swell = (travel * (far ? 540 : 910) + drift) * depth;
  const ripple = (travel * (far ? 445 : 625) + drift * 0.68) * depth;
  const ys = points.map(
    (x) =>
      base +
      62 * Math.sin((x - swell) / 390 + index * 1.9 + 2.2) +
      24 * Math.sin((x - ripple) / 205 + index * 4.3) +
      energy * (far ? -1 : 1) * 26 * Math.sin(x / 241 - travel * 3.5 + index),
  );
  let d = `M${points[0]} ${n(ys[0])}`;
  for (let i = 0; i < points.length - 1; i++) {
    const [a, b, c, z] = [i - 1, i, i + 1, i + 2].map((k) =>
      Math.min(points.length - 1, Math.max(0, k)),
    );
    d += `C${n(points[b] + (points[c] - points[a]) / 6)} ${n(ys[b] + (ys[c] - ys[a]) / 6)} ${n(points[c] - (points[z] - points[b]) / 6)} ${n(ys[c] - (ys[z] - ys[b]) / 6)} ${points[c]} ${n(ys[c])}`;
  }
  // Each horizon ends under the next one, so a frame repaints only its own.
  const floor = index === HORIZONS - 1 ? 1040 : base + 420;
  return `${d}L${points.at(-1)} ${n(floor)}L${points[0]} ${n(floor)}Z`;
}
