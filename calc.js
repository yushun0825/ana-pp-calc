// ANA のプレミアムポイントとマイルの計算。ANA の「フライトマイル・プレミアムポイントシミュレーション」と同じ式。
//
//   プレミアムポイント = 区間基本マイレージ × クラス・運賃倍率 × 路線倍率(1 未満は切り捨て)+ 搭乗ポイント
//     路線倍率: 国内線 2 倍、ANA グループ運航便の日本発着アジア・オセアニア・ウラジオストク路線 1.5 倍、その他の国際線 1 倍
//   フライトマイル = 区間基本マイレージ × クラス・運賃倍率
//   ボーナスマイル = 区間基本マイレージ × クラス・運賃倍率 × プレミアムステイタスまたは利用カード別積算率(高いほう)
//
// 国内線は 2026 年 5 月 19 日の搭乗分から運賃 A〜P、それより前は運賃 1〜13。
// 積算率・搭乗ポイント・ボーナスの率は、ANA マイレージクラブの公表値(2026-12-19 に確認)。
const PPCalc = (() => {
  const DATA = typeof PP_DATA !== "undefined" ? PP_DATA : require("./data.js");

  /** 国内線の新しい運賃が始まった日(この日の搭乗分から) */
  const NEW_DOMESTIC_FARES = "2026-05-19";

  // ---- 運賃(公式の「利用運賃」「予約クラス」と同じ並び)

  const fare = (table, name, rate, boarding, lines) => ({
    id: `${table[0]}.${name.replace("運賃", "").replace(/\//g, "")}`, table, name, rate, boarding, lines,
  });
  const first = "ファーストクラス", economy = "エコノミークラス", business = "ビジネスクラス", premiumEconomy = "プレミアムエコノミー";

  const FARES = [
    // 国内線(2026 年 5 月 19 日以降の搭乗分)。運賃F は設定なし
    fare("domestic", "運賃A", 150, 400, [[first, "フレックス、Biz、ANAカード優待割引、フルフレックス、国際航空券(ブッキングクラス F/A)"]]),
    fare("domestic", "運賃B", 130, 400, [[first, "スタンダード、株主優待割引"]]),
    fare("domestic", "運賃C", 120, 400, [[first, "シンプル"]]),
    fare("domestic", "運賃D", 100, 400, [[economy, "フレックス、Biz、ANAカード優待割引、フルフレックス、国際航空券(ブッキングクラス Y/B/M)"]]),
    fare("domestic", "運賃E", 100, 0, [[first, "セール"], [economy, "島民割引"]]),
    fare("domestic", "運賃G", 80, 400, [[economy, "株主優待割引"]]),
    fare("domestic", "運賃H", 80, 200, [[economy, "スタンダード"]]),
    fare("domestic", "運賃I", 70, 100, [[economy, "シンプル"]]),
    fare("domestic", "運賃J", 50, 0, [[economy, "セール、ユース、シニア、個人包括旅行運賃(APIT)、包括団体旅行運賃(IITA)"]]),
    fare("domestic", "運賃K", 30, 0, [[economy, "包括旅行割引運賃(ITE)"]]),
    fare("domestic", "運賃L", 150, 0, [[first, "フレックス(国際線接続専用)"]]),
    fare("domestic", "運賃M", 100, 0, [[economy, "フレックス(国際線接続専用)"]]),
    fare("domestic", "運賃N", 70, 0, [[economy, "国際航空券(ブッキングクラス U/H/Q)"]]),
    fare("domestic", "運賃O", 50, 0, [[economy, "国際航空券(ブッキングクラス V/W/S)"]]),
    fare("domestic", "運賃P", 30, 0, [[economy, "国際航空券(ブッキングクラス L/K)"]]),
    // 国内線(2026 年 5 月 18 日までの搭乗分)
    fare("before", "運賃1", 150, 400, [["", "プレミアム運賃、プレミアム小児運賃、プレミアム障がい者割引運賃、プレミアムBiz、プレミアムビジネスきっぷ"]]),
    fare("before", "運賃2", 125, 400, [["", "ANA VALUE PREMIUM 3、ANA SUPER VALUE PREMIUM 28、プレミアム株主優待割引運賃"]]),
    fare("before", "運賃3", 100, 400, [["", "ANA FLEX、ビジネスきっぷ、小児運賃、障がい者割引運賃、介護割引、Biz"]]),
    fare("before", "運賃4", 100, 0, [["", "各種アイきっぷ"]]),
    fare("before", "運賃5", 75, 400, [["", "ANA VALUE 1・3・7、株主優待割引運賃"]]),
    fare("before", "運賃6", 75, 200, [["", "ANA VALUE TRANSIT、ANA SUPER VALUE TRANSIT"]]),
    fare("before", "運賃7", 75, 0, [["", "ANA SUPER VALUE 21・28・45・55・75、いっしょにマイル割(同行者)"]]),
    fare("before", "運賃8", 50, 0, [["", "個人包括旅行運賃、包括旅行割引運賃、スマートU25、スマートシニア空割、ANA SUPER VALUE SALE"]]),
    fare("before", "運賃9", 150, 0, [["", "国際航空券(プレミアムクラス・ブッキングクラス F/A)"]]),
    fare("before", "運賃10", 100, 0, [["", "国際航空券(普通席・ブッキングクラス Y/B/M)"]]),
    fare("before", "運賃11", 70, 0, [["", "国際航空券(普通席・ブッキングクラス U/H/Q)"]]),
    fare("before", "運賃12", 50, 0, [["", "国際航空券(普通席・ブッキングクラス V/W/S)"]]),
    fare("before", "運賃13", 30, 0, [["", "国際航空券(普通席・ブッキングクラス L/K)"]]),
    // 国際線(ANA グループ運航便の予約クラス)
    fare("international", "F/A/J", 150, 400, [["", `${first}・${business}`]]),
    fare("international", "C/D/Z", 125, 400, [["", business]]),
    fare("international", "G/E/Y/B/M", 100, 400, [["", `${premiumEconomy}・${economy}`]]),
    fare("international", "P/N", 70, 400, [["", `${business}・${premiumEconomy}`]]),
    fare("international", "U/H/Q", 70, 0, [["", economy]]),
    fare("international", "V/W/S/T", 50, 0, [["", economy]]),
    fare("international", "L/K", 30, 0, [["", economy]]),
  ];

  const TABLES = {
    domestic: { field: "利用運賃", footer: "2026年5月19日以降の搭乗分", fallback: "d.I" },
    before: { field: "利用運賃", footer: "2026年5月18日までの搭乗分", fallback: "b.7" },
    international: { field: "予約クラス", footer: "", fallback: "i.GEYBM" },
  };

  // ---- 利用カード種別・ANAプレミアムメンバーステイタス(公式の選択肢と同じ並び)

  /** rate: 搭乗ごとのボーナスマイルの積算率(%)。lifts: ステイタスの率を 5% 上げるカード(ゴールド・プレミアム) */
  const CARDS = [
    { id: "", name: "ANAマイレージクラブカード(提携カード含む)", rate: 0, lifts: false },
    { id: "REG_WHT", name: "ANAカード 一般", rate: 10, lifts: false },
    { id: "STU_WHT", name: "ANAカード 学生用", rate: 10, lifts: false },
    { id: "WID_WHT", name: "ANAカード ワイド", rate: 25, lifts: false },
    { id: "WID_GLD", name: "ANAカード ゴールド", rate: 25, lifts: true },
    { id: "WID_PRM", name: "ANAカード プレミアム", rate: 50, lifts: true },
    { id: "SFC_WHT", name: "ANAスーパーフライヤーズカード 一般", rate: 35, lifts: false },
    { id: "SFC_GLD", name: "ANAスーパーフライヤーズカード ゴールド", rate: 40, lifts: true },
    { id: "SFC_PRM", name: "ANAスーパーフライヤーズカード プレミアム", rate: 50, lifts: true },
  ];

  /** rate: フライトボーナスマイルの積算率(%・ゴールドカードなどを持たない場合) */
  const STATUSES = [
    { id: "", name: "なし", rate: 0 },
    { id: "D1", name: "ANA「ダイヤモンドサービス」(ステイタス1年目)", rate: 115 },
    { id: "D2", name: "ANA「ダイヤモンドサービス」(ステイタス継続2年以上)", rate: 125 },
    { id: "P1", name: "ANA「プラチナサービス」(ステイタス1年目)", rate: 90 },
    { id: "P2", name: "ANA「プラチナサービス」(ステイタス継続2年以上)", rate: 100 },
    { id: "B1", name: "ANA「ブロンズサービス」(ステイタス1年目)", rate: 40 },
    { id: "B2", name: "ANA「ブロンズサービス」(ステイタス継続2年以上)", rate: 50 },
  ];

  // ---- 区間

  const pair = (x, y) => (x < y ? `${x}|${y}` : `${y}|${x}`);
  const domestic = new Map(DATA.domestic.map(([a, b, miles]) => [pair(a, b), miles]));
  const multiplied = new Set(DATA.multipliedCities);
  const international = new Map(DATA.international.map(([a, b, miles]) => [pair(a, b), { miles, multiplied: multiplied.has(b) }]));
  /** 空港コード → 都市(関西空港は「大阪」と「関西」の 2 つ) */
  const cities = new Map();
  for (const [city, list] of Object.entries(DATA.cityAirports)) {
    for (const iata of list) cities.set(iata, [...(cities.get(iata) || []), city].sort());
  }

  const japan = DATA.domesticAirports.map(([code, name]) => ({ code, name }));
  const byCode = new Map(japan.map((a) => [a.code, a]));
  const domesticGroups = [
    { name: "主な空港", airports: DATA.majorDomesticAirports.map((c) => byCode.get(c)) },
    { name: "すべての空港", airports: japan },
  ];
  const internationalGroups = DATA.internationalRegions.map(([name, list]) => ({
    name, airports: list.map(([code, n]) => ({ code, name: n })),
  }));
  for (const g of internationalGroups) for (const a of g.airports) if (!byCode.has(a.code)) byCode.set(a.code, a);

  /** 2 つの空港のあいだの区間。区間基本マイレージが無い区間は null */
  function route(from, to) {
    const a = String(from || "").toUpperCase(), b = String(to || "").toUpperCase();
    const ca = cities.get(a), cb = cities.get(b);
    if (a === b || !ca || !cb) return null;
    for (const x of ca) {
      for (const y of cb) {
        const miles = domestic.get(pair(x, y));
        if (miles !== undefined) return { origin: a, destination: b, baseMiles: miles, isDomestic: true, multiplierTenths: 20 };
        const hit = international.get(pair(x, y));
        if (hit) return { origin: a, destination: b, baseMiles: hit.miles, isDomestic: false, multiplierTenths: hit.multiplied ? 15 : 10 };
      }
    }
    return null;
  }

  /** その空港から区間基本マイレージのある空港(選べる到着地) */
  function reachable(from, isDomestic) {
    const out = new Set();
    for (const code of byCode.keys()) {
      const r = route(from, code);
      if (r && r.isDomestic === isDomestic) out.add(code);
    }
    return out;
  }

  /** 搭乗日(YYYY-MM-DD)に使う運賃の表 */
  function table(isDomestic, day) {
    if (!isDomestic) return "international";
    return day && day < NEW_DOMESTIC_FARES ? "before" : "domestic";
  }

  /** ボーナスマイルの積算率(%)。カードとステイタスの両方があれば高いほう(合算しない)。
      ステイタスの率は、ゴールドカード・カード プレミアムを持っていると 5% 上がる */
  function bonusRate(card, status) {
    const statusRate = status.rate === 0 ? 0 : status.rate + (card.lifts ? 5 : 0);
    return Math.max(card.rate, statusRate);
  }

  function calculate(r, f, card = CARDS[0], status = STATUSES[0]) {
    const bonus = bonusRate(card, status);
    const flightMiles = Math.floor((r.baseMiles * f.rate) / 100);
    const bonusMiles = Math.floor((r.baseMiles * f.rate * bonus) / 10000);
    // 端数は、路線倍率まで掛けたあとで切り捨てる(マイルを先に切り捨ててから掛けない)
    const earned = Math.floor((r.baseMiles * f.rate * r.multiplierTenths) / 1000);
    return {
      baseMiles: r.baseMiles, rate: f.rate, multiplierTenths: r.multiplierTenths, boarding: f.boarding, bonusRate: bonus,
      flightMiles, bonusMiles, miles: flightMiles + bonusMiles, earned, points: earned + f.boarding,
    };
  }

  const find = (list, id) => list.find((x) => x.id === id) || null;

  return {
    NEW_DOMESTIC_FARES, FARES, TABLES, CARDS, STATUSES, domesticGroups, internationalGroups,
    route, reachable, table, bonusRate, calculate,
    fares: (t) => FARES.filter((f) => f.table === t),
    fare: (id) => find(FARES, id),
    card: (id) => find(CARDS, id) || CARDS[0],
    status: (id) => find(STATUSES, id) || STATUSES[0],
    airport: (code) => byCode.get(String(code || "").toUpperCase()) || null,
    cityOf: (code) => (cities.get(code) || [])[0] || null,
    multiplierText: (tenths) => (tenths % 10 === 0 ? `${tenths / 10}` : `${Math.floor(tenths / 10)}.${tenths % 10}`),
  };
})();
if (typeof module !== "undefined") module.exports = PPCalc;
