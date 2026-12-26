// Boys Cut — сервер записи: Яндекс Календарь (CalDAV) + Telegram.
// Node.js 18+, без внешних зависимостей. Запуск: node server.js
// Первый запуск для поиска адресов календарей: node server.js --list
"use strict";
const http = require("http");
const crypto = require("crypto");
const fs = require("fs");

// ---- .env (простой разбор) ----
try {
  for (const l of fs.readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
} catch {}
const E = process.env;
const PORT = +E.PORT || 3000;
const LOGIN = E.YANDEX_LOGIN || ""; // полный адрес, например barber@yandex.ru
const APP_PASSWORD = E.YANDEX_APP_PASSWORD || ""; // пароль приложения (CalDAV)
const CALENDARS = { nikita: E.CAL_NIKITA || "", yuri: E.CAL_YURI || "" };
// У каждого мастера может быть свой аккаунт Яндекса. Если для Юрия данные не заданы, берутся общие.
const LOGIN_YURI = E.YANDEX_LOGIN_YURI || E.YANDEX_LOGIN || "";
const APP_PASSWORD_YURI = E.YANDEX_APP_PASSWORD_YURI || E.YANDEX_APP_PASSWORD || "";
const ORIGIN = E.ALLOWED_ORIGIN || "*";
const TZ_OFFSET_MIN = 180; // Минск: UTC+3 без перехода на летнее время
const BOOKING_DAYS = 14, STEP = 30, LEAD = 30;
const ADMINS = (E.ADMIN_IDS || E.TELEGRAM_CHAT_ID || "").split(",").map((x) => x.trim()).filter(Boolean);
const CONFIG_FILE = E.CONFIG_FILE || "config.json";

// Настройки по умолчанию. Дальше услуги и график меняются из Telegram-бота и хранятся в config.json.
const DAY_NAMES = ["Воскресенье", "Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота"];
const DEFAULTS = {
  services: [
    {
      "id": "haircut",
      "name": "Стрижка",
      "desc": "Классическая или современная форма: обсуждение, мытьё, стрижка и укладка.",
      "price": 35,
      "duration": 45,
      "icon": "scissors",
      "active": true
    },
    {
      "id": "clipper",
      "name": "Стрижка машинкой",
      "desc": "Одна длина или короткий переход. Быстро, чисто и без лишних деталей.",
      "price": 30,
      "duration": 30,
      "icon": "clipper",
      "active": true
    },
    {
      "id": "kids",
      "name": "Детская стрижка",
      "desc": "Для детей до 10 лет: спокойный темп, аккуратная форма и никакой спешки.",
      "price": 30,
      "duration": 30,
      "icon": "kid",
      "active": true
    },
    {
      "id": "combo",
      "name": "Комплекс: стрижка + борода",
      "desc": "Полный образ за один визит: форма стрижки и оформление бороды.",
      "price": 55,
      "duration": 75,
      "icon": "combo",
      "active": true
    },
    {
      "id": "fatherson",
      "name": "Комплекс: отец + сын до 10 лет",
      "desc": "Две стрижки в одной записи: взрослому и ребёнку. Удобно и выгоднее.",
      "price": 55,
      "duration": 90,
      "icon": "family",
      "active": true
    },
    {
      "id": "beard",
      "name": "Оформление бороды",
      "desc": "Контуры, форма и уход. Подходит как отдельная услуга или дополнение к стрижке.",
      "price": 25,
      "duration": 30,
      "icon": "beard",
      "active": true
    },
    {
      "id": "wax",
      "name": "Коррекция воском",
      "desc": "Удаление волос воском на лице или шее. Быстрый финальный штрих.",
      "price": 10,
      "duration": 15,
      "icon": "wax",
      "active": true
    }
  ],
  schedule: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [d, { open: "10:00", close: "20:00", breakStart: "13:00", breakEnd: "14:00", off: false }])),
  rating: { value: 4.7, count: null },
  reviews: [
    {
      "id": "yandex-1",
      "name": "Анна Никончук",
      "rating": 5,
      "date": "2026-12-10",
      "text": "Сын вышел в восторге. Будем вашими постоянными клиентами."
    },
    {
      "id": "yandex-2",
      "name": "Алексей Королев",
      "rating": 5,
      "date": "2026-08-05",
      "text": "Будем с сыном посещать регулярно 👍"
    },
    {
      "id": "yandex-3",
      "name": "Доминика В.",
      "rating": 5,
      "date": "2026-03-29",
      "text": "Единственное место где без слез смогли подстричь ребенка . Спасибо Юрию,быстро нашел подход,ребёнок доволен.Интерьер очень понравился,пока ждала все успела рассмотреть,очень оригинально,в нашем городе такого не где не видела"
    },
    {
      "id": "yandex-4",
      "name": "Мадина Ражбадинова",
      "rating": 5,
      "date": "2026-03-29",
      "text": "Решили посетит новый Барбер в Кобрине.Остались очень довольны работой мастера Никиты.Пока ждала парня угостили кофе.Приятная атмосфера.Интересный, необычный интерьер.будем посещать это место на постоянной основе!!"
    },
    {
      "id": "yandex-5",
      "name": "Анастасия Ющук",
      "rating": 5,
      "date": "2026-03-29",
      "text": "Лучший Барбер шоп в городе,папа всегда стрижется только там и очень доволен,отличный сервис."
    },
    {
      "id": "yandex-6",
      "name": "Лина Хотянович",
      "rating": 5,
      "date": "2026-03-28",
      "text": "Отличные мастера,приятный интерьер.\nДети остались довольны стрижкой,плюс ко всему во время ожидания можно выпить кофе и поиграть в PS ."
    },
    {
      "id": "yandex-7",
      "name": "Лилия Фахрутдинова",
      "rating": 5,
      "date": "2026-03-18",
      "text": "Были с молодым человеком в этом барбершопе, работают два мастера - Юрий и Никита.\nПомогли с подбором прически, стригут вообще отлично 👍🏻👍🏻\nПока ждала предложили поиграть в плойку, прикольная атмосфера, как будто зашли к друзьям 😂 Спасибо ребятам за их труд, рекомендуем это место"
    }
  ],
};
let cfg;
try { cfg = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8")); } catch { cfg = JSON.parse(JSON.stringify(DEFAULTS)); }
cfg.rating ||= DEFAULTS.rating;
cfg.reviews ||= DEFAULTS.reviews;
cfg.vacations ||= [];
function saveConfig() {
  fs.writeFileSync(CONFIG_FILE + ".tmp", JSON.stringify(cfg, null, 2));
  fs.renameSync(CONFIG_FILE + ".tmp", CONFIG_FILE);
  cache.at = 0;
}
const publicConfig = () => ({
  vacations: cfg.vacations.filter((v) => v.to >= todayKey()).map(({ master, from, to }) => ({ master, from, to })),
  rating: cfg.rating,
  reviews: [...cfg.reviews].filter((r) => r.rating >= 4).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6).map(({ name, rating, date, text }) => ({ name, rating, date, text })),
  services: cfg.services.filter((x) => x.active).map(({ id, name, desc, price, duration, icon }) => ({ id, name, desc, price, duration, icon })),
  schedule: cfg.schedule,
});

