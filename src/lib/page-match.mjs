// @ts-check
/**
 * Reconnaît une page de notice sur une photo, sans IA (même famille d'algorithme que « ORB ») :
 *  1. on repère les coins marquants de l'image et on décrit chacun par 256 bits
 *  2. on compare ceux de la photo à ceux de chaque page : quelques pages candidates
 *  3. on calcule la déformation (perspective) photo → page
 *  4. on redresse la photo et on la superpose à la page : seule la bonne colle partout
 *     (deux pages qui se suivent se ressemblent beaucoup, cette étape les départage)
 */

const PATCH = 15;
/** Paires de points comparées par le descripteur (pseudo-aléatoires mais fixes) */
const PAIRS = (() => {
  let s = 12345;
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const gauss = () => Math.max(-12, Math.min(12, Math.round((rnd() + rnd() + rnd() + rnd() - 2) * 11)));
  return Int8Array.from({ length: 1024 }, gauss);
})();
const ANGLES = 30;
const ROT = Array.from({ length: ANGLES }, (_, a) => {
  const c = Math.cos((a * 2 * Math.PI) / ANGLES);
  const n = Math.sin((a * 2 * Math.PI) / ANGLES);
  const o = new Int8Array(1024);
  for (let i = 0; i < 1024; i += 2) {
    o[i] = Math.round(PAIRS[i] * c - PAIRS[i + 1] * n);
    o[i + 1] = Math.round(PAIRS[i] * n + PAIRS[i + 1] * c);
  }
  return o;
});

/** @typedef {{ g: Uint8Array, w: number, h: number }} Gray */
/** @typedef {{ n: number, xy: Float32Array, d: Int32Array }} Features  xy en fraction de la largeur */

/** @param {Gray} im @param {number} w @returns {Gray} */
export function resizeGray(im, w) {
  const h = Math.max(1, Math.round((im.h * w) / im.w));
  if (w === im.w) return im;
  const g = new Uint8Array(w * h);
  const sx = im.w / w;
  const sy = im.h / h;
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * sy);
    const y1 = Math.max(y0 + 1, Math.min(im.h, Math.floor((y + 1) * sy)));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * sx);
      const x1 = Math.max(x0 + 1, Math.min(im.w, Math.floor((x + 1) * sx)));
      let s = 0;
      for (let v = y0; v < y1; v++) for (let u = x0; u < x1; u++) s += im.g[v * im.w + u];
      g[y * w + x] = s / ((y1 - y0) * (x1 - x0));
    }
  }
  return { g, w, h };
}

/** @param {Gray} im */
function blur(im) {
  const { g, w, h } = im;
  const t = new Uint8Array(w * h);
  const o = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      t[i] = (g[i - 2] + 4 * g[i - 1] + 6 * g[i] + 4 * g[i + 1] + g[i + 2]) >> 4;
    }
  for (let y = 2; y < h - 2; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      o[i] = (t[i - 2 * w] + 4 * t[i - w] + 6 * t[i] + 4 * t[i + w] + t[i + 2 * w]) >> 4;
    }
  return o;
}

