/* sculpt.js: a small mathematical head. Used to draw the thread portrait
   and to make the example portraits. Every face here is computed, so no
   real person is shown anywhere on the site. */
const Sculpt = (() => {
  const g = (x, y, cx, cy, sx, sy, a) => {
    const u = (x - cx) / sx, v = (y - cy) / sy, q = u * u + v * v;
    return q > 12 ? 0 : a * Math.exp(-q);
  };
  const ss = (a, b, t) => { t = Math.min(1, Math.max(0, (t - a) / (b - a))); return t * t * (3 - 2 * t); };
  const BASE = { w: .72, jaw: .3, eye: .285, eyeY: -.1, eyeS: 1, noseL: .24, noseW: .1, noseH: .3, lipW: .2, lipF: 1, mouthY: .46, chin: .1, cheek: .06, brow: .06, browT: 1, smile: 0,
    skin: [214, 160, 126], hair: [52, 34, 26], iris: [70, 52, 40], lip: [176, 92, 84], hairline: -.62, hairLen: 0, shirt: [60, 90, 110], beard: 0 };

  // height of the surface at x, y (y grows downward, face spans about -1 to 1)
  function height(p, x, y) {
    const w = p.w * (1 - p.jaw * ss(.05, 1, y)) , q = (x / w) ** 2 + (y / .98) ** 2;
    let z = q < 1 ? Math.sqrt(1 - q) * .74 : 0;
    // neck and shoulders sit behind the jaw
    if (y > .55) {
      const nw = .4 + 1.5 * ss(.98, 1.5, y), n = 1 - (x / nw) ** 2;
      if (n > 0) z = Math.max(z, Math.sqrt(n) * .34 * ss(.5, .72, y));
    }
    if (q >= 1.02) return z;
    const e = p.eye, ey = p.eyeY, ax = Math.abs(x), nt = ey + .1 + p.noseL;
    z += g(ax, y, e, ey - .13, .19, .06, p.brow) + g(ax, y, e, ey, .15, .075, -.1);
    z += g(ax, y, e, ey + .01, .085, .045, .06 * p.eyeS) + g(ax, y, e, ey - .048, .1, .014, .018);
    const t = (y - (ey - .1)) / (nt - ey + .1);
    if (t > -.4 && t < 1.35) {
      const amp = t < 1 ? .05 + (p.noseH - .05) * ss(-.1, 1.05, t) : p.noseH * (1 - ss(1, 1.28, t));
      const sx = .05 + p.noseW * .42 * ss(.2, 1, t);
      z += amp * ss(-.4, .1, t) * Math.exp(-((x / sx) ** 2));
    }
    z += g(ax, y, p.noseW, nt - .01, .05, .045, .085) + g(ax, y, p.noseW * .52, nt + .055, .026, .016, -.06);
    const my = p.mouthY - p.smile * .5 * ax * ax * 4 * .3;
    z += g(x, y, 0, my - .11, .03, .05, -.02) + g(x, y, 0, my - .042, p.lipW, .03, .055 * p.lipF);
    z += g(x, y, 0, my, p.lipW * 1.05, .012, -.05) + g(x, y, 0, my + .048, p.lipW * .8, .034, .07 * p.lipF);
    z += g(x, y, 0, my + .12, .12, .03, -.035) + g(x, y, 0, .76, .15, .09, p.chin);
    z += g(ax, y, .43, .1, .17, .12, p.cheek) + g(ax, y, .43, .42, .13, .16, -.045);
    z += g(ax, y, .2 + p.noseW * .5, .32, .025, .1, -.014 - p.smile * .03);
    return z;
  }
  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

  // surface colour at x, y
  function albedo(p, x, y) {
    const w = p.w * (1 - p.jaw * ss(.05, 1, y)), q = (x / w) ** 2 + (y / .98) ** 2, ax = Math.abs(x);
    if (q >= 1) {
      const n = Math.abs(x) < .4 + 1.5 * ss(.98, 1.5, y);
      if (y > .5 && n) return y > 1.12 + .18 * Math.exp(-((x / .3) ** 2)) ? p.shirt : mix(p.skin, [90, 50, 40], .18);
      return null;
    }
    let c = p.skin;
    c = mix(c, [205, 90, 80], g(ax, y, .42, .16, .16, .12, .2) + g(x, y, 0, p.eyeY + .32, .1, .08, .16));
    const e = p.eye, ey = p.eyeY, d = ax - e, bend = ey - .165 - .03 * Math.cos(d * 9) + (d > 0 ? d * .12 : 0);
    if (Math.abs(d) < .16) c = mix(c, p.hair, Math.min(.92, 1.2 * p.browT * Math.exp(-(((y - bend) / (.02 * p.browT + .006)) ** 2)) * (1 - ss(.1, .16, Math.abs(d)))));
    // eye: almond of white, iris, pupil, lash line
    const ow = .098, oh = .04 * p.eyeS, k = (d / ow) ** 2, top = ey - oh * (1 - k), bot = ey + oh * .85 * (1 - k);
    if (k < 1) {
      if (y > top && y < bot) {
        const r = Math.hypot(d, y - ey + .004);
        c = r < .017 ? [16, 12, 12] : r < .038 ? p.iris : [232, 224, 218];
        if (Math.hypot(x - Math.sign(x) * e + .012, y - ey + .016) < .008) c = [255, 255, 255];
      }
      c = mix(c, [28, 18, 16], .9 * Math.exp(-(((y - top) / .009) ** 2)) + .3 * Math.exp(-(((y - bot) / .006) ** 2)));
    }
    c = mix(c, [40, 20, 18], Math.min(.8, g(ax, y, p.noseW * .52, ey + .165 + p.noseL, .026, .012, .9)));
    const my = p.mouthY - p.smile * .6 * ax * ax, lk = 1 - (x / (p.lipW * 1.12)) ** 2;
    if (lk > 0 && y > my - .055 * p.lipF * lk && y < my + .078 * p.lipF * lk) c = mix(c, p.lip, .8);
    if (lk > 0) c = mix(c, [60, 22, 22], .85 * Math.exp(-(((y - my) / .008) ** 2)));
    if (p.beard) c = mix(c, p.hair, p.beard * ss(.24, .42, y + ax * .18) * (1 - g(x, y, 0, my, p.lipW, .06, .9)));
    return c;
  }
  const inHair = (p, x, y) => {
    const o = (x / (p.w * 1.13)) ** 2 + ((y + .06) / 1.06) ** 2;
    if (o >= 1) return p.hairLen && Math.abs(x) < p.w * 1.2 && Math.abs(x) > p.w * .8 && y > -.1 && y < p.hairLen;
    const line = p.hairline + .55 * (Math.abs(x) / p.w) ** 4 + (x < 0 ? .1 * x : 0);
    return y < line || (Math.abs(x) > p.w * .93 && y < Math.max(.02, p.hairLen));
  };

  // paint a lit portrait on a canvas
  function portrait(params, view = {}) {
    const p = { ...BASE, ...params }, v = { w: 300, h: 360, yaw: 0, roll: 0, light: -.5, amb: .42, bg: [120, 140, 150], zoom: 1, ...view };
    const c = document.createElement('canvas'); c.width = v.w; c.height = v.h;
    const cx = c.getContext('2d'), im = cx.createImageData(v.w, v.h), S = v.w * .4 * v.zoom, H = .012;
    let L = [v.light, -.55, .85]; const ll = Math.hypot(...L); L = L.map(n => n / ll);
    const cr = Math.cos(v.roll), sr = Math.sin(v.roll);
    for (let j = 0; j < v.h; j++) for (let i = 0; i < v.w; i++) {
      const a = (i - v.w / 2) / S, b = (j - v.h * .47) / S, X = a * cr + b * sr, y = b * cr - a * sr;
      let x = X; for (let n = 0; n < 4; n++) x = X - v.yaw * (height(p, x, y) - .3);
      let col = null, sh = 1;
      const hair = inHair(p, x, y);
      if (hair) { const s = .75 + .35 * Math.sin(x * 46 + y * 9 + Math.sin(y * 13)) * .5 + .35 * Math.max(0, 1 - Math.hypot(x + .25, y + .75)); col = p.hair.map(n => n * s + 6); }
      else {
        col = albedo(p, x, y);
        if (col) {
          const zx = (height(p, x + H, y) - height(p, x - H, y)) / (2 * H), zy = (height(p, x, y + H) - height(p, x, y - H)) / (2 * H), n = Math.hypot(zx, zy, 1);
          const d = Math.max(0, (-zx * L[0] - zy * L[1] + L[2]) / n);
          sh = v.amb + (1.28 - v.amb) * d;
        }
      }
      if (!col) { const f = 1.08 - .28 * (j / v.h) + .1 * a; col = v.bg.map(n => n * f); }
      const k = (j * v.w + i) * 4; im.data[k] = col[0] * sh; im.data[k + 1] = col[1] * sh; im.data[k + 2] = col[2] * sh; im.data[k + 3] = 255;
    }
    cx.putImageData(im, 0, 0);
    // one soft pass so edges look photographed, not drawn
    const o = document.createElement('canvas'); o.width = v.w; o.height = v.h; const ox = o.getContext('2d');
    ox.filter = 'blur(.8px)'; ox.drawImage(c, 0, 0); return o;
  }

  // the thread portrait: vertical warp threads pushed sideways by the face, lit from one side
  function threads(canvas, o = {}) {
    const t = { yaw: .34, light: -.8, n: 96, grow: 1, tones: ['#0f4a4d', '#7a3a22', '#a8603c', '#cf8a5f', '#f0b78f', '#ffdcc0', '#fff4e8'], ...o };
    const dpr = Math.min(2, devicePixelRatio || 1), W = canvas.clientWidth, Ht = canvas.clientHeight; if (!W || !Ht) return;
    if (canvas.width !== Math.round(W * dpr)) canvas.width = Math.round(W * dpr);
    if (canvas.height !== Math.round(Ht * dpr)) canvas.height = Math.round(Ht * dpr);
    const cx = canvas.getContext('2d'); cx.setTransform(dpr, 0, 0, dpr, 0, 0); cx.clearRect(0, 0, W, Ht);
    const S = Math.min(Ht / 2.35, W / 1.75), ox = W / 2 - S * .06, oy = Ht * .49, H = .014, p = { ...BASE, ...t.face };
    const paths = t.tones.map(() => [new Path2D(), new Path2D()]), rows = Math.round(Ht / 3);
    let L = [t.light, -.5, .7]; const ll = Math.hypot(...L); L = L.map(n => n / ll);
    for (let i = 0; i <= t.n; i++) {
      const X = (i / t.n - .5) * W, end = rows * Math.min(1, Math.max(0, t.grow * 1.6 - .6 * Math.abs(i / t.n - .5) * 2));
      let px, py;
      for (let j = 0; j <= end; j++) {
        const sy = j / rows * Ht, y = (sy - oy) / S, x = X / S, z = height(p, x, y), nx = ox + X + t.yaw * z * S * .62;
        if (j) {
          let k = 0;
          if (z > .015) {
            const zx = (height(p, x + H, y) - height(p, x - H, y)) / (2 * H), zy = (height(p, x, y + H) - height(p, x, y - H)) / (2 * H), n = Math.hypot(zx, zy, 1);
            let d = Math.max(0, (-zx * L[0] - zy * L[1] + L[2]) / n);
            const a = albedo(p, x, y); if (a) d *= Math.min(1.08, (a[0] + a[1] + a[2]) / 500);
            k = 1 + Math.min(5, Math.floor(d * 6.1));
          }
          const q = paths[k][k > 3 ? 1 : 0]; q.moveTo(px, py); q.lineTo(nx, sy + .4);
        }
        px = nx; py = sy;
      }
    }
    cx.lineCap = 'butt'; const u = W / t.n;
    paths.forEach((two, k) => two.forEach((q, b) => { cx.strokeStyle = t.tones[k]; cx.lineWidth = u * (k ? .26 + k * .095 : .2); cx.stroke(q); }));
  }
  return { portrait, threads, BASE };
})();