const MASTERS = { nikita: "Никита", yuri: "Юрий" };

// ---- время ----
const pad = (n) => String(n).padStart(2, "0");
const hm = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`; // 1440 -> "24:00"
const toMin = (t) => +t.slice(0, 2) * 60 + +t.slice(3, 5);
const nowLocal = () => new Date(Date.now() + TZ_OFFSET_MIN * 60000); // «стенные» часы Минска в UTC-полях
const todayKey = () => nowLocal().toISOString().slice(0, 10);
const addDays = (key, n) => new Date(Date.parse(key + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const localToUtcMs = (key, min) => Date.parse(key + "T00:00:00Z") + min * 60000 - TZ_OFFSET_MIN * 60000;
const icsUtc = (ms) => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

// ---- CalDAV ----
const basic = (login, pass) => "Basic " + Buffer.from(`${login}:${pass}`).toString("base64");
const AUTHS = { nikita: basic(LOGIN, APP_PASSWORD), yuri: basic(LOGIN_YURI, APP_PASSWORD_YURI) };
async function dav(method, url, body, headers = {}, auth = AUTHS.nikita) {
  const res = await fetch(url, {
    method,
    headers: { Authorization: auth, "Content-Type": "application/xml; charset=utf-8", ...headers },
    body,
  });
  return { status: res.status, text: await res.text() };
}
const unxml = (s) =>
  s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#13;/g, "").replace(/&amp;/g, "&");

// Разбор VEVENT: UTC (…Z), локальное время (минское) и события «на весь день».
function parseEvents(xml) {
  const out = [];
  for (const m of xml.matchAll(/<(?:\w+:)?calendar-data[^>]*>([\s\S]*?)<\/(?:\w+:)?calendar-data>/g)) {
    const ics = unxml(m[1]).replace(/\r?\n[ \t]/g, "");
    for (const ev of ics.split("BEGIN:VEVENT").slice(1)) {
      const body = ev.split("END:VEVENT")[0];
      if (/^STATUS:CANCELLED/m.test(body) || /^TRANSP:TRANSPARENT/m.test(body)) continue;
      const get = (name) => body.match(new RegExp(`^${name}([^:\\r\\n]*):(.+)$`, "m"));
      const s = get("DTSTART"), e = get("DTEND"), d = get("DURATION");
      if (!s) continue;
      const parse = (m2) => {
        const v = m2[2].trim(), p = m2[1];
        if (/VALUE=DATE(?!-)/.test(p) || /^\d{8}$/.test(v)) {
          const k = `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6, 8)}`;
          return { ms: localToUtcMs(k, 0), allDay: true };
        }
        const mm = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/);
        if (!mm) return null;
        const base = Date.UTC(+mm[1], +mm[2] - 1, +mm[3], +mm[4], +mm[5], +mm[6]);
        return { ms: mm[7] ? base : base - TZ_OFFSET_MIN * 60000 }; // без Z — считаем минским
      };
      const a = parse(s);
      if (!a) continue;
      let b = e ? parse(e) : null;
      if (!b && d) {
        const dm = d[2].match(/PT(?:(\d+)H)?(?:(\d+)M)?/);
        b = { ms: a.ms + ((+dm?.[1] || 0) * 60 + (+dm?.[2] || 0)) * 60000 };
      }
      if (!b) b = { ms: a.ms + (a.allDay ? 864e5 : 0) };
      out.push({ from: a.ms, to: b.ms, master: (body.match(/Мастер:\s*(Никита|Юрий)/) || [])[1] });
    }
  }
  return out;
}

async function fetchBusy(masterId, fromKey, days) {
  const cal = CALENDARS[masterId];
  const start = icsUtc(localToUtcMs(fromKey, 0)), end = icsUtc(localToUtcMs(addDays(fromKey, days), 0));
  const q = `<?xml version="1.0" encoding="utf-8"?>
