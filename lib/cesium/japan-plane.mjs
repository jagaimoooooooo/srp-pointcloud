// 平面直角座標系（1〜19系、GRS80）-> 経度、緯度（度）。国土地理院「平面直角座標から緯度、経度への換算」（河瀬 2011）の級数。
// LASの並びに合わせ、入力は [東, 北]（測量のY, X）、m
const ZONES = [[33, 129.5], [33, 131], [36, 132 + 1 / 6], [33, 133.5], [36, 134 + 1 / 3], [36, 136], [36, 137 + 1 / 6], [36, 138.5], [36, 139 + 5 / 6], [40, 140 + 5 / 6], [44, 140.25], [44, 142.25], [44, 144.25], [26, 142], [26, 127.5], [26, 124], [26, 131], [20, 136], [26, 154]];
const a = 6378137, n = 1 / (2 * 298.257222101 - 1), n2 = n * n, n3 = n2 * n, n4 = n3 * n, R = .9999 * a / (1 + n) * (1 + n2 / 4 + n4 / 64), e = 2 * Math.sqrt(n) / (1 + n), rad = Math.PI / 180;
const AL = [n / 2 - 2 * n2 / 3 + 5 * n3 / 16 + 41 * n4 / 180, 13 * n2 / 48 - 3 * n3 / 5 + 557 * n4 / 1440, 61 * n3 / 240 - 103 * n4 / 140, 49561 * n4 / 161280], BE = [n / 2 - 2 * n2 / 3 + 37 * n3 / 96 - n4 / 360, n2 / 48 + n3 / 15 - 437 * n4 / 1440, 17 * n3 / 480 - 37 * n4 / 840, 4397 * n4 / 161280];
export function japanPlane(zone) {
  const z = ZONES[zone - 1]; if (!z) throw new Error('平面直角座標系の番号は1〜19です'); const f = z[0] * rad, t0 = Math.sinh(Math.atanh(Math.sin(f)) - e * Math.atanh(e * Math.sin(f))), x0 = Math.atan(t0), m0 = x0 + AL.reduce((s, c, j) => s + c * Math.sin(2 * (j + 1) * x0), 0);
  return Object.assign(([east, north]) => { const u = north / R + m0, v = east / R; let p = u, q = v; BE.forEach((c, j) => { const k = 2 * (j + 1); p -= c * Math.sin(k * u) * Math.cosh(k * v); q -= c * Math.cos(k * u) * Math.sinh(k * v); });
    const ps = Math.asinh(Math.sin(p) / Math.hypot(Math.sinh(q), Math.cos(p))); let la = Math.atan(Math.sinh(ps)); for (let i = 0; i < 6; i++) la = Math.atan(Math.sinh(ps + e * Math.atanh(e * Math.sin(la)))); return [z[1] + Math.atan2(Math.sinh(q), Math.cos(p)) / rad, la / rad]; }, { smooth: true }); // smooth: see SrpSource.open
}