/** @param {Gray} im @param {number[]} widths @param {number} max @returns {Features} */
export function extractFeatures(im, widths, max) {
  /** @type {number[]} */ const xy = [];
  /** @type {number[]} */ const desc = [];
  const areas = widths.map((w) => w * w);
  const sum = areas.reduce((a, b) => a + b, 0);
  widths.forEach((lw, li) => {
    const lv = resizeGray(im, lw);
    const { w, h } = lv;
    const b = blur(lv);
    const quota = Math.round((max * areas[li]) / sum);
    // coins : réponse de Harris
    const R = new Float32Array(w * h);
    const xx = new Float32Array(w * h), yy = new Float32Array(w * h), xyv = new Float32Array(w * h);
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const gx = b[i + 1] - b[i - 1], gy = b[i + w] - b[i - w];
        xx[i] = gx * gx;
        yy[i] = gy * gy;
        xyv[i] = gx * gy;
      }
    const box = (/** @type {Float32Array} */ a) => {
      const t = new Float32Array(a.length);
      for (let y = 0; y < h; y++) for (let x = 2; x < w - 2; x++) { const i = y * w + x; t[i] = a[i - 2] + a[i - 1] + a[i] + a[i + 1] + a[i + 2]; }
      for (let y = 2; y < h - 2; y++) for (let x = 0; x < w; x++) { const i = y * w + x; a[i] = t[i - 2 * w] + t[i - w] + t[i] + t[i + w] + t[i + 2 * w]; }
    };
    box(xx); box(yy); box(xyv);
    const M = PATCH + 3;
    for (let i = 0; i < R.length; i++) { const tr = xx[i] + yy[i]; R[i] = xx[i] * yy[i] - xyv[i] * xyv[i] - 0.05 * tr * tr; }
    /** @type {Map<number, Array<{x:number,y:number,r:number}>>} */ const cells = new Map();
    const cs = Math.max(24, Math.round(w / 16));
    for (let y = M; y < h - M; y++)
      for (let x = M; x < w - M; x++) {
        const i = y * w + x;
        const r = R[i];
        if (r < 2e6 || r < R[i - 1] || r <= R[i + 1] || r < R[i - w] || r <= R[i + w] || r < R[i - w - 1] || r < R[i - w + 1] || r <= R[i + w - 1] || r <= R[i + w + 1]) continue;
        const k = Math.floor(y / cs) * 1000 + Math.floor(x / cs);
        const c = cells.get(k);
        if (c) c.push({ x, y, r });
        else cells.set(k, [{ x, y, r }]);
      }
    // répartis sur toute la page, pas seulement là où il y a le plus de détails
    const lists = [...cells.values()].map((c) => c.sort((p, q) => q.r - p.r));
    const pts = [];
    for (let k = 0; pts.length < quota && lists.some((l) => l.length > k); k++)
      for (const l of lists) if (l[k] && pts.length < quota) pts.push(l[k]);
    for (const p of pts) {
      let mx = 0, my = 0;
      for (let v = -PATCH; v <= PATCH; v++) {
        const lim = Math.floor(Math.sqrt(PATCH * PATCH - v * v));
        for (let u = -lim; u <= lim; u++) {
          const g = b[(p.y + v) * w + p.x + u];
          mx += u * g;
          my += v * g;
        }
      }
      const o = ROT[((Math.round((Math.atan2(my, mx) / (2 * Math.PI)) * ANGLES) % ANGLES) + ANGLES) % ANGLES];
      const c = p.y * w + p.x;
      for (let q = 0; q < 8; q++) {
        let bits = 0;
        for (let j = 0; j < 32; j++) {
          const z = (q * 32 + j) * 4;
          if (b[c + o[z + 1] * w + o[z]] < b[c + o[z + 3] * w + o[z + 2]]) bits |= 1 << j;
        }
        desc.push(bits);
      }
      xy.push(p.x / w, p.y / w);
    }
  });
  return { n: xy.length / 2, xy: Float32Array.from(xy), d: Int32Array.from(desc) };
}

export const PAGE_WIDTHS = [640, 440];
export const PAGE_MAX = 420;
const PHOTO_WIDTHS = [1280, 1024, 820, 656, 525, 420];
const PHOTO_MAX = 1500;

