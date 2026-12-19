// 画面の動き。計算は calc.js、空の色は sky.js。
// 形は ANA の「フライトマイル・プレミアムポイントシミュレーション」と同じ:
// 国内線・国際線、搭乗日、区間、利用カード種別、ANAプレミアムメンバーステイタス、利用運賃(国際線は予約クラス)から、
// マイル(フライトマイル+ボーナスマイル)とプレミアムポイントを出す。入れた値は次に開いたときも残す。
(() => {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const number = (v) => v.toLocaleString("ja-JP", { maximumFractionDigits: 2 });
  const smooth = (t) => t * t * (3 - 2 * t);

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  /** 長い名前を、まとまりの切れ目(空白・かっこの前)でだけ折り返せるように入れる */
  function phrases(node, text) {
    const chunks = Array.isArray(text) ? text : text.replace(/\(/g, "\u0000(").split("\u0000");
    node.replaceChildren();
    for (const chunk of chunks) {
      chunk.split(" ").forEach((word, i) => {
        if (i) node.append(" ");
        if (word) node.append(el("span", "phrase", word));
      });
    }
  }

  function icon(id, className) {
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg"), use = document.createElementNS(NS, "use");
    svg.setAttribute("class", className);
    svg.setAttribute("aria-hidden", "true");
    use.setAttribute("href", `#${id}`);
    svg.append(use);
    return svg;
  }

  // ---- 入れた値(国内線と国際線で、区間と運賃を別々に覚える)

  const KEY = "ana-pp-calc";
  const groupsOf = (kind) => (kind === "domestic" ? PPCalc.domesticGroups : PPCalc.internationalGroups);

  function load() {
    const state = {
      kind: "domestic",
      domestic: { from: "HND", to: "OKA" },
      international: { from: "NRT", to: "SIN" },
      fares: Object.fromEntries(Object.entries(PPCalc.TABLES).map(([table, t]) => [table, t.fallback])),
      card: "",
      status: "",
    };
    let saved = null;
    try {
      saved = JSON.parse(localStorage.getItem(KEY) || "null");
    } catch {
      saved = null;
    }
    if (!saved || typeof saved !== "object") return state;
    if (saved.kind === "international") state.kind = "international";
    for (const kind of ["domestic", "international"]) {
      const codes = new Set(groupsOf(kind).flatMap((g) => g.airports.map((a) => a.code)));
      for (const end of ["from", "to"]) {
        const code = saved[kind] && saved[kind][end];
        if (codes.has(code)) state[kind][end] = code;
      }
    }
    for (const table of Object.keys(state.fares)) {
      const fare = PPCalc.fare(saved.fares && saved.fares[table]);
      if (fare && fare.table === table) state.fares[table] = fare.id;
    }
    if (PPCalc.CARDS.some((c) => c.id === saved.card)) state.card = saved.card;
    if (PPCalc.STATUSES.some((s) => s.id === saved.status)) state.status = saved.status;
    return state;
  }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      // 保存できない設定(プライベートブラウズなど)でも計算は続ける
    }
  }

  const state = load();

  function today() {
    const d = new Date(), two = (v) => String(v).padStart(2, "0");
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  }

  /** いま入っている値と、その計算の結果 */
  function current() {
    const isDomestic = state.kind === "domestic";
    const legs = state[state.kind];
    const table = PPCalc.table(isDomestic, $("date").value || today());
    const fare = PPCalc.fare(state.fares[table]);
    const found = PPCalc.route(legs.from, legs.to);
    const route = found && found.isDomestic === isDomestic ? found : null;
    const result = route ? PPCalc.calculate(route, fare, PPCalc.card(state.card), PPCalc.status(state.status)) : null;
    return { isDomestic, legs, table, fare, route, result };
  }

  // ---- 見出しの空(左の端が出発地、右の端が到着地の、いまの空)

  const sky = (() => {
    const header = $("sky"), colorCanvas = $("skyColor"), starCanvas = $("skyStars");
    const meta = document.querySelector('meta[name="theme-color"]');
    const W = 48, H = 18, BLEND = 600;
    const started = performance.now();
    const shown = new Float32Array(W * H * 3);
    let ends = [null, null], seed = 1, suns = [];
    let target = null, from = null, blendStart = -Infinity, fadeStars = false;
    let stars = [], leaving = [];
    let size = { w: 0, h: 0, scale: 1 };
    let inView = true, frame = 0, last = 0;

    const active = () => inView && !document.hidden && !reduced.matches;

    function hash(text) {
      let h = 2166136261;
      for (let i = 0; i < text.length; i += 1) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
      return (h >>> 0) % 1000003;
    }

    // 検証用: `?at=2026-12-19T17:00+09:00` を付けて開くと、その時刻の空にする(付けなければいまの空)
    const fixed = new Date(new URLSearchParams(location.search).get("at") || NaN);
    const clock = () => (Number.isNaN(fixed.getTime()) ? new Date() : fixed);

    function compute() {
      suns = Sky.between(ends[0], ends[1], clock());
      target = Sky.field(suns, W, H).data;
      stars = size.w > 0 ? Sky.stars(suns, seed, size.w, size.h) : [];
      // ブラウザの上の帯を、空の上の端の色に合わせる
      if (meta) {
        meta.content = `#${Sky.colorAt(suns, 0.5, 0).map((v) => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, "0")).join("")}`;
      }
    }

    function change(fade) {
      // 動かしていないとき(画面の外・裏・動きを減らす設定)は、移り変わりを挟まずに描き直す
      const animated = target !== null && active();
      from = animated ? shown.slice() : null;
      leaving = animated && fade ? stars : [];
      fadeStars = animated && fade;
      compute();
      blendStart = animated ? performance.now() : -Infinity;
      kick();
    }

    function draw(now) {
      if (!target) return;
      const t = Math.min(1, (now - blendStart) / BLEND);
      if (from && t < 1) {
        const e = smooth(t);
        for (let i = 0; i < shown.length; i += 1) shown[i] = from[i] + (target[i] - from[i]) * e;
      } else {
        shown.set(target);
        from = null;
        leaving = [];
        fadeStars = false;
      }
      const time = reduced.matches ? null : ((now - started) / 1000) % Sky.LOOP;
      Sky.paint(colorCanvas, { data: shown, w: W, h: H }, time);
      if (fadeStars && t < 0.4) Sky.paintStars(starCanvas, leaving, size.scale, time, 1 - smooth(t / 0.4));
      else Sky.paintStars(starCanvas, stars, size.scale, time, fadeStars ? smooth((t - 0.4) / 0.6) : 1);
    }

    function loop(now) {
      if (!active()) {
        frame = 0;
        return;
      }
      // 動きはごくゆっくりなので、1 秒に 30 回まで
      if (now - last >= 32) {
        last = now;
        draw(now);
      }
      frame = requestAnimationFrame(loop);
    }

    function kick() {
      if (active()) {
        if (!frame) frame = requestAnimationFrame(loop);
      } else {
        draw(performance.now());
      }
    }

    function resize() {
      const box = header.getBoundingClientRect();
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      if (Math.round(box.width) === Math.round(size.w) && Math.round(box.height) === Math.round(size.h) && scale === size.scale) return;
      size = { w: box.width, h: box.height, scale };
      starCanvas.width = Math.max(1, Math.round(box.width * scale));
      starCanvas.height = Math.max(1, Math.round(box.height * scale));
      if (target) stars = Sky.stars(suns, seed, size.w, size.h);
      if (!frame) draw(performance.now());
    }

    new ResizeObserver(resize).observe(header);
    new IntersectionObserver((entries) => {
      inView = entries[entries.length - 1].isIntersecting;
      kick();
    }).observe(header);
    document.addEventListener("visibilitychange", () => {
      // 裏から戻ったら、その時刻の空に直す
      if (!document.hidden && target) change(false);
    });
    reduced.addEventListener("change", kick);
    // 太陽は 1 分で 0.25 度動く
    setInterval(() => {
      if (!document.hidden && target) change(false);
    }, 60000);

    return {
      /** 区間を選び直したら、その区間の空へ移る */
      show(origin, destination, key) {
        ends = [origin || null, destination || null];
        seed = hash(key);
        resize();
        change(true);
      },
    };
  })();

  // ---- 区間を結ぶ弧。区間を選び直したら、光を 1 回流す

  const arc = (() => {
    const box = $("arc"), canvas = $("arcCanvas"), context = canvas.getContext("2d");
    const BLEED = 14, PASS = 1600;
    let w = 0, h = 0, scale = 1, start = -Infinity, frame = 0;

    function points() {
      const out = [];
      for (let i = 0; i <= 40; i += 1) {
        const f = i / 40;
        out.push([BLEED + w * f, BLEED + h - Math.sin(f * Math.PI) * h * 0.85]);
      }
      return out;
    }

    function comet(line, fraction) {
      const lastIndex = line.length - 1;
      const point = (f) => {
        const x = Math.min(Math.max(f, 0), 1) * lastIndex;
        const i = Math.min(Math.floor(x), lastIndex - 1), r = x - i;
        return [line[i][0] + (line[i + 1][0] - line[i][0]) * r, line[i][1] + (line[i + 1][1] - line[i][1]) * r];
      };
      const tail = 0.12, steps = 10;
      // 端に来たら光を弱める(出発地で急に現れ、到着地で急に消えて見えないように)
      const edge = Math.max(0, Math.min(1, fraction / 0.1, (1 - fraction) / 0.1));
      context.lineCap = "round";
      for (let k = 0; k < steps; k += 1) {
        const a = fraction - (tail * k) / steps, b = fraction - (tail * (k + 1)) / steps;
        if (b < 0) break;
        const fade = 1 - k / steps, p = point(a), q = point(b);
        context.beginPath();
        context.moveTo(p[0], p[1]);
        context.lineTo(q[0], q[1]);
        context.strokeStyle = `rgba(255,255,255,${0.9 * fade * edge})`;
        context.lineWidth = 2.2 * fade + 0.4;
        context.stroke();
      }
      const head = point(fraction);
      const glow = context.createRadialGradient(head[0], head[1], 0, head[0], head[1], 11);
      glow.addColorStop(0, `rgba(255,255,255,${0.75 * edge})`);
      glow.addColorStop(0.45, `rgba(255,255,255,${0.28 * edge})`);
      glow.addColorStop(1, "rgba(255,255,255,0)");
      context.fillStyle = glow;
      context.beginPath();
      context.arc(head[0], head[1], 11, 0, 2 * Math.PI);
      context.fill();
      context.fillStyle = `rgba(255,255,255,${edge})`;
      context.beginPath();
      context.arc(head[0], head[1], 1.8, 0, 2 * Math.PI);
      context.fill();
    }

    function draw(now) {
      frame = 0;
      if (w <= 0) return;
      context.setTransform(scale, 0, 0, scale, 0, 0);
      context.clearRect(0, 0, w + BLEED * 2, h + BLEED * 2);
      const line = points();
      context.beginPath();
      line.forEach(([x, y], i) => (i ? context.lineTo(x, y) : context.moveTo(x, y)));
      context.strokeStyle = "rgba(255,255,255,0.4)";
      context.lineWidth = 1;
      context.lineCap = "round";
      context.setLineDash([2, 4]);
      context.stroke();
      context.setLineDash([]);
      // 流し始める前(cycle < 0)も、次のコマを頼んでおく
      const cycle = (now - start) / PASS;
      if (cycle < 1 && !reduced.matches) {
        if (cycle >= 0) comet(line, cycle);
        frame = requestAnimationFrame(draw);
      }
    }

    function resize() {
      const rect = box.getBoundingClientRect();
      w = rect.width;
      h = rect.height;
      scale = Math.min(window.devicePixelRatio || 1, 3);
      canvas.width = Math.max(1, Math.round((w + BLEED * 2) * scale));
      canvas.height = Math.max(1, Math.round((h + BLEED * 2) * scale));
      if (!frame) draw(performance.now());
    }

    new ResizeObserver(resize).observe(box);

    return {
      flow() {
        start = performance.now() + 120;
        if (!frame) frame = requestAnimationFrame(draw);
      },
    };
  })();

  // ---- 合計の数字(値が変わると、数字が回って変わる)

  function counter(node) {
    let shown = null, frame = 0;
    return (value) => {
      cancelAnimationFrame(frame);
      if (reduced.matches) {
        shown = value;
        node.textContent = number(value);
        return;
      }
      const first = shown === null, from = first ? 0 : shown;
      const duration = first ? 900 : 400, start = performance.now() + (first ? 120 : 0);
      const tick = (now) => {
        const t = Math.min(1, Math.max(0, (now - start) / duration));
        shown = Math.round(from + (value - from) * smooth(t));
        node.textContent = number(shown);
        if (t < 1) frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    };
  }

  const showMiles = counter($("milesTotal")), showPoints = counter($("pointsTotal"));

  // ---- 計算の図。柱の高さ = その時点の値。柱と柱のあいだに、何を掛けた・足したか

  /** 項目名を折り返してよい位置 */
  const BREAKS = {
    "区間基本マイレージ": ["区間基本", "マイレージ"],
    "クラス・運賃倍率": ["クラス・", "運賃倍率"],
    "フライトマイル": ["フライト", "マイル"],
    "ボーナスマイル": ["ボーナス", "マイル"],
    "プレミアムポイント": ["プレミアム", "ポイント"],
    "搭乗ポイント": ["搭乗", "ポイント"],
  };

  function breakable(node, text) {
    node.replaceChildren();
    (BREAKS[text] || [text || ""]).forEach((part, i) => {
      if (i) node.append(document.createElement("wbr"));
      node.append(part);
    });
  }

  function figure(root, count, unit) {
    const PLOT = 150;
    const parts = [];
    root.style.setProperty("--n1", count - 1);
    root.append(el("div", "ground"));
    for (let i = 0; i < count; i += 1) {
      const p = { bar: el("div", "bar"), add: el("div", "add"), val: el("div", "val"), num: el("span", "num"), name: el("div", "name") };
      const position = i === 0 ? "first" : i === count - 1 ? "last" : "middle";
      if (i > 0) {
        p.dash = el("div", "dash");
        p.op = el("div", "op");
        p.factor = el("span", "factor");
        p.chip = el("span", "chip");
        p.arrow = el("div", "arrow");
        p.op.append(p.factor, p.chip);
        p.arrow.append(icon("arrowhead", ""));
        root.append(p.dash, p.op, p.arrow);
      }
      p.bar.append(p.add, el("div", "base"));
      p.val.append(p.num, el("span", "unit", i === count - 1 ? unit : ""));
      for (const node of [p.bar, p.val, p.name]) node.classList.add(position);
      for (const node of [p.dash, p.op, p.arrow, p.bar, p.val, p.name]) if (node) node.style.setProperty("--i", i);
      root.append(p.bar, p.val, p.name);
      parts.push(p);
    }

    return (steps) => {
      const top = Math.max(1, ...steps.map((s) => s.value));
      const height = (v) => Math.max((v / top) * PLOT, v > 0 ? 6 : 0);
      steps.forEach((step, i) => {
        const p = parts[i], h = `${height(step.value)}px`, added = (step.added || 0) > 0;
        p.bar.style.setProperty("--h", h);
        p.val.style.setProperty("--h", h);
        p.bar.classList.toggle("stacked", added);
        p.add.style.setProperty("--ah", added ? `${Math.max(height(step.added), 4)}px` : "0px");
        p.num.textContent = number(step.value);
        breakable(p.name, step.name);
        if (i > 0) {
          p.dash.style.setProperty("--ph", `${height(steps[i - 1].value)}px`);
          breakable(p.factor, step.factor);
          p.chip.textContent = step.chip;
        }
      });
      // 読み上げ用(「区間基本マイレージ 984、クラス・運賃倍率 × 70 % で フライトマイル 688、…」)
      const spoken = steps.map((s) => {
        const value = number(s.value);
        if (!s.factor) return `${s.name} ${value}`;
        return s.name ? `${s.factor} ${s.chip} で ${s.name} ${value}` : `${s.factor} ${s.chip} で ${value}`;
      }).join("、");
      root.setAttribute("aria-label", steps[steps.length - 1].name === unit ? spoken : `${spoken} ${unit}`);
      // 開いたときに 1 回、柱を伸ばす
      if (!root.dataset.grown) {
        requestAnimationFrame(() => requestAnimationFrame(() => {
          root.dataset.grown = "first";
          setTimeout(() => { root.dataset.grown = "true"; }, 1000);
        }));
      }
    };
  }

  const drawMiles = figure($("milesPlot"), 3, "マイル"), drawPoints = figure($("pointsPlot"), 4, "PP");

  function showFigures(r) {
    drawMiles([
      { value: r.baseMiles, name: "区間基本マイレージ" },
      { factor: "クラス・運賃倍率", chip: `× ${r.rate} %`, value: r.flightMiles, name: "フライトマイル" },
      { factor: "ボーナスマイル", chip: `+ ${number(r.bonusMiles)}`, value: r.miles, added: r.bonusMiles, name: "マイル" },
    ]);
    drawPoints([
      { value: r.baseMiles, name: "区間基本マイレージ" },
      { factor: "クラス・運賃倍率", chip: `× ${r.rate} %`, value: (r.baseMiles * r.rate) / 100 },
      { factor: "路線倍率", chip: `× ${PPCalc.multiplierText(r.multiplierTenths)} 倍`, value: r.earned },
      { factor: "搭乗ポイント", chip: `+ ${number(r.boarding)}`, value: r.points, added: r.boarding, name: "プレミアムポイント" },
    ]);
    // 端数を切り捨てたときと、ボーナスマイルが付くときだけ、式を添える(式の途中で折り返さないよう、まとまりで入れる)
    const mileFraction = (r.baseMiles * r.rate) % 100 !== 0 || (r.baseMiles * r.rate * r.bonusRate) % 10000 !== 0;
    const pointFraction = (r.baseMiles * r.rate * r.multiplierTenths) % 1000 !== 0;
    const mileNote = [
      ...(r.bonusRate > 0 ? ["ボーナスマイル\u00a0= ", "区間基本マイレージ ", "×\u00a0クラス・運賃倍率 ", `×\u00a0${r.bonusRate}\u00a0%。`] : []),
      ...(mileFraction ? ["1\u00a0未満は切り捨てます。"] : []),
    ];
    phrases($("milesNote"), mileNote);
    $("milesNote").hidden = mileNote.length === 0;
    phrases($("pointsNote"), pointFraction ? ["路線倍率まで掛けたあとで、", "1\u00a0未満を切り捨てます。"] : []);
    $("pointsNote").hidden = !pointFraction;
  }

  // ---- 画面に出す

  let shownRoute = "";

  function airportValue(node, airport) {
    node.replaceChildren(airport.name, el("span", "code", airport.code));
  }

  function render() {
    const { isDomestic, legs, table, fare, route, result } = current();
    const origin = PPCalc.airport(legs.from), destination = PPCalc.airport(legs.to);
    const kindName = isDomestic ? "国内線" : "国際線";

    $("kind").dataset.kind = state.kind;
    for (const input of document.querySelectorAll('input[name="kind"]')) input.checked = input.value === state.kind;

    $("originCode").textContent = origin.code;
    $("originName").textContent = origin.name;
    $("destinationCode").textContent = destination.code;
    $("destinationName").textContent = destination.name;
    $("note").textContent = route ? `${kindName} · 路線倍率 ${PPCalc.multiplierText(route.multiplierTenths)}` : kindName;
    $("totals").hidden = !result;
    $("prompt").hidden = Boolean(result);
    if (result) {
      showMiles(result.miles);
      showPoints(result.points);
    }
    const spoken = result ? `マイル ${number(result.miles)}、プレミアムポイント ${number(result.points)}` : $("prompt").textContent;
    if ($("spoken").textContent !== spoken) $("spoken").textContent = spoken;

    airportValue($("originValue"), origin);
    airportValue($("destinationValue"), destination);
    $("card").value = state.card;
    phrases($("cardValue"), PPCalc.card(state.card).name);
    $("status").value = state.status;
    phrases($("statusValue"), PPCalc.status(state.status).name);
    $("fareLabel").textContent = PPCalc.TABLES[table].field;
    $("fareValue").textContent = fare.name;
    $("fareDetail").textContent = `積算率 ${fare.rate}% · 搭乗ポイント ${fare.boarding}`;

    $("milesCard").hidden = !result;
    $("pointsCard").hidden = !result;
    if (result) showFigures(result);

    const key = `${legs.from}-${legs.to}`;
    if (key !== shownRoute) {
      shownRoute = key;
      sky.show(PP_DATA.coords[legs.from], PP_DATA.coords[legs.to], key);
      arc.flow();
    }
  }

  // ---- 選択のシート(空港・運賃)

  const sheet = $("sheet"), list = $("sheetList"), query = $("query");
  let onPick = null, redraw = null;

  function openSheet(title, searchable, draw, pick) {
    $("sheetTitle").textContent = title;
    $("sheetSearch").hidden = !searchable;
    query.value = "";
    onPick = pick;
    redraw = draw;
    draw();
    sheet.classList.remove("closing");
    sheet.showModal();
    list.scrollTop = 0;
    const selected = list.querySelector('[aria-current="true"]');
    if (selected) selected.scrollIntoView({ block: "center" });
    // キーボードのある画面では、すぐに探せるよう検索欄から始める。指で使う画面ではキーボードを出さない
    if (searchable && window.matchMedia("(hover: hover) and (pointer: fine)").matches) query.focus({ preventScroll: true });
    else (selected || $("sheetCancel")).focus({ preventScroll: true });
  }

  function closeSheet() {
    if (!sheet.open || sheet.classList.contains("closing")) return;
    const done = () => {
      if (!sheet.open) return;
      sheet.classList.remove("closing");
      sheet.close();
    };
    if (reduced.matches) {
      done();
      return;
    }
    sheet.classList.add("closing");
    setTimeout(done, 210);
  }

  function airportItem(airport, selected) {
    const item = el("button", "item airport");
    item.type = "button";
    item.dataset.key = airport.code;
    if (selected) item.setAttribute("aria-current", "true");
    item.append(el("span", "code", airport.code), el("span", "title", airport.name), icon("check", "check"));
    return item;
  }

  function fareItem(fare, selected) {
    const item = el("button", "item fare");
    item.type = "button";
    item.dataset.key = fare.id;
    if (selected) item.setAttribute("aria-current", "true");
    const body = el("span", "body"), head = el("span", "head");
    head.append(el("span", "name", fare.name), el("span", "meta", `積算率 ${fare.rate}% · 搭乗ポイント ${fare.boarding}`));
    body.append(head);
    for (const [cabin, examples] of fare.lines) {
      const line = el("span", "examples");
      if (cabin) line.append(el("span", "cabin", cabin));
      line.append(examples);
      body.append(line);
    }
    item.append(body, icon("check", "check"));
    return item;
  }

  const plain = (text) => text.normalize("NFKC").toUpperCase();

  function drawAirports(groups, selected) {
    const q = plain(query.value).trim();
    list.replaceChildren();
    let shown = groups;
    if (q) {
      // 探しているときは、同じ空港を 1 度だけ出す
      const seen = new Set();
      const hits = groups.flatMap((g) => g.airports).filter((a) => {
        if (seen.has(a.code) || !(plain(a.name).includes(q) || a.code.includes(q))) return false;
        seen.add(a.code);
        return true;
      });
      if (hits.length === 0) {
        list.append(el("p", "empty", "該当する空港がありません"));
        return;
      }
      shown = [{ name: "検索結果", airports: hits }];
    }
    for (const group of shown) {
      const box = el("div", "group");
      for (const airport of group.airports) box.append(airportItem(airport, airport.code === selected));
      list.append(el("h3", "", group.name), box);
    }
  }

  function pickAirport(end) {
    const legs = state[state.kind], groups = groupsOf(state.kind);
    openSheet(end === "from" ? "出発地" : "到着地", true, () => drawAirports(groups, legs[end]), (code) => {
      legs[end] = code;
    });
  }

  function pickFare() {
    const { table, fare } = current();
    openSheet(PPCalc.TABLES[table].field, false, () => {
      const box = el("div", "group");
      for (const f of PPCalc.fares(table)) box.append(fareItem(f, f.id === fare.id));
      list.replaceChildren(box);
      if (PPCalc.TABLES[table].footer) list.append(el("p", "footer", PPCalc.TABLES[table].footer));
    }, (id) => {
      state.fares[table] = id;
    });
  }

  list.addEventListener("click", (event) => {
    const item = event.target.closest(".item");
    if (!item || !onPick) return;
    onPick(item.dataset.key);
    save();
    render();
    closeSheet();
  });

  // 上下の矢印キーで行を移る
  list.addEventListener("keydown", (event) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const items = [...list.querySelectorAll(".item")], at = items.indexOf(document.activeElement);
    if (at < 0) return;
    event.preventDefault();
    if (event.key === "ArrowUp" && at === 0 && !$("sheetSearch").hidden) query.focus();
    else (items[at + (event.key === "ArrowDown" ? 1 : -1)] || items[at]).focus();
  });

  query.addEventListener("input", () => {
    if (redraw) redraw();
    list.scrollTop = 0;
  });

  query.addEventListener("keydown", (event) => {
    // かな漢字変換の確定の Enter では選ばない
    if (event.isComposing) return;
    const first = list.querySelector(".item");
    if (!first) return;
    if (event.key === "Enter") {
      event.preventDefault();
      first.click();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      first.focus();
    }
  });

  $("sheetCancel").addEventListener("click", closeSheet);
  sheet.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeSheet();
  });
  // シートの外(暗くなったところ)を押したら閉じる
  sheet.addEventListener("click", (event) => {
    if (event.target === sheet) closeSheet();
  });

  // ---- 条件の欄

  function fill(select, options) {
    for (const option of options) select.append(new Option(option.name, option.id));
  }

  fill($("card"), PPCalc.CARDS);
  fill($("status"), PPCalc.STATUSES);
  $("date").value = today();

  for (const input of document.querySelectorAll('input[name="kind"]')) {
    input.addEventListener("change", () => {
      if (!input.checked) return;
      state.kind = input.value;
      save();
      render();
    });
  }

  $("date").addEventListener("change", render);
  $("originRow").addEventListener("click", () => pickAirport("from"));
  $("destinationRow").addEventListener("click", () => pickAirport("to"));
  $("fareRow").addEventListener("click", pickFare);
  $("card").addEventListener("change", (event) => {
    state.card = event.target.value;
    save();
    render();
  });
  $("status").addEventListener("change", (event) => {
    state.status = event.target.value;
    save();
    render();
  });

  const [year, month, day] = PP_DATA.fetched.split("-").map(Number);
  phrases($("source"), ["区間基本マイレージ・積算率・搭乗ポイントは ", "ANA マイレージクラブの公表値", `(${year}年${month}月${day}日時点)`]);

  render();
})();
