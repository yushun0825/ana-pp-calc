// 空の色。その時刻・その場所の太陽の高さから計算する(飾りの色は使わない)。
// 見出しの空は、左の端が出発地・右の端が到着地のいまの空で、夜のところには星が出る。
const Sky = (() => {
  const T = typeof SKY_TABLE !== "undefined" ? SKY_TABLE : require("./sky-data.js");
  const SUNS = T.sunAltitudes, OFFSETS = T.sunOffsets, VIEWS = T.viewAngles;
  const table = Uint8Array.from(atob(T.encoded), (c) => c.charCodeAt(0));

  const rad = Math.PI / 180;
  const sind = (d) => Math.sin(d * rad), cosd = (d) => Math.cos(d * rad);
  const asind = (v) => Math.asin(Math.max(-1, Math.min(1, v))) / rad;
  const normalized = (d) => { const r = d % 360; return r < 0 ? r + 360 : r; };

  /** 0...1 のなめらかな段 */
  function smooth(from, to, x) {
    const t = Math.max(0, Math.min(1, (x - from) / (to - from)));
    return t * t * (3 - 2 * t);
  }

  // ---- 太陽の高さ(Meeus『Astronomical Algorithms』の低精度の式。誤差およそ 0.01 度)

  /** 太陽の高さ(度。大気の屈折を含まない) */
  function sunAltitude(date, latitude, longitude) {
    const julian = date.getTime() / 86400000 + 2440587.5;
    const d = julian - 2451545, t = d / 36525;
    const l0 = 280.46646 + t * (36000.76983 + 0.0003032 * t);
    const m = 357.52911 + t * (35999.05029 - 0.0001537 * t);
    const c = (1.914602 - t * (0.004817 + 0.000014 * t)) * sind(m) + (0.019993 - 0.000101 * t) * sind(2 * m) + 0.000289 * sind(3 * m);
    const lambda = normalized(l0 + c - 0.00569 - 0.00478 * sind(125.04 - 1934.136 * t));
    const seconds = 21.448 - t * (46.815 + t * (0.00059 - t * 0.001813));
    const epsilon = 23 + (26 + seconds / 60) / 60 + 0.00256 * cosd(125.04 - 1934.136 * t);
    const ascension = normalized(Math.atan2(sind(lambda) * cosd(epsilon), cosd(lambda)) / rad);
    const declination = asind(sind(epsilon) * sind(lambda));
    const hour = normalized(280.46061837 + 360.98564736629 * d) + longitude - ascension;
    return asind(sind(latitude) * sind(declination) + cosd(latitude) * cosd(declination) * cosd(hour));
  }

  /** 大圏の上の点([緯度, 経度]) */
  function interpolate(a, b, fraction) {
    const p1 = a[0] * rad, l1 = a[1] * rad, p2 = b[0] * rad, l2 = b[1] * rad;
    const h = Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin((l2 - l1) / 2) ** 2;
    const d = 2 * Math.asin(Math.min(1, Math.sqrt(h)));
    if (d < 1e-9) return a;
    const A = Math.sin((1 - fraction) * d) / Math.sin(d), B = Math.sin(fraction * d) / Math.sin(d);
    const x = A * Math.cos(p1) * Math.cos(l1) + B * Math.cos(p2) * Math.cos(l2);
    const y = A * Math.cos(p1) * Math.sin(l1) + B * Math.cos(p2) * Math.sin(l2);
    const z = A * Math.sin(p1) + B * Math.sin(p2);
    return [Math.atan2(z, Math.hypot(x, y)) / rad, Math.atan2(y, x) / rad];
  }

  // ---- 色の表を引く

  function locate(list, v) {
    if (v <= list[0]) return [0, 0];
    for (let i = 1; i < list.length; i += 1) if (v <= list[i]) return [i - 1, (v - list[i - 1]) / (list[i] - list[i - 1])];
    return [list.length - 2, 1];
  }

  const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

  function at(i, j, k) {
    const n = ((i * OFFSETS.length + j) * VIEWS.length + k) * 3;
    if (n + 2 >= table.length) return [0, 0, 0];
    return [table[n] / 255, table[n + 1] / 255, table[n + 2] / 255];
  }

  /** 高度 10 km から見た空の色(sRGB・0...1)。sun: 太陽の高さ、offset: 見ている方位と太陽の方位の差、view: 地平線から見上げる角度(度) */
  function color(sun, offset, view) {
    const [i, a] = locate(SUNS, sun);
    let signed = offset % 360;
    if (signed > 180) signed -= 360;
    if (signed < -180) signed += 360;
    const [j, b] = locate(OFFSETS, Math.min(Math.abs(signed), 180));
    const [k, c] = locate(VIEWS, view);
    const column = (ii, jj) => mix(at(ii, jj, k), at(ii, jj, k + 1), c);
    return mix(mix(column(i, j), column(i, j + 1), b), mix(column(i + 1, j), column(i + 1, j + 1), b), a);
  }

  /** 明るすぎる色を、白い文字が読める濃さまで沈める。灰色に濁らないよう、沈めた分だけ鮮やかさを足す */
  function readable(c, limit) {
    const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const encoded = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
    const luminance = (l) => 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
    let l = c.map((v) => linear(Math.max(0, v)));
    const y = luminance(l);
    if (y <= limit) return c;
    const boost = 1 + 0.55 * smooth(limit, 0.75, y);
    l = l.map((v) => Math.max(0, y + (v - y) * boost));
    const scale = limit / Math.max(luminance(l), 0.0001);
    return l.map((v) => encoded(Math.min(1, v * scale)));
  }

  /** 太陽の高さ 1 つ分の、縦の移り変わり。y は 0 が上の端、1 が下の端。白い文字が 4.5:1 で読める濃さまで沈める */
  function tone(sun, y) {
    const low = 1.4 + 11 * smooth(4, 16, sun);
    const view = 44 - (44 - 12.5) * smooth(0, 0.74, y) - (12.5 - low) * smooth(0.58, 1, y);
    return readable(color(sun, 38, view), 0.145 + 0.1 * smooth(0.9, 1, y));
  }

  // ---- 空の帯(横に等間隔の太陽の高さ)

  /** 左右の色をならす幅(幅に対する割合) */
  const REACH = [-0.2, -0.13, -0.065, 0, 0.065, 0.13, 0.2];
  const COLUMNS = 17;

  function sunAt(suns, x) {
    if (suns.length < 2) return suns[0] || 0;
    const p = Math.max(0, Math.min(1, x)) * (suns.length - 1);
    const i = Math.min(Math.floor(p), suns.length - 2);
    return suns[i] + (suns[i + 1] - suns[i]) * (p - i);
  }

  function colorAt(suns, x, y) {
    if (suns.length < 2) return tone(sunAt(suns, x), y);
    const sum = [0, 0, 0];
    for (const r of REACH) {
      const c = tone(sunAt(suns, x + r), y);
      sum[0] += c[0]; sum[1] += c[1]; sum[2] += c[2];
    }
    return sum.map((v) => v / REACH.length);
  }

  /** 星が見える度合い(0...1) */
  function nightAt(suns, x) {
    const pick = (r) => 1 - smooth(-14, -6, sunAt(suns, x + r));
    if (suns.length < 2) return pick(0);
    return REACH.reduce((sum, r) => sum + pick(r), 0) / REACH.length;
  }

  /** 2 つの場所のあいだの、いまの空。到着地が無ければ出発地の空だけ */
  function between(origin, destination, date) {
    if (!origin) return [sunAltitude(date, 35.55, 139.79)];
    if (!destination) return [sunAltitude(date, origin[0], origin[1])];
    const suns = [];
    for (let i = 0; i < COLUMNS; i += 1) {
      const p = interpolate(origin, destination, i / (COLUMNS - 1));
      suns.push(sunAltitude(date, p[0], p[1]));
    }
    return suns;
  }

  // ---- 描く

  /** 決まった種から決まった並びを作る乱数(SplitMix64) */
  function seeded(seed) {
    let state = BigInt.asUintN(64, BigInt(seed));
    const mask = (v) => BigInt.asUintN(64, v);
    return () => {
      state = mask(state + 0x9e3779b97f4a7c15n);
      let z = state;
      z = mask((z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n);
      z = mask((z ^ (z >> 27n)) * 0x94d049bb133111ebn);
      z ^= z >> 31n;
      return Number(z >> 11n) / 2 ** 53;
    };
  }

  /** 色の面(幅 w × 高さ h の RGB。0...255)。動かすときは、この面をずらして読む */
  function field(suns, w, h) {
    const out = new Float32Array(w * h * 3);
    for (let j = 0; j < h; j += 1) {
      const y = j / (h - 1);
      for (let i = 0; i < w; i += 1) {
        const c = colorAt(suns, i / (w - 1), y);
        const n = (j * w + i) * 3;
        out[n] = c[0] * 255; out[n + 1] = c[1] * 255; out[n + 2] = c[2] * 255;
      }
    }
    return { data: out, w, h };
  }

  /** すべての動きがちょうど元に戻る長さ(秒) */
  const LOOP = 120;

  /** 色の面をキャンバスに描く。time(秒)があれば、色の境目を左から右へゆっくり波のように揺らす(色は変えない) */
  function paint(canvas, f, time) {
    const w = canvas.width, h = canvas.height;
    const context = canvas.getContext("2d");
    const image = context.createImageData(w, h);
    const px = image.data, src = f.data, fw = f.w, fh = f.h;
    const moving = time !== null && time !== undefined;
    const tau = 2 * Math.PI;
    for (let j = 0; j < h; j += 1) {
      const y = h > 1 ? j / (h - 1) : 0;
      // 端は動かさない(動かすと端に色の無いところができる)
      const edgeY = Math.min(1, y * 6, (1 - y) * 6);
      for (let i = 0; i < w; i += 1) {
        const x = w > 1 ? i / (w - 1) : 0;
        let sx = x, sy = y;
        if (moving) {
          const edgeX = Math.min(1, x * 6, (1 - x) * 6);
          // 横は 12 秒、縦は 15 秒で 1 往復
          sx -= 0.03 * edgeX * Math.sin(tau * (time / 12 - x * 1.3) + y * 4.2);
          sy -= 0.04 * edgeY * Math.sin(tau * (time / 15 - x * 0.9) + y * 6.6 + 1.3);
        }
        const fx = Math.max(0, Math.min(1, sx)) * (fw - 1), fy = Math.max(0, Math.min(1, sy)) * (fh - 1);
        const x0 = Math.min(Math.floor(fx), fw - 2 < 0 ? 0 : fw - 2), y0 = Math.min(Math.floor(fy), fh - 2 < 0 ? 0 : fh - 2);
        const tx = fx - x0, ty = fy - y0;
        const a = (y0 * fw + x0) * 3, b = a + (fw > 1 ? 3 : 0), c = a + (fh > 1 ? fw * 3 : 0), d = c + (fw > 1 ? 3 : 0);
        const n = (j * w + i) * 4;
        for (let k = 0; k < 3; k += 1) {
          const top = src[a + k] + (src[b + k] - src[a + k]) * tx;
          const bottom = src[c + k] + (src[d + k] - src[c + k]) * tx;
          px[n + k] = top + (bottom - top) * ty;
        }
        px[n + 3] = 255;
      }
    }
    context.putImageData(image, 0, 0);
  }

  /** 夜のところの星(種で決まった並び)。x・y は 0...1 */
  function stars(suns, seed, width, height) {
    const random = seeded(seed * 7919 + 17), flicker = seeded(seed * 104729 + 71);
    const count = Math.floor((width * height) / 900);
    const out = [];
    for (let n = 0; n < count; n += 1) {
      const x = random(), y = random(), bright = random() ** 3;
      const cycles = 20 + Math.round(flicker() * 30), shift = flicker(), depth = flicker();
      const strength = nightAt(suns, x) * smooth(0, 0.35, 1 - y);
      if (strength <= 0.05) continue;
      out.push({ x, y, r: 0.45 + 0.75 * bright, alpha: (0.2 + 0.55 * bright) * strength, cycles, shift, depth });
    }
    return out;
  }

  /** 星を描く。time(秒)があれば、星ごとに違う速さ(2.4〜6 秒で 1 回)でまたたく。fade は全体の濃さ(0...1) */
  function paintStars(canvas, list, scale, time, fade = 1) {
    const context = canvas.getContext("2d");
    context.clearRect(0, 0, canvas.width, canvas.height);
    const w = canvas.width / scale, h = canvas.height / scale;
    context.fillStyle = "#fff";
    for (const s of list) {
      let glow = 1;
      if (time !== null && time !== undefined) {
        const wave = 0.5 + 0.5 * Math.sin(2 * Math.PI * ((time * s.cycles) / LOOP + s.shift));
        glow = 1 - (0.25 + 0.5 * s.depth) * wave;
      }
      context.globalAlpha = s.alpha * glow * fade;
      context.beginPath();
      context.arc(s.x * w * scale, s.y * h * scale, s.r * scale, 0, 2 * Math.PI);
      context.fill();
    }
    context.globalAlpha = 1;
  }

  const css = (c) => `rgb(${c.map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255)).join(" ")})`;

  return { LOOP, sunAltitude, interpolate, between, colorAt, nightAt, field, paint, stars, paintStars, css, smooth };
})();
if (typeof module !== "undefined") module.exports = Sky;