<c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
<d:prop><c:calendar-data><c:expand start="${start}" end="${end}"/></c:calendar-data></d:prop>
<c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT">
<c:time-range start="${start}" end="${end}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>`;
  let r = await dav("REPORT", cal, q, { Depth: "1" }, AUTHS[masterId]);
  if (r.status >= 400) {
    // если сервер не поддерживает expand — запрашиваем без него
    r = await dav("REPORT", cal, q.replace(/<c:expand[^>]*\/>/, ""), { Depth: "1" }, AUTHS[masterId]);
  }
  if (r.status >= 400) throw new Error(`CalDAV ${r.status}`);
  const busy = {};
  // Если у мастеров один общий календарь, записи с сайта различаются по строке «Мастер: …» в описании,
  // а чужие события (без этой строки) считаются занятым временем для обоих.
  const shared = CALENDARS.nikita === CALENDARS.yuri;
  for (const ev of parseEvents(r.text)) {
    if (shared && ev.master && ev.master !== MASTERS[masterId]) continue;
    for (let i = 0; i < days; i++) {
      const key = addDays(fromKey, i);
      const ds = localToUtcMs(key, 0), de = ds + 864e5;
      const f = Math.max(ev.from, ds), t = Math.min(ev.to, de);
      if (t > f) (busy[key] ||= []).push([hm(Math.round((f - ds) / 60000)), hm(Math.round((t - ds) / 60000))]);
    }
  }
  return busy;
}

// ---- доступность (кэш 20 с) ----
let cache = { at: 0, key: "", data: null };
async function availability(days, fresh) {
  const key = todayKey() + days;
  if (!fresh && cache.key === key && Date.now() - cache.at < 20000) return cache.data;
  const data = {};
  await Promise.all(
    Object.keys(MASTERS).map(async (id) => {
      const per = await fetchBusy(id, todayKey(), days);
      for (const [k, v] of Object.entries(per)) (data[k] ||= {})[id] = v;
    })
  );
  cache = { at: Date.now(), key, data };
  return data;
}
const overlaps = (list, s, e) => (list || []).some(([a, b]) => s < toMin(b) && toMin(a) < e);

// ---- создание записи ----
const locks = new Map();
const withLock = async (id, fn) => {
  const prev = locks.get(id) || Promise.resolve();
  let done;
  const next = new Promise((r) => (done = r));
  locks.set(id, prev.then(() => next));
  await prev;
  try { return await fn(); } finally { done(); }
};
const icsText = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
class HttpError extends Error { constructor(code, msg) { super(msg); this.code = code; } }

