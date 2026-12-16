/* Primearch — просмотр ответов тренеров. Страница для команды, без ссылок с сайта. */
(function () {
  "use strict";
  const CFG = window.PRIMEARCH_CONFIG || {};
  const KEY_STORE = "primearch-results:src";
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const url = (p) => new URL(p, document.baseURI).href;

  let T = {}, C = null, LIST = null, NAMES = {};
  let ALL = [];          // все загруженные ответы
  let latestOnly = true;
  let current = null;    // выбранная дисциплина

  const t = (k) => k.split(".").reduce((o, x) => (o == null ? o : o[x]), T) ?? k;
  const tl = (ns, v) => (v == null || v === "" ? "—" : t(ns + "." + v));

  async function boot() {
    [T, C, LIST] = await Promise.all(["i18n/ru.json", "data/common.json", "data/disciplines.json"].map((p) => fetch(url(p)).then((r) => r.json())));
    const ids = LIST.groups.flatMap((g) => g.items).concat([LIST.other]);
    const ds = await Promise.all(ids.map((id) => fetch(url("data/" + id + ".json")).then((r) => r.json())));
    ds.forEach((d) => (NAMES[d.id] = (d.name && d.name.ru) || d.id));

    try {
      const saved = JSON.parse(localStorage.getItem(KEY_STORE) || "{}");
      $("r-url").value = saved.url || CFG.endpoint || "";
      $("r-key").value = saved.key || "";
    } catch (e) { $("r-url").value = CFG.endpoint || ""; }

    $("r-load").addEventListener("click", loadRemote);
    $("r-file").addEventListener("change", loadFiles);
    $("r-out").addEventListener("click", onClick);
    $("r-out").addEventListener("change", (e) => {
      if (e.target.id === "r-latest") { latestOnly = e.target.checked; render(); }
    });
    window.__primearchShow = (arr) => { ALL = arr; render(); }; // для проверки
  }

  function status(msg, err) {
    $("r-status").textContent = msg;
    $("r-status").className = "hint" + (err ? " err" : "");
  }

  async function loadRemote() {
    const u = $("r-url").value.trim();
    const k = $("r-key").value.trim();
    if (!u || !k) return status("Нужны URL приёмника и ключ выгрузки.", true);
    if ($("r-remember").checked) localStorage.setItem(KEY_STORE, JSON.stringify({ url: u, key: k }));
    else localStorage.removeItem(KEY_STORE);
    status("Загружаю…");
    try {
      const r = await fetch(u + (u.includes("?") ? "&" : "?") + "key=" + encodeURIComponent(k), { credentials: "omit" });
      const data = await r.json();
      if (!Array.isArray(data)) return status("Приёмник ответил, но не отдал список. Проверьте EXPORT_KEY в свойствах скрипта.", true);
      ALL = data;
      status("Загружено ответов: " + data.length + " (" + new Date().toLocaleString("ru") + ")");
      render();
    } catch (e) {
      status("Не удалось загрузить: " + e.message, true);
    }
  }

  async function loadFiles(e) {
    const out = [];
    for (const f of e.target.files) {
      try {
        const d = JSON.parse(await f.text());
        (Array.isArray(d) ? d : [d]).forEach((x) => x && x.discipline && out.push(x));
      } catch (err) { /* пропускаем битый файл */ }
    }
    const seen = new Set(ALL.map((d) => d.responseId + ":" + d.version));
    out.forEach((d) => { if (!seen.has(d.responseId + ":" + d.version)) ALL.push(d); });
    status("Из файлов добавлено: " + out.length + ". Всего: " + ALL.length);
    render();
  }

  function visible() {
    if (!latestOnly) return ALL.slice();
    const best = {};
    ALL.forEach((d) => { const b = best[d.responseId]; if (!b || (d.version || 1) > (b.version || 1)) best[d.responseId] = d; });
    return Object.values(best);
  }
  const discName = (d) => (d.discipline === LIST.other && d.disciplineName ? NAMES[d.discipline] + ": " + d.disciplineName : NAMES[d.discipline] || d.discipline);
  const who = (d, i) => {
    const c = d.coach || {};
    return (c.name || "Тренер " + (i + 1)) + (d.version > 1 ? " · v" + d.version : "");
  };

  function render() {
    const rows = visible();
    if (!ALL.length) { $("r-out").innerHTML = ""; return; }
    const by = {};
    rows.forEach((d) => (by[d.discipline] = by[d.discipline] || []).push(d));
    const order = LIST.groups.flatMap((g) => g.items).concat([LIST.other]).filter((id) => by[id]);
    Object.keys(by).forEach((id) => { if (!order.includes(id)) order.push(id); });
    if (!current || !by[current]) current = order[0];

    $("r-out").innerHTML = `
      <div class="r-bar">
        <label class="check" style="margin:0"><input type="checkbox" id="r-latest"${latestOnly ? " checked" : ""}><span>Только последняя версия от каждого тренера</span></label>
      </div>
      <nav class="r-tabs">${order.map((id) => `<button type="button" class="r-tab${id === current ? " on" : ""}" data-disc="${esc(id)}">${esc(NAMES[id] || id)}<b>${by[id].length}</b></button>`).join("")}</nav>
      ${current ? renderDisc(by[current]) : ""}
      <div class="foot-actions"><button type="button" class="btn-link" data-act="dl">Скачать эти ответы (JSON)</button>
      <button type="button" class="btn-link" data-act="dl-all">Скачать все (JSON)</button></div>`;
  }

  function renderDisc(list) {
    return [coaches(list), qualities(list), exercises(list), tech(list), texts(list)].join("");
  }
  const sec = (title, body) => `<section class="sec"><h2>${esc(title)}</h2>${body}</section>`;

  function coaches(list) {
    return sec("Тренеры (" + list.length + ")", `<div class="r-scroll"><table class="r-table">
      <tr><th>Кто</th><th>Стиль</th><th>Уровень атлетов</th><th>Возраст</th><th>Формат</th><th>Учёт сейчас</th><th>Отправлено</th></tr>
      ${list.map((d, i) => {
        const c = d.coach || {};
        return `<tr><td><b>${esc(who(d, i))}</b>${c.contact ? "<br>" + esc(c.contact) : ""}${d.disciplineName ? "<br><small>" + esc(discName(d)) + "</small>" : ""}</td>
          <td>${esc(c.style)}</td><td>${esc((c.athleteLevels || []).map((v) => tl("enums.level", v)).join(", "))}</td>
          <td>${esc(c.athleteAge)}</td><td>${esc((c.format || []).map((v) => tl("enums.format", v)).join(", "))}</td>
          <td>${esc((c.currentTracking || "").split(/,\s*/).map((v) => (t("enums.tracking." + v) !== "enums.tracking." + v ? t("enums.tracking." + v) : v)).join(", "))}</td>
          <td class="r-num">${d.submittedAt ? esc(new Date(d.submittedAt).toLocaleDateString("ru")) : ""}</td></tr>`;
      }).join("")}</table></div>`);
  }

  function qualities(list) {
    const rows = C.qualities.map((k) => {
      const v = list.map((d) => d.qualities && d.qualities[k]).filter((x) => typeof x === "number");
      const avg = v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
      return { name: t("enums.quality." + k), avg, n: v.length, all: v };
    });
    list.forEach((d) => ((d.qualities && d.qualities.custom) || []).forEach((c) => rows.push({ name: c.name + " (своё)", avg: c.score, n: 1, all: [c.score] })));
    rows.sort((a, b) => (b.avg ?? -1) - (a.avg ?? -1));
    return sec("Качества: средняя важность 0–3", `<table class="r-table">
      <tr><th>Качество</th><th style="width:40%"></th><th class="r-num">Среднее</th><th class="r-num">Оценки</th></tr>
      ${rows.map((r) => `<tr><td>${esc(r.name)}</td><td><div class="r-meter"><i style="width:${r.avg == null ? 0 : (r.avg / 3) * 100}%"></i></div></td>
        <td class="r-num">${r.avg == null ? "—" : r.avg.toFixed(1)}</td><td class="r-num">${esc(r.all.join(" "))}</td></tr>`).join("")}
    </table>`);
  }

  function exercises(list) {
    const map = new Map();
    list.forEach((d, i) => (d.exercises || []).forEach((e) => {
      const key = e.status === "added" ? "added:" + (e.name || "").toLowerCase().trim() : e.id;
      if (!map.has(key)) map.set(key, { name: e.name, added: e.status === "added", items: [] });
      map.get(key).items.push({ d, i, e });
    }));
    const groups = [...map.values()].sort((a, b) => (a.added - b.added) || (b.items.length - a.items.length));
    const cnt = (g, f) => g.items.filter(f).length;
    return sec("Упражнения", `<p class="hint">«Подходит» — тренер нажал кнопку; «не трогал» — оставил как есть без отметки. Нажмите на упражнение, чтобы увидеть ответы каждого тренера.</p>
      ${groups.map((g) => `<details class="r-ex"><summary><div class="r-ex-head"><b>${esc(g.name)}${g.added ? " <small>(добавили тренеры)</small>" : ""}</b>
        <span class="r-pills">
          ${g.added ? `<span class="badge b-added">добавили: ${g.items.length}</span>` : `
          <span class="badge b-kept">подходит: ${cnt(g, (x) => x.e.status === "kept" && x.e.reviewed)}</span>
          <span class="badge b-edited">изменено: ${cnt(g, (x) => x.e.status === "edited")}</span>
          <span class="badge b-removed">убрано: ${cnt(g, (x) => x.e.status === "removed")}</span>
          <span class="badge">не трогал: ${cnt(g, (x) => x.e.status === "kept" && !x.e.reviewed)}</span>`}
        </span></div></summary>
        ${g.items.map(({ d, i, e }) => exCoach(d, i, e)).join("")}
      </details>`).join("")}`);
  }

  function exCoach(d, i, e) {
    const units = Object.keys(e.units || {}).map((k) => t("enums.unit." + e.units[k])).join(", ");
    const rows = e.status === "removed"
      ? [["Почему убрал", e.comment || "—"]]
      : [
          ["Записывает", tl("enums.record", e.record) + (units ? " (" + units + ")" : "") + (e.bilateral ? ", Л и П отдельно" : "")],
          ["Это", tl("enums.kind", e.kind) + " · " + tl("enums.better", e.better)],
          ["Результат", e.resultMetric], ["Нагрузка", e.loadMetric],
          ["Тест", e.test ? (e.test.protocol || "") + (e.test.everyWeeks ? " — раз в " + e.test.everyWeeks + " нед." : "") : ""],
          ["Объём в неделю", e.loadCorridor], ["Перегрузка", e.overloadSign],
          ["Кто вводит", tl("enums.enteredBy", e.enteredBy)], ["Комментарий", e.comment]
        ].filter((r) => r[1] && r[1] !== "—");
    const st = e.status === "kept" && !e.reviewed ? "не трогал" : t("exercises.badge." + e.status);
    return `<div class="r-coach"><span class="who">${esc(who(d, i))}</span> · <small>${esc(st)}</small>
      <dl>${rows.map((r) => `<dt>${esc(r[0])}</dt><dd>${esc(r[1])}</dd>`).join("")}</dl></div>`;
  }

  function tech(list) {
    const items = [];
    list.forEach((d, i) => (d.technicalActions || []).forEach((a) => items.push({ d, i, a })));
    return sec("Технические действия", items.length ? `<div class="r-scroll"><table class="r-table">
      <tr><th>Действие</th><th>Тренер</th><th>Попытки и успешные</th><th>Как считает</th></tr>
      ${items.map(({ d, i, a }) => `<tr><td>${esc(a.name)}</td><td>${esc(who(d, i))}</td><td>${a.attemptsAndSuccess ? "да" : "—"}</td><td>${esc(tl("enums.techHow", a.how))}</td></tr>`).join("")}
    </table></div>` : `<p class="r-empty">Нет ответов.</p>`);
  }

  function texts(list) {
    const qs = [
      ["Структура соревнования и тренировки", (d) => d.structure],
      ["Что тренер хочет видеть об атлете", (d) => d.coachView && d.coachView.athlete],
      ["Что тренер хочет видеть о группе", (d) => d.coachView && d.coachView.group],
      ["Что атлет введёт за 30 секунд", (d) => d.athleteInput30s],
      ["Риски и перегрузки", (d) => d.risks],
      ["Комментарий: что лишнее, что упустили", (d) => d.comment]
    ];
    return sec("Ответы текстом", qs.map(([q, f]) => {
      const ans = list.map((d, i) => ({ d, i, v: f(d) })).filter((x) => x.v);
      return `<div class="r-q"><h4>${esc(q)}</h4>${ans.length ? ans.map((x) => `<div class="r-ans"><span class="who">${esc(who(x.d, x.i))}</span>${esc(x.v)}</div>`).join("") : `<p class="r-empty">Нет ответов.</p>`}</div>`;
    }).join(""));
  }

  function onClick(e) {
    const tab = e.target.closest("[data-disc]");
    if (tab) { current = tab.dataset.disc; render(); return; }
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const data = b.dataset.act === "dl" ? visible().filter((d) => d.discipline === current) : visible();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "primearch-answers-" + (b.dataset.act === "dl" ? current : "all") + "-" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  boot();
})();
