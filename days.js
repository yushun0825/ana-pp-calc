// 日付と祝日。日付は "2026-12-25" の形の文字で持つ(端末の時差や夏時間でずれないよう、計算は UTC でする)。
const Days = (() => {
  const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

  const two = (v) => String(v).padStart(2, "0");
  const key = (y, m, d) => `${y}-${two(m)}-${two(d)}`;
  const parts = (day) => day.split("-").map(Number);
  const utc = (y, m, d) => new Date(Date.UTC(y, m - 1, d));
  const keyOf = (date) => key(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate());

  /** 端末の時計での今日 */
  function today(now = new Date()) {
    return key(now.getFullYear(), now.getMonth() + 1, now.getDate());
  }

  /** 曜日(0 = 日曜) */
  function weekday(day) {
    return utc(...parts(day)).getUTCDay();
  }

  /** その月の日数 */
  function length(y, m) {
    return utc(y, m + 1, 0).getUTCDate();
  }

  function add(day, n) {
    const [y, m, d] = parts(day);
    return keyOf(utc(y, m, d + n));
  }

  /** 月を送る。送った先の月に同じ日が無いとき(31 日など)は、その月の末日 */
  function addMonths(day, n) {
    const [y, m, d] = parts(day), first = utc(y, m + n, 1);
    const year = first.getUTCFullYear(), month = first.getUTCMonth() + 1;
    return key(year, month, Math.min(d, length(year, month)));
  }

  /** 「2026年12月25日(金)」 */
  function text(day) {
    const [y, m, d] = parts(day);
    return `${y}年${m}月${d}日(${WEEKDAYS[weekday(day)]})`;
  }

  /** カレンダーに並べる月([年, 月])。去年の 1 月から、12 か月先の月まで */
  function months(day) {
    const [y, m] = parts(day), list = [];
    for (let i = 0; i < 24 + m; i += 1) list.push([y - 1 + Math.floor(i / 12), (i % 12) + 1]);
    return list;
  }

  // ---- 祝日(国民の祝日に関する法律。2022 年からの決まり)

  const years = new Map();

  function holidays(year) {
    if (years.has(year)) return years.get(year);
    const monday = (m, n) => 1 + ((8 - weekday(key(year, m, 1))) % 7) + (n - 1) * 7;
    // 春分・秋分の日の近似式(1980〜2099 年)
    const equinox = (base) => Math.floor(base + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
    const named = new Map([
      [1, 1, "元日"], [1, monday(1, 2), "成人の日"], [2, 11, "建国記念の日"], [2, 23, "天皇誕生日"],
      [3, equinox(20.8431), "春分の日"], [4, 29, "昭和の日"], [5, 3, "憲法記念日"], [5, 4, "みどりの日"], [5, 5, "こどもの日"],
      [7, monday(7, 3), "海の日"], [8, 11, "山の日"], [9, monday(9, 3), "敬老の日"], [9, equinox(23.2488), "秋分の日"],
      [10, monday(10, 2), "スポーツの日"], [11, 3, "文化の日"], [11, 23, "勤労感謝の日"],
    ].map(([m, d, name]) => [key(year, m, d), name]));
    const all = new Map(named);
    for (const day of named.keys()) {
      // 日曜に当たったら、そのあとの最初の祝日でない日が休み(第 3 条第 2 項)
      if (weekday(day) === 0) {
        let next = add(day, 1);
        while (named.has(next)) next = add(next, 1);
        all.set(next, "振替休日");
      }
      // 前の日と次の日が祝日なら、あいだの日も休み(同 第 3 項)
      const between = add(day, 1);
      if (!all.has(between) && named.has(add(day, 2))) all.set(between, "国民の休日");
    }
    years.set(year, all);
    return all;
  }

  /** 祝日の名前。祝日でなければ空 */
  function holiday(day) {
    return holidays(parts(day)[0]).get(day) || "";
  }

  return { WEEKDAYS, key, parts, today, weekday, length, add, addMonths, text, months, holidays, holiday };
})();
if (typeof module !== "undefined") module.exports = Days;
