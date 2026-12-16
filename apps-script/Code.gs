/**
 * Primearch — приёмник ответов опроса тренеров.
 * Google Apps Script, привязанный к Google-таблице (Расширения → Apps Script).
 *
 * Листы создаются сами:
 *   responses — одна строка на отправку (полный JSON в последних столбцах);
 *   exercises — одна строка на упражнение, чтобы удобно читать глазами и фильтровать.
 *
 * Выгрузка всех ответов в JSON:  <URL веб-приложения>?key=<EXPORT_KEY>
 *   &latest=1  — только последняя версия каждого ответа
 *   &discipline=boxing — только одна дисциплина
 * EXPORT_KEY задаётся в Настройки проекта → Свойства скрипта.
 *
 * Уведомления: свойство NOTIFY_EMAIL = ваша почта → письмо на каждый новый ответ.
 */

// ID таблицы — часть её адреса: docs.google.com/spreadsheets/d/<ID>/edit.
// Можно оставить пустым, если скрипт создан из самой таблицы (Расширения → Apps Script).
const SHEET_ID = "";

const RESP_SHEET = "responses";
const EX_SHEET = "exercises";
const CHUNK = 45000; // в ячейке Google Sheets максимум 50 000 символов
const MAX_BODY = 300000;

const RESP_HEADERS = [
  "receivedAt", "submittedAt", "responseId", "version", "discipline", "disciplineName",
  "name", "contact", "style", "athleteLevels", "athleteAge", "format", "currentTracking",
  "kept", "edited", "removed", "added", "json", "json_2", "json_3", "json_4", "json_5", "json_6"
];
const EX_HEADERS = [
  "receivedAt", "responseId", "version", "discipline", "exerciseId", "status", "reviewed", "name",
  "record", "units", "kind", "better", "resultMetric", "loadMetric", "testProtocol", "testEveryWeeks",
  "loadCorridor", "overloadSign", "enteredBy", "bilateral", "comment"
];

function doPost(e) {
  try {
    const body = (e && e.postData && e.postData.contents) || "";
    if (!body || body.length > MAX_BODY) return out_({ ok: false, error: "bad_size" });
    const d = JSON.parse(body);
    if (d._hp) return out_({ ok: true }); // бот заполнил скрытое поле — молча игнорируем
    if (d.schemaVersion !== 1 || !d.discipline || !d.responseId || !Array.isArray(d.exercises)) {
      return out_({ ok: false, error: "bad_payload" });
    }
    if (d.consent !== true) return out_({ ok: false, error: "no_consent" });

    const now = new Date();
    const json = JSON.stringify(d);
    const parts = [];
    for (let i = 0; i < json.length; i += CHUNK) parts.push(json.slice(i, i + CHUNK));
    if (parts.length > 6) return out_({ ok: false, error: "too_large" });
    while (parts.length < 6) parts.push("");

    const c = d.coach || {};
    const count = (s) => d.exercises.filter((x) => x.status === s).length;
    const row = [
      now, d.submittedAt || "", d.responseId, d.version || 1, d.discipline, d.disciplineName || "",
      c.name || "", c.contact || "", c.style || "", (c.athleteLevels || []).join(", "), c.athleteAge || "",
      (c.format || []).join(", "), c.currentTracking || "",
      count("kept"), count("edited"), count("removed"), count("added")
    ].map(safe_).concat(parts);

    const exRows = d.exercises.map((x) => [
      now, d.responseId, d.version || 1, d.discipline, x.id, x.status, x.reviewed, x.name,
      x.record, JSON.stringify(x.units || {}), x.kind, x.better, x.resultMetric, x.loadMetric,
      x.test ? x.test.protocol : "", x.test ? x.test.everyWeeks : "",
      x.loadCorridor, x.overloadSign, x.enteredBy, !!x.bilateral, x.comment
    ].map(safe_));

    const lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      sheet_(RESP_SHEET, RESP_HEADERS).appendRow(row);
      if (exRows.length) {
        const sh = sheet_(EX_SHEET, EX_HEADERS);
        sh.getRange(sh.getLastRow() + 1, 1, exRows.length, EX_HEADERS.length).setValues(exRows);
      }
    } finally {
      lock.releaseLock();
    }
    notify_(d, count);
    return out_({ ok: true, responseId: d.responseId, version: d.version || 1 });
  } catch (err) {
    return out_({ ok: false, error: String(err) });
  }
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  const key = PropertiesService.getScriptProperties().getProperty("EXPORT_KEY");
  if (!key || p.key !== key) return out_({ ok: true, service: "primearch-coach-survey" });

  const sh = ss_().getSheetByName(RESP_SHEET);
  if (!sh || sh.getLastRow() < 2) return out_([]);
  const values = sh.getRange(2, 1, sh.getLastRow() - 1, RESP_HEADERS.length).getValues();
  const first = RESP_HEADERS.indexOf("json");
  let all = values.map((r) => {
    try { return JSON.parse(r.slice(first).join("")); } catch (x) { return null; }
  }).filter(Boolean);
  if (p.discipline) all = all.filter((d) => d.discipline === p.discipline);
  if (p.latest) {
    const best = {};
    all.forEach((d) => { if (!best[d.responseId] || (d.version || 1) > (best[d.responseId].version || 1)) best[d.responseId] = d; });
    all = Object.keys(best).map((k) => best[k]);
  }
  return out_(all);
}

function notify_(d, count) {
  const to = PropertiesService.getScriptProperties().getProperty("NOTIFY_EMAIL");
  if (!to) return;
  try {
    const c = d.coach || {};
    const who = [c.name, c.contact].filter(Boolean).join(", ") || "без имени";
    MailApp.sendEmail(to,
      "Primearch: новый ответ — " + (d.disciplineName || d.discipline) + " (v" + (d.version || 1) + ")",
      "Тренер: " + who + "\nДисциплина: " + d.discipline + (d.disciplineName ? " / " + d.disciplineName : "") +
      "\nУпражнения: подходит " + count("kept") + ", изменено " + count("edited") + ", убрано " + count("removed") + ", своих " + count("added") +
      "\n\nВсе ответы — в таблице: " + ss_().getUrl());
  } catch (e) { /* письмо не обязательно */ }
}

function ss_() {
  return SHEET_ID ? SpreadsheetApp.openById(SHEET_ID) : SpreadsheetApp.getActive();
}

function sheet_(name, headers) {
  const ss = ss_();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight("bold");
    sh.setFrozenRows(1);
  }
  return sh;
}

// Защита от формул: текст, начинающийся с = + - @, Sheets иначе выполнит как формулу.
function safe_(v) {
  if (typeof v === "string" && /^[=+\-@]/.test(v)) return "'" + v;
  return v == null ? "" : v;
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Запустите один раз вручную из редактора, чтобы выдать доступ и создать листы. */
function setup() {
  sheet_(RESP_SHEET, RESP_HEADERS);
  sheet_(EX_SHEET, EX_HEADERS);
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty("EXPORT_KEY")) {
    props.setProperty("EXPORT_KEY", Utilities.getUuid().replace(/-/g, "") + Utilities.getUuid().replace(/-/g, ""));
  }
  // Ключ выгрузки виден в «Настройки проекта → Свойства скрипта → EXPORT_KEY».
}
