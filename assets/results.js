/* просмотр ответов тренеров. Страница для команды, без ссылок с сайта. */
(function () {
  "use strict";
  const CFG = window.SURVEY_CONFIG || {};
  const KEY_STORE = "coach-survey-results:src";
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
    window.__surveyShow = (arr) => { ALL = arr; render(); }; // для проверки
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
    return (c.name || "Тренер " + (i + 1)) + (c.instagram ? " @" + c.instagram : "") + (d.version > 1 ? " · v" + d.version : "");
  };
  const ig = (h) => (h ? `<a href="https://www.instagram.com/${encodeURIComponent(h)}/" target="_blank" rel="noopener noreferrer">@${esc(h)}</a>` : "");
  const list_ = (ns, arr) => (arr || []).map((v) => tl(ns, v)).join(", ");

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
    return [coaches(list), exercises(list), tracking(list), coachAthlete(list)].join("");
  }
  const sec = (title, body) => `<section class="sec"><h2>${esc(title)}</h2>${body}</section>`;

  function coaches(list) {
    return sec("Тренеры (" + list.length + ")", `<div class="r-scroll"><table class="r-table">
      <tr><th>Тренер</th><th>Instagram</th><th>Атлеты</th><th>Сколько</th><th>Формат</th><th>Отправлено</th></tr>
      ${list.map((d, i) => {
        const c = d.coach || {}, a = d.coachAthlete || {};
        return `<tr><td><b>${esc(c.name || "Тренер " + (i + 1))}</b>${d.version > 1 ? " <small>v" + d.version + "</small>" : ""}${d.disciplineName ? "<br><small>" + esc(discName(d)) + "</small>" : ""}</td>
          <td>${ig(c.instagram)}</td>
          <td>${esc(list_("enums.level", a.athleteLevels))}${a.athleteAge ? "<br><small>" + esc(a.athleteAge) + "</small>" : ""}</td>
          <td>${esc(a.athletesCount || "")}${a.sessionsPerWeek ? "<br><small>" + esc(a.sessionsPerWeek) + " трен./нед.</small>" : ""}</td>
          <td>${esc(list_("enums.format", a.format))}</td>
          <td class="r-num">${d.submittedAt ? esc(new Date(d.submittedAt).toLocaleDateString("ru")) : ""}</td></tr>`;
      }).join("")}</table></div>`);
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
          ["Важность", e.priority ? tl("enums.priority", e.priority) : ""],
          ["Записывает", tl("enums.record", e.record) + (units ? " (" + units + ")" : "") + (e.bilateral ? ", Л и П отдельно" : "")],
          ["Ещё записывать", list_("enums.extras", e.extras)],
          ["Это", tl("enums.kind", e.kind) + " · " + tl("enums.better", e.better)],
          ["Результат", e.resultMetric], ["Нагрузка", e.loadMetric],
          ["Тест", e.test ? (e.test.protocol || "") + (e.test.everyWeeks ? " — раз в " + e.test.everyWeeks + " нед." : "") : ""],
          ["Объём в неделю", e.loadCorridor], ["Перегрузка", e.overloadSign],
          ["Как часто", e.frequency ? tl("enums.frequency", e.frequency) : ""],
          ["Кто вводит", tl("enums.enteredBy", e.enteredBy)],
          ["Для кого", list_("enums.level", e.levels)], ["Комментарий", e.comment]
        ].filter((r) => r[1] && r[1] !== "—");
    const st = e.status === "kept" && !e.reviewed ? "не трогал" : t("exercises.badge." + e.status);
    return `<div class="r-coach"><span class="who">${esc(who(d, i))}</span> · <small>${esc(st)}</small>
      <dl>${rows.map((r) => `<dt>${esc(r[0])}</dt><dd>${esc(r[1])}</dd>`).join("")}</dl></div>`;
  }

  function tracking(list) {
    const map = new Map();
    list.forEach((d, i) => {
      const tr = d.tracking || {};
      (tr.items || []).concat((tr.custom || []).map((x) => Object.assign({ id: "custom:" + x.name.toLowerCase(), group: "custom", label: x.name }, x))).forEach((x) => {
        if (!map.has(x.id)) map.set(x.id, { label: x.label, group: x.group, must: 0, nice: 0, no: 0, rows: [] });
        const g = map.get(x.id);
        if (x.importance) g[x.importance]++;
        if (x.importance && x.importance !== "no") g.rows.push({ d, i, x });
      });
    });
    const n = list.length;
    const items = [...map.values()].filter((g) => g.must + g.nice + g.no > 0)
      .sort((a, b) => (b.must * 2 + b.nice) - (a.must * 2 + a.nice) || b.must - a.must);
    const pct = (v) => (n ? (v / n) * 100 : 0);
    const table = items.length ? `<div class="r-scroll"><table class="r-table">
      <tr><th>Показатель</th><th style="width:34%"></th><th class="r-num">Обяз.</th><th class="r-num">Полезно</th><th class="r-num">Не нужно</th></tr>
      ${items.map((g) => `<tr><td>${esc(g.label)}${g.group === "custom" ? " <small>(своё)</small>" : ""}
          ${g.rows.length ? `<details class="r-mini"><summary>как и кто</summary>${g.rows.map(({ d, i, x }) => `<div><b>${esc(who(d, i))}</b>: ${esc(tl("enums.importance", x.importance))}${x.freq ? ", " + esc(tl("enums.trackFreq", x.freq).toLowerCase()) : ""}${x.who ? ", вводит " + esc(tl("enums.trackWho", x.who).toLowerCase()) : ""}${x.note ? " — " + esc(x.note) : ""}</div>`).join("")}</details>` : ""}</td>
        <td><div class="r-stack"><i class="m" style="width:${pct(g.must)}%"></i><i class="n" style="width:${pct(g.nice)}%"></i></div></td>
        <td class="r-num">${g.must}</td><td class="r-num">${g.nice}</td><td class="r-num">${g.no}</td></tr>`).join("")}
    </table></div>` : `<p class="r-empty">Нет ответов.</p>`;
    return sec("Что учитывать", `<p class="hint">Сверху — то, что тренеры чаще называют обязательным. Полоса: тёмная — «обязательно», светлая — «полезно», от числа тренеров.</p>${table}
      ${texts(list, [
        ["Без чего учёт бесполезен (топ-3)", (d) => d.tracking && d.tracking.top],
        ["Что никто не будет заполнять", (d) => d.tracking && d.tracking.never],
        ["Как ведут учёт сейчас", (d) => d.tracking && [list_("enums.tracking", d.tracking.current), d.tracking.currentOther].filter(Boolean).join("; ")]
      ])}`);
  }

  function tally(list, key, ns) {
    const c = {};
    list.forEach((d) => ((d.coachAthlete || {})[key] || []).forEach((v) => (c[v] = (c[v] || 0) + 1)));
    const rows = Object.entries(c).sort((a, b) => b[1] - a[1]);
    if (!rows.length) return `<p class="r-empty">Нет ответов.</p>`;
    return `<div class="r-tally">${rows.map(([v, k]) => `<span class="r-tv"><span>${esc(tl(ns, v))}</span><b>${k} из ${list.length}</b></span>`).join("")}</div>`;
  }

  function coachAthlete(list) {
    const q = (title, key, ns) => `<div class="r-q"><h4>${esc(title)}</h4>${tally(list, key, ns)}</div>`;
    const ca = (k) => (d) => d.coachAthlete && d.coachAthlete[k];
    return sec("Тренер и атлет", [
      q("Когда атлету удобно вводить", "whenEnter", "enums.ca.when"),
      q("Тренер хочет видеть об атлете", "coachSees", "enums.ca.coachSees"),
      q("О группе", "groupSees", "enums.ca.groupSees"),
      q("Как часто смотрит данные", "review", "enums.ca.review"),
      q("Когда предупреждать тренера", "alerts", "enums.ca.alerts"),
      q("Как даёт задание", "plan", "enums.ca.plan"),
      q("Как даёт обратную связь", "feedback", "enums.ca.feedback"),
      q("Что видит атлет", "athleteSees", "enums.ca.athleteSees")
    ].join("") + texts(list, [
      ["Что атлет введёт за 30 секунд", ca("athleteInput30s")],
      ["Об атлете — своими словами", ca("coachSeesText")],
      ["О группе — своими словами", ca("groupSeesText")],
      ["Другие сигналы и пороги", ca("alertsText")],
      ["Видит только тренер", ca("coachOnly")],
      ["Что ещё важно", ca("more")]
    ]));
  }

  function texts(list, qs) {
    return qs.map(([q, f]) => {
      const ans = list.map((d, i) => ({ d, i, v: f(d) })).filter((x) => x.v);
      return `<div class="r-q"><h4>${esc(q)}</h4>${ans.length ? ans.map((x) => `<div class="r-ans"><span class="who">${esc(who(x.d, x.i))}</span>${esc(x.v)}</div>`).join("") : `<p class="r-empty">Нет ответов.</p>`}</div>`;
    }).join("");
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
    a.download = "coach-answers-" + (b.dataset.act === "dl" ? current : "all") + "-" + new Date().toISOString().slice(0, 10) + ".json";
    document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  boot();
})();
