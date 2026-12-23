// Goes over the texels of a model's faces, to paint its texture by place on the model.
// use(o, s, t, r): texel number and its weights on the face's three corners. margin: how far outside the face (share of
// it) texels are still taken (the filtering of the texture reads a border around each face).
export function eachTexel(corners, width, height, margin, use) {
  const [a, b, c] = corners.map(([u, v]) => [u * width, v * height]);
  const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
  if (!area) return;
  const xs = [a[0], b[0], c[0]], ys = [a[1], b[1], c[1]];
  for (let y = Math.max(0, Math.floor(Math.min(...ys)) - 2); y <= Math.min(height - 1, Math.max(...ys) + 2); y++)
    for (let x = Math.max(0, Math.floor(Math.min(...xs)) - 2); x <= Math.min(width - 1, Math.max(...xs) + 2); x++) {
      const s = ((b[0] - x) * (c[1] - y) - (c[0] - x) * (b[1] - y)) / area;
      const t = ((c[0] - x) * (a[1] - y) - (a[0] - x) * (c[1] - y)) / area;
      if (Math.min(s, t, 1 - s - t) >= -margin) use(y * width + x, s, t, 1 - s - t);
    }
}