/** @param {number} v */
function pop(v) {
  v -= (v >>> 1) & 0x55555555;
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

/** Meilleure correspondance de chaque point de la photo dans une page @param {Features} q @param {Features} p */
function matches(q, p) {
  const out = [];
  const a = q.d, b = p.d;
  for (let i = 0; i < q.n; i++) {
    let best = 58, second = 99, bj = -1;
    const o = i * 8;
    const a0 = a[o], a1 = a[o + 1], a2 = a[o + 2], a3 = a[o + 3], a4 = a[o + 4], a5 = a[o + 5], a6 = a[o + 6], a7 = a[o + 7];
    for (let j = 0, r = 0; j < p.n; j++, r += 8) {
      let d = pop(a0 ^ b[r]) + pop(a1 ^ b[r + 1]);
      if (d > 30) continue; // rejet rapide
      d += pop(a2 ^ b[r + 2]) + pop(a3 ^ b[r + 3]) + pop(a4 ^ b[r + 4]) + pop(a5 ^ b[r + 5]) + pop(a6 ^ b[r + 6]) + pop(a7 ^ b[r + 7]);
      if (d < best) { second = best; best = d; bj = j; } else if (d < second) second = d;
    }
    if (bj >= 0) out.push({ i, j: bj, d: best, u: second - best });
  }
  return out;
}

/** Homographie page → photo par moindres carrés @param {number[][]} m [px,py,qx,qy] */
function homography(m) {
  const N = Array.from({ length: 8 }, () => new Float64Array(9));
  for (const [x, y, X, Y] of m) {
    const r1 = [x, y, 1, 0, 0, 0, -X * x, -X * y, X];
    const r2 = [0, 0, 0, x, y, 1, -Y * x, -Y * y, Y];
    for (const r of [r1, r2]) for (let i = 0; i < 8; i++) for (let j = 0; j < 9; j++) N[i][j] += r[i] * r[j];
  }
  for (let i = 0; i < 8; i++) {
    let p = i;
    for (let r = i + 1; r < 8; r++) if (Math.abs(N[r][i]) > Math.abs(N[p][i])) p = r;
    if (Math.abs(N[p][i]) < 1e-12) return null;
    [N[i], N[p]] = [N[p], N[i]];
    for (let r = 0; r < 8; r++) {
      if (r === i) continue;
      const f = N[r][i] / N[i][i];
      for (let c = i; c < 9; c++) N[r][c] -= f * N[i][c];
    }
  }
  return N.map((r, i) => r[8] / r[i]);
}
/** @param {number[]} H @param {number} x @param {number} y */
function apply(H, x, y) {
  const z = H[6] * x + H[7] * y + 1;
  return [(H[0] * x + H[1] * y + H[2]) / z, (H[3] * x + H[4] * y + H[5]) / z];
}

/** @param {Features} q @param {Features} p @param {ReturnType<typeof matches>} ms */
function align(q, p, ms) {
  const good = ms.sort((a, b) => a.d - a.u - (b.d - b.u)).slice(0, 260);
  const P = good.map((m) => [p.xy[m.j * 2], p.xy[m.j * 2 + 1], q.xy[m.i * 2], q.xy[m.i * 2 + 1]]);
  if (P.length < 8) return null;
  let s = 99;
  const rnd = (/** @type {number} */ n) => ((s = (s * 1103515245 + 12345) & 0x7fffffff) >> 8) % n;
  /** @type {number[]} */ let best = [];
  // 2 correspondances → position, échelle, rotation ; puis perspective affinée sur ce qui concorde
  for (let t = 0; t < 1500; t++) {
    const a = P[rnd(P.length)];
    const b = P[rnd(t < 700 ? Math.min(60, P.length) : P.length)];
    const dx = b[0] - a[0], dy = b[1] - a[1];
    const L = dx * dx + dy * dy;
    if (L < 0.01) continue;
    const ex = b[2] - a[2], ey = b[3] - a[3];
    const c = (ex * dx + ey * dy) / L, n = (ey * dx - ex * dy) / L;
    const k = Math.hypot(c, n);
    if (k < 0.22 || k > 1.6) continue;
    const tol = (0.035 * k) ** 2;
    const inl = [];
    for (let i = 0; i < P.length; i++) {
      const X = a[2] + c * (P[i][0] - a[0]) - n * (P[i][1] - a[1]) - P[i][2];
      const Y = a[3] + n * (P[i][0] - a[0]) + c * (P[i][1] - a[1]) - P[i][3];
      if (X * X + Y * Y < tol) inl.push(i);
    }
    if (inl.length > best.length) best = inl;
  }
  if (best.length < 8) return null;
  let H = null;
  for (const tol of [0.02, 0.01, 0.006, 0.006]) {
    H = homography(best.map((i) => P[i]));
    if (!H) return null;
    const h = H;
    const nxt = P.map((_, i) => i).filter((i) => {
      const [x, y] = apply(h, P[i][0], P[i][1]);
      return Math.hypot(x - P[i][2], y - P[i][3]) < tol;
    });
    if (nxt.length < 8) return null;
    best = nxt;
  }
  return H ? { H, inliers: best.length } : null;
}

/**
 * Superpose la photo redressée à la page et mesure la ressemblance, bloc par bloc.
 * Un bloc compte s'il y a quelque chose sur la page OU sur la photo.
 * @param {Gray} photo @param {Gray} page @param {number[]} H
 */
function overlay(photo, page, H) {
  const { w, h } = page;
  const W = new Float32Array(w * h);
  const ok = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [X, Y] = apply(H, (x + 0.5) / w, (y + 0.5) / w);
      const u = X * photo.w - 0.5, v = Y * photo.w - 0.5;
      const x0 = Math.floor(u), y0 = Math.floor(v);
      if (x0 < 0 || y0 < 0 || x0 >= photo.w - 1 || y0 >= photo.h - 1) continue;
      const fx = u - x0, fy = v - y0, i = y0 * photo.w + x0;
      W[y * w + x] = (photo.g[i] * (1 - fx) + photo.g[i + 1] * fx) * (1 - fy) + (photo.g[i + photo.w] * (1 - fx) + photo.g[i + photo.w + 1] * fx) * fy;
      ok[y * w + x] = 1;
    }
  const B = 14;
  let sum = 0, tot = 0, cov = 0, all = 0;
  for (let by = 0; by + B <= h; by += B)
    for (let bx = 0; bx + B <= w; bx += B) {
      all++;
      let n = 0;
      for (let y = by; y < by + B; y++) for (let x = bx; x < bx + B; x++) n += ok[y * w + x];
      if (n < B * B) continue;
      cov++;
      let top = -1, sa = 0, sb = 0;
      // petite tolérance de ±2 px : la page papier n'est jamais parfaitement plate
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) {
          let ma = 0, mb = 0, aa = 0, bb = 0, ab = 0, c = 0;
          for (let y = by; y < by + B; y++)
            for (let x = bx; x < bx + B; x++) {
              const yy = y + dy, xx = x + dx;
              if (yy < 0 || xx < 0 || yy >= h || xx >= w) continue;
              const a = page.g[y * w + x], b = W[yy * w + xx];
              ma += a; mb += b; aa += a * a; bb += b * b; ab += a * b; c++;
            }
          const va = aa / c - (ma / c) ** 2, vb = bb / c - (mb / c) ** 2;
          const r = (ab / c - (ma / c) * (mb / c)) / Math.sqrt((va + 12) * (vb + 12));
          if (r > top) { top = r; sa = va; sb = vb; }
        }
      const weight = Math.min(1, Math.max(sa, sb * 1.5) / 250);
      if (weight < 0.25) continue;
      sum += weight * top;
      tot += weight;
    }
  return { sim: tot > 1 ? sum / tot : 0, cover: cov / all };
}