async function createBooking(b) {
  const svc = cfg.services.find((x) => x.id === b.serviceId && x.active), master = MASTERS[b.masterId];
  if (!svc || !master || !CALENDARS[b.masterId]) throw new HttpError(400, "Некорректная услуга или мастер.");
  const name = String(b.name || "").trim().slice(0, 80), phone = String(b.phone || "").trim().slice(0, 30);
  const digits = phone.replace(/\D/g, "");
  if (name.length < 2 || digits.length < 9 || digits.length > 15) throw new HttpError(400, "Проверьте имя и номер телефона.");
  const comment = String(b.comment || "").trim().slice(0, 300);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(b.date) || !/^\d{2}:\d{2}$/.test(b.time)) throw new HttpError(400, "Некорректные дата или время.");
  const diff = Math.round((Date.parse(b.date + "T00:00:00Z") - Date.parse(todayKey() + "T00:00:00Z")) / 864e5);
  const day = cfg.schedule[new Date(b.date + "T00:00:00Z").getUTCDay()];
  if (!day || day.off) throw new HttpError(400, "В этот день мы не работаем.");
  const start = toMin(b.time), end = start + svc.duration;
  if (diff < 0 || diff >= BOOKING_DAYS) throw new HttpError(400, "На эту дату запись недоступна.");
  if (start % STEP || start < toMin(day.open) || end > toMin(day.close) || (day.breakStart && start < toMin(day.breakEnd) && end > toMin(day.breakStart))) throw new HttpError(400, "В это время мы не работаем.");
  const n = nowLocal();
  if (diff === 0 && start < n.getUTCHours() * 60 + n.getUTCMinutes() + LEAD) throw new HttpError(409, "Это время уже прошло. Выберите другое.");

  return withLock(b.masterId, async () => {
    const busy = await fetchBusy(b.masterId, b.date, 1); // всегда свежий запрос к календарю
    if (overlaps(busy[b.date], start, end)) { cache.at = 0; throw new HttpError(409, "Это время только что заняли. Выберите другое."); }
    const uid = crypto.randomUUID();
    const ics = [
      "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Boys Cut//Booking//RU", "BEGIN:VEVENT",
      `UID:${uid}`, `DTSTAMP:${icsUtc(Date.now())}`,
      `DTSTART:${icsUtc(localToUtcMs(b.date, start))}`, `DTEND:${icsUtc(localToUtcMs(b.date, end))}`,
      `SUMMARY:${icsText(`${svc.name} — ${name}`)}`,
      `DESCRIPTION:${icsText(`Мастер: ${master}\nТелефон: ${phone}\nЦена: ${svc.price} BYN${comment ? "\nКомментарий: " + comment : ""}\nЗапись с сайта`)}`,
      "END:VEVENT", "END:VCALENDAR",
    ].join("\r\n");
    const url = CALENDARS[b.masterId].replace(/\/?$/, "/") + uid + ".ics";
    const r = await dav("PUT", url, ics, { "Content-Type": "text/calendar; charset=utf-8", "If-None-Match": "*" }, AUTHS[b.masterId]);
    if (r.status >= 300) throw new Error(`CalDAV PUT ${r.status}`);
    cache.at = 0; // слот сразу пропадёт с сайта
    notifyTelegram(`✂️ Новая запись\n${svc.name} (${svc.price} BYN)\nМастер: ${master}\n${b.date} ${b.time}–${hm(end)}\nКлиент: ${name}, ${phone}${comment ? "\n" + comment : ""}`);
    return uid;
  });
}
const tg = async (method, payload) => {
  if (!E.TELEGRAM_BOT_TOKEN) return null;
  try {
    const r = await fetch(`https://api.telegram.org/bot${E.TELEGRAM_BOT_TOKEN}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const j = await r.json();
    if (!j.ok) console.error(`Telegram ${method}: ${j.error_code} ${j.description}`);
    return j;
  } catch (e) { console.error("Telegram:", e.message); return null; }
};
const notifyTelegram = (text) => Promise.all(ADMINS.map((id) => tg("sendMessage", { chat_id: id, text })));


// ---- Админка в Telegram ----
const state = new Map(); // chatId -> { step, id, ... }
const kb = (rows) => ({ inline_keyboard: rows });
const btn = (text, data) => ({ text, callback_data: data });
const esc = (t) => String(t).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]));
const say = (chat, text, markup) => tg("sendMessage", { chat_id: chat, text, parse_mode: "HTML", reply_markup: markup });
const MAIN = kb([[btn("💈 Услуги и цены", "s")], [btn("🕒 График работы", "w")], [btn("⭐ Отзывы и рейтинг", "r")], [btn("🏖 Отпуск мастера", "v")]]);
const home = (chat, note) => say(chat, (note ? note + "\n\n" : "") + "<b>Админка Boys Cut</b>\nЧто настроить?", MAIN);
const svcById = (id) => cfg.services.find((x) => x.id === id);

function showServices(chat) {
  const rows = cfg.services.map((x) => [btn(`${x.active ? "" : "🚫 "}${x.name} — ${x.price} BYN`, "s:" + x.id)]);
  rows.push([btn("➕ Добавить услугу", "sa")], [btn("⬅️ Меню", "m")]);
  return say(chat, "<b>Услуги и цены</b>\nВыберите услугу:", kb(rows));
}
function showService(chat, id) {
  const x = svcById(id);
  if (!x) return showServices(chat);
  return say(chat, `<b>${esc(x.name)}</b>\nЦена: ${x.price} BYN\nДлительность: ${x.duration} мин\nОписание: ${esc(x.desc || "—")}\nНа сайте: ${x.active ? "показывается" : "скрыта"}`, kb([
    [btn("💰 Цена", "sp:" + id), btn("⏱ Длительность", "sd:" + id)],
    [btn("✏️ Название", "sn:" + id), btn("📝 Описание", "sc:" + id)],
    [btn(x.active ? "🚫 Скрыть с сайта" : "👁 Показать на сайте", "sx:" + id)],
    [btn("🗑 Удалить", "sdel:" + id)],
    [btn("⬅️ К услугам", "s")],
  ]));
}
// ---- Отпуск мастера: в его календаре появляется событие на весь день «В отпуске до …» ----
const parseDay = (t) => {
  const m = t.trim().match(/^(\d{1,2})[.\/](\d{1,2})(?:[.\/](\d{2}|\d{4}))?$/);
  if (!m) return null;
  const now = todayKey();
  let year = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : +now.slice(0, 4);
  let key = `${year}-${pad(+m[2])}-${pad(+m[1])}`;
  if (!m[3] && key < now) key = `${year + 1}-${pad(+m[2])}-${pad(+m[1])}`;
  return new Date(key + "T00:00:00Z").toISOString().slice(0, 10) === key ? key : null;
};
const addYear = (k) => `${+k.slice(0, 4) + 1}${k.slice(4)}`;
const ruDate = (k) => `${k.slice(8, 10)}.${k.slice(5, 7)}.${k.slice(0, 4)}`;
const activeVacations = () => cfg.vacations.filter((v) => v.to >= todayKey()).sort((a, b) => a.from.localeCompare(b.from));

function showVacations(chat) {
  const list = activeVacations();
  const lines = Object.entries(MASTERS).map(([id, name]) => {
    const mine = list.filter((v) => v.master === id).map((v) => `${ruDate(v.from)} – ${ruDate(v.to)}`);
    return `${name}: ${mine.length ? mine.join("; ") : "отпуска нет"}`;
  });
  const rows = Object.entries(MASTERS).map(([id, name]) => [btn(`🏖 Отпуск: ${name}`, "vm:" + id)]);
  list.forEach((v) => rows.push([btn(`❌ Отменить: ${MASTERS[v.master]} ${v.from.slice(8)}.${v.from.slice(5, 7)}–${v.to.slice(8)}.${v.to.slice(5, 7)}`, "vx:" + v.id)]));
  rows.push([btn("⬅️ Меню", "m")]);
  return say(chat, "<b>Отпуск мастеров</b>\n" + lines.join("\n") + "\n\nВ календаре мастера появится событие «В отпуске», а запись на эти дни закроется. Сайт покажет у мастера пометку об отпуске.", kb(rows));
}
function vacationIcs(uid, from, to) {
  const d = (k) => k.replace(/-/g, "");
  const master = "";
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Boys Cut//Vacation//RU", "BEGIN:VEVENT", `UID:${uid}`, `DTSTAMP:${icsUtc(Date.now())}`,
    `DTSTART;VALUE=DATE:${d(from)}`, `DTEND;VALUE=DATE:${d(addDays(to, 1))}`, `SUMMARY:В отпуске до ${to.slice(8)}.${to.slice(5, 7)}`, "TRANSP:OPAQUE",
    "DESCRIPTION:Отпуск назначен в Telegram-боте. Запись на сайте закрыта.", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
}
async function createVacation(chat, master, from, to) {
  const span = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
  if (from < todayKey()) return say(chat, "Дата начала уже прошла. Введите дату не раньше сегодняшней.");
  if (to < from) return say(chat, "Дата окончания раньше даты начала. Введите дату окончания ещё раз.");
  if (span > 120) return say(chat, "Отпуск не может быть дольше 120 дней.");
  state.delete(chat);
  try {
    const busy = await fetchBusy(master, from, span);
    const booked = Object.keys(busy).filter((k) => busy[k].length).sort();
    const uid = crypto.randomUUID();
    const url = CALENDARS[master].replace(/\/?$/, "/") + uid + ".ics";
    const r = await dav("PUT", url, vacationIcs(uid, from, to), { "Content-Type": "text/calendar; charset=utf-8", "If-None-Match": "*" }, AUTHS[master]);
    if (r.status >= 300) throw new Error("PUT " + r.status);
    cfg.vacations.push({ id: "v" + Date.now().toString(36), master, from, to, url });
    saveConfig();
    const warn = booked.length ? `\n\n⚠️ В эти дни у мастера уже есть записи или события: ${booked.map(ruDate).join(", ")}. Клиентам нужно сообщить самостоятельно.` : "";
    return say(chat, `✅ ${MASTERS[master]} в отпуске: ${ruDate(from)} – ${ruDate(to)}. Запись на эти дни закрыта.${warn}`, kb([[btn("⬅️ К отпускам", "v")]]));
  } catch (e) {
    console.error("vacation:", e.message);
    return say(chat, "Не удалось создать отпуск в календаре. Проверьте связь с календарём и попробуйте ещё раз.", kb([[btn("⬅️ К отпускам", "v")]]));
  }
}
async function cancelVacation(chat, id) {
  const v = cfg.vacations.find((x) => x.id === id);
  if (v) {
    try { const r = await dav("DELETE", v.url, undefined, {}, AUTHS[v.master]); if (r.status >= 400 && r.status !== 404) throw new Error("DELETE " + r.status); }
    catch (e) { console.error("vacation:", e.message); return say(chat, "Не удалось удалить событие из календаря. Попробуйте ещё раз.", kb([[btn("⬅️ К отпускам", "v")]])); }
    cfg.vacations = cfg.vacations.filter((x) => x.id !== id); saveConfig();
  }
  return showVacations(chat);
}

function showReviews(chat) {
  const list = [...cfg.reviews].sort((a, b) => b.date.localeCompare(a.date));
  const shown = list.filter((r) => r.rating >= 4).slice(0, 6).length;
  const rows = list.slice(0, 12).map((r) => [btn(`${"★".repeat(r.rating)} ${r.name} · ${r.date}`.slice(0, 60), "rv:" + r.id)]);
  rows.push([btn("➕ Добавить отзыв", "ra")], [btn("✏️ Рейтинг и число оценок", "rr")], [btn("⬅️ Меню", "m")]);
  return say(chat, `<b>Отзывы и рейтинг</b>\nРейтинг на сайте: ${cfg.rating.value}${cfg.rating.count ? ` (${cfg.rating.count} оценок)` : ""}\nВсего отзывов: ${list.length}. На сайте показываются 6 последних с оценкой 4–5 (сейчас ${shown}).\n\nОтзывы и рейтинг сайт не читает с Яндекс Карт сам: переносите их сюда вручную, текст без изменений.`, kb(rows));
}
function showSchedule(chat) {
  const lines = [1, 2, 3, 4, 5, 6, 0].map((d) => { const x = cfg.schedule[d]; return `${DAY_NAMES[d]}: ${x.off ? "выходной" : `${x.open}–${x.close}${x.breakStart ? `, перерыв ${x.breakStart}–${x.breakEnd}` : ""}`}`; });
  const rows = [1, 2, 3, 4, 5, 6, 0].map((d) => [btn(DAY_NAMES[d], "w:" + d)]);
  rows.push([btn("📆 Изменить все дни сразу", "w:all")], [btn("⬅️ Меню", "m")]);
  return say(chat, "<b>График работы</b>\n" + lines.join("\n"), kb(rows));
}
function showDay(chat, d) {
  const x = d === "all" ? null : cfg.schedule[d];
  const rows = [[btn("🕒 Часы работы", "wh:" + d), btn("☕ Перерыв", "wb:" + d)]];
  if (x) rows.push([btn(x.off ? "✅ Сделать рабочим" : "🚫 Сделать выходным", "wo:" + d)]);
  rows.push([btn("⬅️ К графику", "w")]);
  return say(chat, d === "all" ? "<b>Все дни недели</b>\nИзменения применятся ко всем дням." : `<b>${DAY_NAMES[d]}</b>\n${x.off ? "Выходной" : `${x.open}–${x.close}${x.breakStart ? `, перерыв ${x.breakStart}–${x.breakEnd}` : ", без перерыва"}`}`, kb(rows));
}
const days = (d) => (d === "all" ? [0, 1, 2, 3, 4, 5, 6] : [+d]);
const ask = (chat, st, text) => { state.set(chat, st); return say(chat, text + "\n\n(отмена: /cancel)"); };

async function onCallback(q) {
  const chat = String(q.message.chat.id), [a, id] = q.data.split(/:(.*)/s);
  tg("answerCallbackQuery", { callback_query_id: q.id });
  state.delete(chat);
  const x = svcById(id);
  switch (a) {
    case "m": return home(chat);
    case "s": return id ? showService(chat, id) : showServices(chat);
    case "sa": return ask(chat, { step: "add_name" }, "Название новой услуги?");
    case "sp": return ask(chat, { step: "price", id }, `Новая цена для «${x?.name}» в BYN (сейчас ${x?.price}):`);
    case "sd": return ask(chat, { step: "duration", id }, `Длительность «${x?.name}» в минутах (сейчас ${x?.duration}), кратно 15:`);
    case "sn": return ask(chat, { step: "name", id }, "Новое название:");
    case "sc": return ask(chat, { step: "desc", id }, "Новое описание (или «-», чтобы убрать):");
    case "sx": if (x) { x.active = !x.active; saveConfig(); } return showService(chat, id);
    case "sdel": return say(chat, `Удалить «${esc(x?.name)}»? Уже созданные записи в календаре останутся.`, kb([[btn("Да, удалить", "sdel!:" + id)], [btn("Отмена", "s:" + id)]]));
    case "sdel!": cfg.services = cfg.services.filter((y) => y.id !== id); saveConfig(); return showServices(chat);
    case "v": return showVacations(chat);
    case "vm": return ask(chat, { step: "vac_from", master: id }, `Отпуск: ${MASTERS[id]}. С какой даты? Например 24.12 или 24.12.2026`);
    case "vx": return cancelVacation(chat, id);
    case "r": return showReviews(chat);
    case "rr": return ask(chat, { step: "rating" }, "Рейтинг с Яндекс Карт, например 4.7 (можно через пробел число оценок: 4.7 9):");
    case "ra": return ask(chat, { step: "rev_name" }, "Имя автора отзыва (как на Яндекс Картах):");
    case "rv": { const r = cfg.reviews.find((y) => y.id === id); if (!r) return showReviews(chat); return say(chat, `<b>${esc(r.name)}</b> · ${"★".repeat(r.rating)} · ${r.date}\n${esc(r.text)}`, kb([[btn("🗑 Удалить", "rdel:" + id)], [btn("⬅️ К отзывам", "r")]])); }
    case "rdel": cfg.reviews = cfg.reviews.filter((y) => y.id !== id); saveConfig(); return showReviews(chat);
    case "w": return id ? showDay(chat, id) : showSchedule(chat);
    case "wh": return ask(chat, { step: "hours", id }, "Часы работы в формате 10:00-20:00");
    case "wb": return ask(chat, { step: "break", id }, "Перерыв в формате 13:00-14:00 или слово «нет», чтобы убрать");
    case "wo": { const y = cfg.schedule[id]; y.off = !y.off; saveConfig(); return showDay(chat, id); }
  }
}

const TIME = /^([01]?\d|2[0-3]):([0-5]\d)$/;
const normT = (t) => { const m = t.match(TIME); return m ? `${pad(+m[1])}:${m[2]}` : null; };
const range = (t) => { const p = t.split(/\s*[-–—]\s*/); const a = p[0] && normT(p[0].trim()), b = p[1] && normT(p[1].trim()); return p.length === 2 && a && b && toMin(a) < toMin(b) ? [a, b] : null; };

async function onText(chat, text) {
  const st = state.get(chat);
  if (!st) return home(chat);
  const x = st.id && svcById(st.id);
  const num = +text.replace(",", ".");
  switch (st.step) {
    case "add_name":
      if (text.length < 2 || text.length > 60) return say(chat, "Название должно быть от 2 до 60 символов. Попробуйте ещё раз.");
      return ask(chat, { step: "add_price", name: text }, "Цена в BYN?");
    case "add_price":
      if (!(num > 0 && num <= 1000)) return say(chat, "Введите цену числом, например 35.");
      return ask(chat, { step: "add_duration", name: st.name, price: num }, "Длительность в минутах (кратно 15), например 45:");
    case "add_duration":
      if (!(Number.isInteger(num) && num >= 15 && num <= 300 && num % 15 === 0)) return say(chat, "Введите минуты, кратно 15: 15, 30, 45, 60…");
      return ask(chat, { step: "add_desc", name: st.name, price: st.price, duration: num }, "Короткое описание (или «-», чтобы без описания):");
    case "add_desc": {
      const svc = { id: "s" + Date.now().toString(36), name: st.name, desc: text === "-" ? "" : text.slice(0, 200), price: st.price, duration: st.duration, icon: "scissors", active: true };
      cfg.services.push(svc); saveConfig(); state.delete(chat);
      return say(chat, `✅ Услуга добавлена: ${esc(svc.name)} — ${svc.price} BYN, ${svc.duration} мин. Она уже на сайте.`, kb([[btn("⬅️ К услугам", "s")]]));
    }
    case "vac_from": {
      const d = parseDay(text);
      if (!d) return say(chat, "Не понял дату. Формат: 24.12 или 24.12.2026.");
      if (d < todayKey()) return say(chat, "Эта дата уже прошла. Введите дату не раньше сегодняшней.");
      return ask(chat, { step: "vac_to", master: st.master, from: d }, `Начало: ${ruDate(d)}. По какую дату включительно (последний день отпуска)?`);
    }
    case "vac_to": {
      const d = parseDay(text);
      if (!d) return say(chat, "Не понял дату. Формат: 05.01 или 05.01.2027.");
      return createVacation(chat, st.master, st.from, d <= st.from && !/\d{4}/.test(text) && d < st.from ? addYear(d) : d);
    }
    case "rating": {
      const m = text.replace(",", ".").match(/^([1-5](?:\.\d)?)(?:\s+(\d{1,5}))?$/);
      if (!m) return say(chat, "Формат: 4.7 или 4.7 9 (рейтинг и число оценок).");
      cfg.rating = { value: +m[1], count: m[2] ? +m[2] : cfg.rating.count }; saveConfig(); state.delete(chat);
      return say(chat, "✅ Рейтинг обновлён.", kb([[btn("⬅️ К отзывам", "r")]]));
    }
    case "rev_name": if (text.length < 2 || text.length > 60) return say(chat, "От 2 до 60 символов."); return ask(chat, { step: "rev_stars", name: text }, "Оценка от 1 до 5:");
    case "rev_stars": if (!(Number.isInteger(num) && num >= 1 && num <= 5)) return say(chat, "Введите число от 1 до 5."); return ask(chat, { step: "rev_text", name: st.name, stars: num }, "Текст отзыва (как на Яндекс Картах, без изменений):");
    case "rev_text": {
      if (text.length < 3 || text.length > 1000) return say(chat, "От 3 до 1000 символов.");
      cfg.reviews.push({ id: "r" + Date.now().toString(36), name: st.name, rating: st.stars, date: todayKey(), text }); saveConfig(); state.delete(chat);
      return say(chat, st.stars >= 4 ? "✅ Отзыв добавлен, он уже на сайте." : "Отзыв сохранён, но на сайте показываются только отзывы с оценкой 4–5.", kb([[btn("⬅️ К отзывам", "r")]]));
    }
    case "price": if (!(num > 0 && num <= 1000)) return say(chat, "Введите цену числом, например 35."); x.price = num; break;
    case "duration": if (!(Number.isInteger(num) && num >= 15 && num <= 300 && num % 15 === 0)) return say(chat, "Введите минуты, кратно 15."); x.duration = num; break;
    case "name": if (text.length < 2 || text.length > 60) return say(chat, "От 2 до 60 символов."); x.name = text; break;
    case "desc": x.desc = text === "-" ? "" : text.slice(0, 200); break;
    case "hours": { const r = range(text); if (!r) return say(chat, "Формат: 10:00-20:00 (начало раньше конца)."); for (const d of days(st.id)) { const y = cfg.schedule[d]; y.open = r[0]; y.close = r[1]; y.off = false; if (y.breakStart && (toMin(y.breakStart) < toMin(r[0]) || toMin(y.breakEnd) > toMin(r[1]))) y.breakStart = y.breakEnd = null; } saveConfig(); state.delete(chat); return say(chat, "✅ Часы работы обновлены.", kb([[btn("⬅️ К графику", "w")]])); }
    case "break": {
      const none = /^(нет|no|-)$/i.test(text), r = none ? null : range(text);
      if (!none && !r) return say(chat, "Формат: 13:00-14:00 или «нет».");
      for (const d of days(st.id)) { const y = cfg.schedule[d]; if (r && (toMin(r[0]) < toMin(y.open) || toMin(r[1]) > toMin(y.close))) return say(chat, `Перерыв должен быть внутри рабочих часов (${DAY_NAMES[d]}: ${y.open}–${y.close}).`); }
      for (const d of days(st.id)) { const y = cfg.schedule[d]; y.breakStart = r ? r[0] : null; y.breakEnd = r ? r[1] : null; }
      saveConfig(); state.delete(chat); return say(chat, "✅ Перерыв обновлён.", kb([[btn("⬅️ К графику", "w")]]));
    }
  }
  saveConfig(); state.delete(chat);
  return say(chat, "✅ Сохранено. Изменения уже на сайте.", kb([[btn("⬅️ К услуге", "s:" + st.id)]]));
}

async function pollBot() {
  if (!E.TELEGRAM_BOT_TOKEN) return console.log("Telegram не настроен: админка выключена");
  await tg("deleteWebhook", {});
  let offset = 0;
  for (;;) {
    const r = await tg("getUpdates", { offset, timeout: 25, allowed_updates: ["message", "callback_query"] });
    if (!r?.ok) { await new Promise((ok) => setTimeout(ok, 5000)); continue; }
    for (const u of r.result) {
      offset = u.update_id + 1;
      try {
        const from = u.message?.from?.id ?? u.callback_query?.from?.id;
        if (!ADMINS.includes(String(from))) continue; // чужим не отвечаем
        if (u.callback_query) await onCallback(u.callback_query);
        else if (u.message?.text) {
          const chat = String(u.message.chat.id), t = u.message.text.trim();
          if (/^\/(start|admin|menu)/.test(t) || /^\/cancel/.test(t)) { state.delete(chat); await home(chat); }
          else await onText(chat, t);
        }
      } catch (e) { console.error("bot:", e); }
    }
  }
}

// ---- HTTP ----
const hits = new Map();
const limited = (ip) => { const t = Date.now(), a = (hits.get(ip) || []).filter((x) => t - x < 60000); a.push(t); hits.set(ip, a); return a.length > 20; };
const send = (res, code, obj) => {
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", "Access-Control-Allow-Origin": ORIGIN, "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Methods": "GET,POST,OPTIONS", "Cache-Control": "no-store" });
  res.end(JSON.stringify(obj));
};
const readBody = (req) => new Promise((ok, no) => { let s = ""; req.on("data", (c) => { s += c; if (s.length > 10000) { no(new HttpError(413, "Слишком большой запрос.")); req.destroy(); } }); req.on("end", () => ok(s)); });

async function listCalendars() {
  const who = process.argv.includes("yuri") ? "yuri" : "nikita";
  const login = who === "yuri" ? LOGIN_YURI : LOGIN;
  const r = await dav("PROPFIND", `https://caldav.yandex.ru/calendars/${login}/`, `<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:displayname/></d:prop></d:propfind>`, { Depth: "1" }, AUTHS[who]);
  console.log("HTTP", r.status);
  for (const m of r.text.matchAll(/<(?:\w+:)?href>([^<]+)<\/(?:\w+:)?href>[\s\S]*?<(?:\w+:)?displayname>([^<]*)</g)) console.log(m[2] || "(без имени)", "→", "https://caldav.yandex.ru" + m[1]);
}

if (process.argv.includes("--list")) {
  listCalendars().catch((e) => console.error(e));
} else {
  http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://x");
      if (req.method === "OPTIONS") return send(res, 204, {});
      const ip = req.headers["x-forwarded-for"]?.split(",")[0].trim() || req.socket.remoteAddress;
      if (req.method === "GET" && url.pathname === "/api/availability") {
        const days = Math.min(Math.max(+url.searchParams.get("days") || BOOKING_DAYS, 1), 31);
        return send(res, 200, { ok: true, busy: await availability(days), calendar: "Яндекс Календарь" });
      }
      if (req.method === "GET" && url.pathname === "/api/config") return send(res, 200, { ok: true, ...publicConfig() });
      if (req.method === "POST" && url.pathname === "/api/booking") {
        // ограничение только на отправку заявок; чтение расписания и настроек не ограничиваем
        if (limited(ip)) return send(res, 429, { ok: false, error: "Слишком много запросов. Подождите минуту." });
        const b = JSON.parse((await readBody(req)) || "{}");
        if (b.company) return send(res, 200, { ok: true, id: "ok" }); // ловушка для ботов
        return send(res, 200, { ok: true, id: await createBooking(b) });
      }
      send(res, 404, { ok: false, error: "Не найдено" });
    } catch (e) {
      if (e instanceof HttpError) return send(res, e.code, { ok: false, error: e.message });
      console.error(e);
      send(res, 500, { ok: false, error: "Не удалось связаться с календарём. Попробуйте позже." });
    }
  }).listen(PORT, () => {
    console.log("Boys Cut API на порту", PORT);
    const short = (u) => (u || "не задан").replace(/^https:\/\/caldav\.yandex\.ru\/calendars\//, "");
    console.log(`Никита: ${LOGIN} -> ${short(CALENDARS.nikita)}`);
    console.log(`Юрий:   ${LOGIN_YURI} -> ${short(CALENDARS.yuri)}`);
  });
  pollBot();
}