const VERIFY_W = 420;
/** Laisse le serveur répondre aux autres téléphones pendant le calcul */
const breathe = () => new Promise((r) => setTimeout(r, 0));

/**
 * @param {Gray} photo
 * @param {Features[]} pages
 * @param {(i: number) => Promise<Gray>} loadPage
 */
export async function findPage(photo, pages, loadPage) {
  const q = extractFeatures(photo, PHOTO_WIDTHS.filter((w) => w <= photo.w * 1.05), PHOTO_MAX);
  // Entonnoir : peu de points sur toutes les pages, plus de points sur les meilleures, puis tous.
  let rough = pages.map((_, i) => ({ i, s: 0 }));
  for (const [points, keep] of [[130, 110], [420, 24]]) {
    if (points < 200 && rough.length <= keep) continue;
    const few = Math.min(q.n, points);
    const sample = { n: few, xy: new Float32Array(0), d: new Int32Array(few * 8) };
    for (let i = 0; i < few; i++) {
      const k = Math.floor((i * q.n) / few);
      sample.d.set(q.d.subarray(k * 8, k * 8 + 8), i * 8);
    }
    for (let i = 0; i < rough.length; i++) {
      const p = pages[rough[i].i];
      rough[i].s = matches(sample, p).reduce((a, m) => a + (58 - m.d) / 58, 0) / Math.sqrt(40 + p.n);
      if (i % 25 === 24) await breathe();
    }
    rough = rough.sort((a, b) => b.s - a.s).slice(0, keep);
  }
  const hits = [];
  for (const r of rough) {
    const al = align(q, pages[r.i], matches(q, pages[r.i]));
    if (al) hits.push({ i: r.i, ...al });
    await breathe();
  }
  hits.sort((a, b) => b.inliers - a.inliers);
  const small = resizeGray(photo, Math.min(photo.w, 1280));
  const out = [];
  for (const h of hits.slice(0, 12)) {
    const v = overlay(small, resizeGray(await loadPage(h.i), VERIFY_W), h.H);
    out.push({ i: h.i, inliers: h.inliers, ...v });
  }
  return out.sort((a, b) => b.sim - a.sim);
}
