/* Primearch — опрос тренеров. Без сборки, без зависимостей, без аналитики. */
(function () {
  "use strict";

  const CFG = window.PRIMEARCH_CONFIG || {};
  const LANG = new URLSearchParams(location.search).get("lang") || CFG.lang || "ru";
  const SCHEMA_VERSION = 1;
  const STORE_PREFIX = "primearch-coach-survey:v1:";
  const app = document.getElementById("app");

  let T = {}, C = null, D = null, EX = null, S = null;
  const openCards = new Set();

  // ---------- helpers ----------
  const url = (p) => new URL(p, document.baseURI).href;
  async function getJSON(p) {
    const r = await fetch(url(p), { cache: "no-cache" });
    if (!r.ok) throw new Error(p + " " + r.status);
    return r.json();
  }
  function t(key, vars) {
    let s = key.split(".").reduce((o, k) => (o == null ? o : o[k]), T);
    if (s == null) return key;
    if (vars && typeof s === "string") s = s.replace(/\{(\w+)\}/g, (m, v) => (v in vars ? vars[v] : m));
    return s;
  }
  const L = (x) => (x == null ? "" : typeof x === "string" ? x : x[LANG] || x.ru || "");
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));

  function getPath(obj, path) {
    return path.split(".").reduce((o, k) => (o == null ? o : o[k]), obj);
  }
  function setPath(obj, path, val) {
    const ks = path.split(".");
    let o = obj;
    for (let i = 0; i < ks.length - 1; i++) o = o[ks[i]];
    o[ks[ks.length - 1]] = val;
  }

  // ---------- boot ----------
  async function boot() {
    try {
      T = await getJSON("i18n/" + LANG + ".json");
    } catch (e) {
      T = await getJSON("i18n/ru.json");
    }
    document.documentElement.lang = LANG;
    const disc = document.documentElement.dataset.discipline || new URLSearchParams(location.search).get("d");
    try {
      const list = await getJSON("data/disciplines.json");
      C = await getJSON("data/common.json");
      if (!disc) return renderChooser(list);
      const all = list.groups.flatMap((g) => g.items).concat([list.other]);
      if (!all.includes(disc)) return renderChooser(list, t("errors.unknown"));
      D = await getJSON("data/" + disc + ".json");
      EX = D.example ? D : await getJSON("data/" + list.exampleSource + ".json");
    } catch (e) {
      app.innerHTML = `<div class="wrap"><p class="err">${esc(t("errors.load"))}</p></div>`;
      return;
    }
    const restored = loadState();
    renderSurvey(restored);
  }

  // ---------- chooser ----------
  async function renderChooser(list, error) {
    document.title = t("brand") + " · " + t("pageTitle");
    const ids = list.groups.flatMap((g) => g.items).concat([list.other]);
    const ds = {};
    (await Promise.all(ids.map((id) => getJSON("data/" + id + ".json")))).forEach((d) => (ds[d.id] = d));
    const card = (d, isOther) => {
      const sub = isOther ? t("chooser.otherHint") : d.exercises.map((e) => L(e.name)).join(" · ");
      return `<a class="pick-card${isOther ? " pick-other" : ""}" href="${esc(url(d.id + "/"))}">
        <span class="pick-icon" aria-hidden="true">${d.icon || ""}</span>
        <span><b>${esc(L(d.name))}</b><small>${esc(sub)}</small></span>
        <span class="pick-arrow" aria-hidden="true">→</span></a>`;
    };
    app.innerHTML = `
      <div class="wrap">
        <header class="hero">
          <div class="brand">${esc(t("brand"))}</div>
          <h1>${esc(t("chooser.title"))}</h1>
          <p class="lead">${esc(t("chooser.lead"))}</p>
          <ol class="steps">${t("chooser.steps").map((x) => `<li>${esc(x)}</li>`).join("")}</ol>
          <p class="muted">${esc(t("chooser.how"))}</p>
        </header>
        ${error ? `<p class="err">${esc(error)}</p>` : ""}
        <h2 class="h-pick">${esc(t("chooser.pick"))}</h2>
        ${list.groups.map((g) => `
          <h3 class="h-small">${esc(L(g.title))}</h3>
          <nav class="pick">${g.items.map((id) => card(ds[id])).join("")}</nav>`).join("")}
        <nav class="pick pick-last">${card(ds[list.other], true)}</nav>
      </div>`;
  }

  // ---------- state ----------
  const storeKey = () => STORE_PREFIX + D.id;

  function exFromDef(def, extra) {
    const units = {};
    const rt = C.recordTypes[def.record] || C.recordTypes.reps;
    Object.keys(rt.units).forEach((k) => (units[k] = rt.units[k][0]));
    return Object.assign({
      id: def.id,
      name: L(def.name),
      record: def.record,
      units,
      kind: def.kind || "both",
      better: def.better || "up",
      resultMetric: L(def.resultMetric) === "—" ? "" : L(def.resultMetric),
      loadMetric: L(def.loadMetric) === "—" ? "" : L(def.loadMetric),
      isTest: !!def.test,
      protocol: def.test ? L(def.test.protocol) : "",
      everyWeeks: def.test && def.test.everyWeeks ? String(def.test.everyWeeks) : "",
      loadCorridor: "",
      overloadSign: "",
      enteredBy: "athlete",
      comment: "",
      accepted: false,
      removed: false,
      added: false,
      bilateral: !!def.bilateral
    }, extra || {});
  }

  function freshState() {
    const q = {};
    C.qualities.forEach((k) => (q[k] = null));
    return {
      responseId: uid(),
      discipline: D.id,
      disciplineName: "",
      coach: { name: "", contact: "", style: "", athleteLevels: [], athleteAge: "", format: [], tracking: [], trackingOther: "" },
      structure: "",
      qualities: q,
      qualitiesCustom: [],
      exercises: D.exercises.map((e) => exFromDef(e)),
      technicalActions: (D.technicalActions || []).map((n) => ({ name: L(n), attemptsAndSuccess: false, how: "" })),
      coachView: { athlete: "", group: "" },
      athleteInput30s: "",
      risks: "",
      comment: "",
      consent: false,
      website: "",
      submissions: []
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(storeKey());
      if (raw) {
        const s = JSON.parse(raw);
        if (s && s.responseId && Array.isArray(s.exercises)) {
          S = Object.assign(freshState(), s);
          return true;
        }
      }
    } catch (e) { /* ignore */ }
    S = freshState();
    return false;
  }

  let saveTimer = null;
  function save() {
    setSaveStatus("saving");
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(storeKey(), JSON.stringify(S));
        setSaveStatus("saved");
      } catch (e) {
        setSaveStatus("failed");
      }
      updateNav();
    }, 300);
  }
  function setSaveStatus(st) {
    const el = document.getElementById("save-status");
    if (!el) return;
    el.textContent = t("save." + st);
    el.dataset.state = st;
  }

  // ---------- exercise status ----------
  const CORE = ["name", "record", "kind", "better", "resultMetric", "loadMetric", "isTest", "protocol", "everyWeeks", "bilateral"];
  function defFor(ex) {
    const d = D.exercises.find((e) => e.id === ex.id);
    return d ? exFromDef(d) : null;
  }
  function exStatus(ex) {
    if (ex.added) return "added";
    if (ex.removed) return "removed";
    const d = defFor(ex);
    if (!d) return "added";
    const changed = CORE.some((k) => String(ex[k]) !== String(d[k])) || JSON.stringify(ex.units) !== JSON.stringify(d.units);
    if (changed) return "edited";
    return ex.accepted ? "kept" : "pending";
  }

  // ---------- render: survey ----------
  const SECTIONS = ["about", "structure", "qualities", "exercises", "tech", "coachAthlete", "risks", "comment"];

  function renderSurvey(restored) {
    const dname = L(D.name);
    document.title = dname + " · " + t("brand") + " · " + t("pageTitle");
    app.innerHTML = `
      <div class="topbar">
        <div class="topbar-row">
          <a class="back" href="${esc(url("./"))}">${esc(t("intro.backToList"))}</a>
          <span id="save-status" class="save" aria-live="polite"></span>
        </div>
        <nav class="secnav" id="secnav">
          ${SECTIONS.map((s, i) => `<a href="#s-${s}" data-sec="${s}"><span class="n">${i + 1}</span>${esc(t("sections." + s))}</a>`).join("")}
        </nav>
      </div>
      <div class="wrap">
        <header class="hero">
          <div class="brand">${esc(t("brand"))} · ${esc(t("pageTitle"))}</div>
          <h1><span aria-hidden="true">${D.icon || ""}</span> ${esc(dname)}</h1>
          <p class="lead">${esc(t("intro.lead"))}</p>
          ${guide(restored)}
          ${restored ? `<p class="note-ok">${esc(t("intro.draftRestored"))}</p>` : ""}
        </header>
        <form id="form" autocomplete="off" novalidate onsubmit="return false">
          ${secAbout()}
          ${secText("structure", "structure", D.structureLabel ? L(D.structureLabel) : t("structure.label"), t("structure.note"), L(D.structureHint), EX.example && EX.example.structure, 5)}
          ${secQualities()}
          ${secExercises()}
          ${secTech()}
          ${secCoachAthlete()}
          ${secText("risks", "risks", t("risks.label"), t("risks.note"), "", EX.example && EX.example.risks, 4)}
          ${secText("comment", "comment", t("comment.label"), "", "", EX.example && EX.example.comment, 4)}
          ${secSubmit()}
        </form>
      </div>
      <dialog id="dlg"></dialog>`;
    setSaveStatus("saved");
    updateNav();
    app.addEventListener("input", onField);
    app.addEventListener("change", onField);
    app.addEventListener("click", onClick);
  }

  function guide(restored) {
    const te = D.termExamples || {};
    const ex = (k) => (te[k] ? `<span class="term-ex">${esc(t("guide.inYourSport"))}: ${esc(L(te[k]))}</span>` : "");
    const terms = t("guide.terms").map((x) => `<li><b>${esc(x.t)}</b> — ${esc(x.d)}${x.k ? ex(x.k) : ""}</li>`).join("");
    return `<details class="guide"${restored ? "" : " open"}>
      <summary>${esc(t("guide.title"))}</summary>
      <div class="guide-body">
        <p>${esc(t("guide.why"))}</p>
        <h4>${esc(t("guide.termsTitle"))}</h4>
        <ul class="terms">${terms}</ul>
        <h4>${esc(t("guide.formatTitle"))}</h4>
        <ul>${t("guide.format").map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
        <h4>${esc(t("guide.resultTitle"))}</h4>
        <p>${esc(t("guide.result"))}</p>
      </div>
    </details>`;
  }

  function section(id, body) {
    const i = SECTIONS.indexOf(id) + 1;
    return `<section class="sec" id="s-${id}"><h2><span class="n">${i}</span>${esc(t("sections." + id))}</h2>${body}</section>`;
  }

  function exampleBox(text, label) {
    if (!text) return "";
    const isOtherDisc = EX !== D;
    return `<details class="example"><summary>💡 ${esc(label || (isOtherDisc ? t("exampleBoxing") : t("example")))}</summary><p>${esc(L(text))}</p></details>`;
  }

  function field(label, inner, note) {
    return `<label class="field"><span class="lbl">${esc(label)}</span>${inner}${note ? `<span class="hint">${esc(note)}</span>` : ""}</label>`;
  }
  const input = (bind, ph, type) =>
    `<input type="${type || "text"}" data-bind="${bind}" value="${esc(getPath(S, bind))}" placeholder="${esc(ph || "")}"${type === "number" ? ' inputmode="numeric" min="1" max="52"' : ""}>`;
  const textarea = (bind, ph, rows) =>
    `<textarea data-bind="${bind}" rows="${rows || 3}" placeholder="${esc(ph || "")}">${esc(getPath(S, bind))}</textarea>`;

  function chips(bind, values, labelNs) {
    const cur = getPath(S, bind) || [];
    return `<div class="chips">${values.map((v) =>
      `<label class="chip"><input type="checkbox" data-bind="${bind}" data-arr value="${v}"${cur.includes(v) ? " checked" : ""}><span>${esc(t(labelNs + "." + v))}</span></label>`
    ).join("")}</div>`;
  }
  function seg(bind, values, labelFn, opts) {
    const cur = getPath(S, bind);
    const name = bind.replace(/\./g, "_");
    return `<div class="seg${opts && opts.small ? " seg-small" : ""}" role="radiogroup">${values.map((v) =>
      `<label><input type="radio" name="${name}" data-bind="${bind}"${opts && opts.num ? " data-num" : ""}${opts && opts.rerender ? " data-rerender" : ""} value="${v}"${String(cur) === String(v) ? " checked" : ""}><span>${esc(labelFn(v))}</span></label>`
    ).join("")}</div>`;
  }
  function select(bind, values, labelFn, extra) {
    const cur = getPath(S, bind);
    return `<select data-bind="${bind}"${extra || ""}>${values.map((v) => `<option value="${v}"${v === cur ? " selected" : ""}>${esc(labelFn(v))}</option>`).join("")}</select>`;
  }

  function secAbout() {
    const nameField = D.askName ? field(t("about.disciplineName"), input("disciplineName", t("about.disciplineNamePh"))) : "";
    return section("about", `
      ${nameField}
      ${field(t("about.style"), input("coach.style", L(D.styleHint)))}
      <div class="field"><span class="lbl">${esc(t("about.levels"))}</span>${chips("coach.athleteLevels", C.athleteLevels, "enums.level")}</div>
      ${field(t("about.age"), input("coach.athleteAge", t("about.agePh")))}
      <div class="field"><span class="lbl">${esc(t("about.format"))}</span>${chips("coach.format", C.formats, "enums.format")}</div>
      <div class="field"><span class="lbl">${esc(t("about.tracking"))}</span>${chips("coach.tracking", C.tracking, "enums.tracking")}
        ${input("coach.trackingOther", t("about.trackingOther"))}</div>
      <fieldset class="optional">
        <legend>${esc(t("about.optionalTitle"))}</legend>
        <p class="hint">${esc(t("about.optionalNote"))}</p>
        ${field(t("about.name"), input("coach.name"))}
        ${field(t("about.contact"), input("coach.contact"))}
      </fieldset>`);
  }

  function secText(id, bind, label, note, ph, example, rows) {
    return section(id, `${field(label, textarea(bind, ph, rows), note)}${exampleBox(example)}`);
  }

  function secQualities() {
    const ex = EX.example && EX.example.qualities;
    const exText = ex ? C.qualities.map((k) => `${t("enums.quality." + k)} — ${ex[k]}`).join("; ") : "";
    return section("qualities", `
      <p class="hint">${esc(t("qualities.note"))}</p>
      <div class="qlist">
        ${C.qualities.map((k) => `<div class="qrow"><span class="qname">${esc(t("enums.quality." + k))}</span>${seg("qualities." + k, [0, 1, 2, 3], String, { num: true, small: true })}</div>`).join("")}
      </div>
      <div id="qcustom">${qCustomRows()}</div>
      <button type="button" class="btn-link" data-act="add-q">${esc(t("qualities.add"))}</button>
      ${exampleBox(exText)}`);
  }
  function qCustomRows() {
    return S.qualitiesCustom.map((q, i) => `
      <div class="qrow qrow-custom">
        <input type="text" data-bind="qualitiesCustom.${i}.name" value="${esc(q.name)}" placeholder="${esc(t("qualities.customPh"))}">
        ${seg("qualitiesCustom." + i + ".score", [0, 1, 2, 3], String, { num: true, small: true })}
        <button type="button" class="btn-x" data-act="del-q" data-i="${i}" aria-label="${esc(t("qualities.remove"))}">✕</button>
      </div>`).join("");
  }

  function secExercises() {
    return section("exercises", `
      <p class="hint">${esc(t("exercises.note"))}</p>
      <div id="exlist">${exList()}</div>
      <div id="exsuggest">${exSuggest()}</div>
      <div class="addbox">
        <span class="lbl">${esc(t("exercises.addTitle"))}</span>
        <div class="addrow">
          <input type="text" id="new-ex-name" placeholder="${esc(t("exercises.addPh"))}">
          <button type="button" class="btn" data-act="add-ex">${esc(t("exercises.addBtn"))}</button>
        </div>
      </div>`);
  }
  function exList() {
    return S.exercises.map((ex, i) => exCard(ex, i)).join("");
  }
  function exSuggest() {
    const have = new Set(S.exercises.map((e) => e.id));
    const list = (D.suggestions || []).filter((s) => !have.has(s.id));
    if (!list.length) return "";
    return `<div class="suggest"><span class="lbl">${esc(t("exercises.suggestTitle"))}</span>
      ${list.map((s) => `<button type="button" class="btn-ghost" data-act="add-suggest" data-id="${esc(s.id)}">+ ${esc(L(s.name))}</button>`).join("")}</div>`;
  }

  function exSummary(ex) {
    const units = Object.keys(ex.units).map((k) => t("enums.unit." + ex.units[k])).join(", ");
    const parts = [t("enums.record." + ex.record) + (units ? ` (${units})` : ""), t("enums.kind." + ex.kind)];
    if (ex.better !== "none") parts.push(t("enums.better." + ex.better));
    if (ex.bilateral) parts.push(t("exercises.sumBilateral"));
    if (ex.isTest) parts.push(ex.everyWeeks ? t("exercises.sumTest", { n: ex.everyWeeks }) : t("exercises.sumTestPlain"));
    parts.push(t("enums.enteredBy." + ex.enteredBy));
    return parts.join(" · ");
  }
  function exMetrics(ex) {
    const out = [];
    if (ex.resultMetric && ex.resultMetric !== "—") out.push(`<span><em>${esc(t("exercises.f.resultMetric"))}:</em> ${esc(ex.resultMetric)}</span>`);
    if (ex.loadMetric && ex.loadMetric !== "—") out.push(`<span><em>${esc(t("exercises.f.loadMetric"))}:</em> ${esc(ex.loadMetric)}</span>`);
    return out.join("");
  }

  function exCard(ex, i) {
    const st = exStatus(ex);
    const p = "exercises." + i + ".";
    if (ex.removed) {
      return `<article class="exc exc-removed" data-i="${i}">
        <div class="exc-head"><s class="exc-title">${esc(ex.name)}</s><span class="badge b-removed">${esc(t("exercises.badge.removed"))}</span></div>
        ${field(t("exercises.removedReason"), input(p + "comment"))}
        <div class="actions"><button type="button" class="btn-ghost" data-act="restore" data-i="${i}">${esc(t("exercises.restore"))}</button></div>
      </article>`;
    }
    const open = openCards.has(i);
    const def = D.exercises.concat(D.suggestions || []).find((e) => e.id === ex.id);
    const rt = C.recordTypes[ex.record];
    const unitFields = Object.keys(rt.units).filter((k) => rt.units[k].length > 1).map((k) =>
      field(t("enums.unitKey." + k), select(p + "units." + k, rt.units[k], (u) => t("enums.unit." + u)))
    ).join("");
    return `<article class="exc exc-${st}${open ? " is-open" : ""}" data-i="${i}">
      <div class="exc-head"><span class="exc-title">${esc(ex.name || t("exercises.newName"))}</span><span class="badge b-${st}">${esc(t("exercises.badge." + st))}</span></div>
      <p class="exc-sum">${esc(exSummary(ex))}</p>
      <div class="exc-metrics">${exMetrics(ex)}</div>
      ${open ? `<div class="editor">
        ${field(t("exercises.f.name"), input(p + "name"))}
        ${field(t("exercises.f.record"), select(p + "record", Object.keys(C.recordTypes), (r) => t("enums.record." + r), " data-rerender"))}
        ${unitFields ? `<div class="grid2">${unitFields}</div>` : ""}
        <div class="field"><span class="lbl">${esc(t("exercises.f.kind"))}</span>${seg(p + "kind", C.kinds, (v) => t("enums.kind." + v))}</div>
        <div class="field"><span class="lbl">${esc(t("exercises.f.better"))}</span>${seg(p + "better", C.better, (v) => t("enums.better." + v))}</div>
        ${field(t("exercises.f.resultMetric"), input(p + "resultMetric", t("exercises.f.resultMetricPh")))}
        ${field(t("exercises.f.loadMetric"), input(p + "loadMetric", t("exercises.f.loadMetricPh")))}
        <label class="check"><input type="checkbox" data-bind="${p}bilateral"${ex.bilateral ? " checked" : ""}><span>${esc(t("exercises.f.bilateral"))}</span></label>
        <label class="check"><input type="checkbox" data-bind="${p}isTest" data-rerender${ex.isTest ? " checked" : ""}><span>${esc(t("exercises.f.isTest"))}</span></label>
        ${ex.isTest ? `<div class="sub">
          ${field(t("exercises.f.protocol"), textarea(p + "protocol", t("exercises.f.protocolPh"), 2))}
          ${field(t("exercises.f.everyWeeks"), input(p + "everyWeeks", "4", "number"))}
        </div>` : ""}
        ${field(t("exercises.f.loadCorridor"), input(p + "loadCorridor", t("exercises.f.loadCorridorPh")))}
        ${field(t("exercises.f.overloadSign"), input(p + "overloadSign", t("exercises.f.overloadSignPh")))}
        <div class="field"><span class="lbl">${esc(t("exercises.f.enteredBy"))}</span>${seg(p + "enteredBy", C.enteredBy, (v) => t("enums.enteredBy." + v))}</div>
        ${field(t("exercises.f.comment"), textarea(p + "comment", "", 2))}
        ${def && def.example ? exampleBox(def.example, t("example")) : ""}
      </div>` : ""}
      <div class="actions">
        ${open
          ? `<button type="button" class="btn" data-act="done" data-i="${i}">${esc(t("exercises.done"))}</button>`
          : `<button type="button" class="btn${st !== "pending" ? " is-on" : ""}" data-act="accept" data-i="${i}">${esc(t("exercises.accept"))}</button>
             <button type="button" class="btn-ghost" data-act="edit" data-i="${i}">${esc(t("exercises.edit"))}</button>`}
        ${ex.added
          ? `<button type="button" class="btn-ghost danger" data-act="delete" data-i="${i}">${esc(t("exercises.delete"))}</button>`
          : `<button type="button" class="btn-ghost danger" data-act="remove" data-i="${i}">${esc(t("exercises.remove"))}</button>`}
      </div>
    </article>`;
  }

  function secTech() {
    return section("tech", `
      <p class="hint">${esc(D.techNote ? L(D.techNote) : t("tech.note"))}</p>
      <div id="techlist">${techRows()}</div>
      <button type="button" class="btn-link" data-act="add-tech">${esc(t("tech.add"))}</button>
      ${exampleBox(EX.example && EX.example.technicalActions)}`);
  }
  function techRows() {
    return S.technicalActions.map((a, i) => `
      <div class="tech">
        <div class="tech-top">
          <input type="text" data-bind="technicalActions.${i}.name" value="${esc(a.name)}" placeholder="${esc(t("tech.name"))}">
          <button type="button" class="btn-x" data-act="del-tech" data-i="${i}" aria-label="${esc(t("tech.remove"))}">✕</button>
        </div>
        <label class="check"><input type="checkbox" data-bind="technicalActions.${i}.attemptsAndSuccess"${a.attemptsAndSuccess ? " checked" : ""}><span>${esc(t("tech.attempts"))}</span></label>
        <div class="field"><span class="lbl">${esc(t("tech.how"))}</span>${seg("technicalActions." + i + ".how", C.techHow, (v) => t("enums.techHow." + v), { small: true })}</div>
      </div>`).join("");
  }

  function secCoachAthlete() {
    const e = EX.example || {};
    return section("coachAthlete", `
      ${field(t("coachAthlete.athlete"), textarea("coachView.athlete", "", 3))}${exampleBox(e.coachViewAthlete)}
      ${field(t("coachAthlete.group"), textarea("coachView.group", "", 3))}${exampleBox(e.coachViewGroup)}
      ${field(t("coachAthlete.input30"), textarea("athleteInput30s", "", 3))}${exampleBox(e.athleteInput30s)}`);
  }

  function secSubmit() {
    return `<section class="sec sec-submit" id="s-submit">
      <input type="text" name="website" data-bind="website" class="hp" tabindex="-1" autocomplete="off" aria-hidden="true">
      <label class="check consent"><input type="checkbox" data-bind="consent"${S.consent ? " checked" : ""}><span>${esc(t("submit.consent"))}</span></label>
      <div id="submit-msg"></div>
      <button type="button" class="btn btn-big" data-act="submit">${esc(S.submissions.length ? t("submit.btnAgain") : t("submit.btn"))}</button>
      <p class="hint" id="submit-history">${historyText()}</p>
      <div class="foot-actions">
        <button type="button" class="btn-link" data-act="download">${esc(t("submit.download"))}</button>
        <button type="button" class="btn-link danger" data-act="reset">${esc(t("submit.reset"))}</button>
      </div>
    </section>`;
  }
  function historyText() {
    if (!S.submissions.length) return "";
    const last = S.submissions[S.submissions.length - 1];
    return esc(t("submit.history", { n: S.submissions.length, at: new Date(last.at).toLocaleString(LANG) }));
  }

  // ---------- nav progress ----------
  function sectionDone(s) {
    switch (s) {
      case "about": return !!(S.coach.style || S.coach.athleteLevels.length || S.coach.format.length);
      case "structure": return !!S.structure.trim();
      case "qualities": return Object.values(S.qualities).some((v) => v !== null);
      case "exercises": return S.exercises.length > 0 && S.exercises.every((e) => exStatus(e) !== "pending");
      case "tech": return S.technicalActions.some((a) => a.how || a.attemptsAndSuccess);
      case "coachAthlete": return !!(S.coachView.athlete || S.coachView.group || S.athleteInput30s);
      case "risks": return !!S.risks.trim();
      case "comment": return !!S.comment.trim();
    }
    return false;
  }
  function updateNav() {
    document.querySelectorAll("#secnav a").forEach((a) => a.classList.toggle("done", sectionDone(a.dataset.sec)));
  }

  // ---------- events ----------
  function cardIndex(path) {
    const m = /^exercises\.(\d+)\./.exec(path);
    return m ? +m[1] : -1;
  }
  function rerenderCard(i) {
    const el = document.querySelector(`.exc[data-i="${i}"]`);
    if (!el) return;
    const tmp = document.createElement("div");
    tmp.innerHTML = exCard(S.exercises[i], i);
    el.replaceWith(tmp.firstElementChild);
  }
  function refreshCardHead(i) {
    const el = document.querySelector(`.exc[data-i="${i}"]`);
    if (!el || el.classList.contains("exc-removed")) return;
    const ex = S.exercises[i];
    const st = exStatus(ex);
    el.querySelector(".exc-title").textContent = ex.name || t("exercises.newName");
    const b = el.querySelector(".badge");
    b.className = "badge b-" + st;
    b.textContent = t("exercises.badge." + st);
    el.querySelector(".exc-sum").textContent = exSummary(ex);
    el.querySelector(".exc-metrics").innerHTML = exMetrics(ex);
  }

  function onField(e) {
    const el = e.target;
    const path = el.dataset && el.dataset.bind;
    if (!path) return;
    if (el.type === "radio" && !el.checked) return;
    if (el.tagName === "SELECT" || el.type === "checkbox" || el.type === "radio") {
      if (e.type === "input") return; // handled on change
    }
    let v;
    if (el.type === "checkbox" && "arr" in el.dataset) {
      const arr = getPath(S, path) || [];
      const set = new Set(arr);
      el.checked ? set.add(el.value) : set.delete(el.value);
      v = Array.from(set);
    } else if (el.type === "checkbox") v = el.checked;
    else if ("num" in el.dataset) v = Number(el.value);
    else v = el.value;
    setPath(S, path, v);

    const i = cardIndex(path);
    if (i >= 0) {
      if (path.endsWith(".record")) {
        const rt = C.recordTypes[v];
        const units = {};
        Object.keys(rt.units).forEach((k) => (units[k] = rt.units[k][0]));
        S.exercises[i].units = units;
      }
      if ("rerender" in el.dataset && e.type === "change") rerenderCard(i);
      else refreshCardHead(i);
    }
    if (path === "consent") document.getElementById("submit-msg").innerHTML = "";
    save();
  }

  function onClick(e) {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const act = b.dataset.act;
    const i = b.dataset.i != null ? +b.dataset.i : -1;
    const ex = S.exercises[i];
    switch (act) {
      case "accept":
        ex.accepted = !ex.accepted;
        rerenderCard(i);
        break;
      case "edit":
        openCards.add(i);
        rerenderCard(i);
        break;
      case "done":
        openCards.delete(i);
        ex.accepted = true;
        rerenderCard(i);
        scrollIntoViewIfNeeded(i);
        break;
      case "remove":
        ex.removed = true;
        openCards.delete(i);
        rerenderCard(i);
        break;
      case "restore":
        ex.removed = false;
        rerenderCard(i);
        break;
      case "delete":
        S.exercises.splice(i, 1);
        reindexOpen(i);
        redrawExercises();
        break;
      case "add-ex": {
        const inp = document.getElementById("new-ex-name");
        const name = inp.value.trim();
        const nx = exFromDef({ id: "custom_" + uid().slice(0, 8), name, record: "reps", kind: "both", better: "up" }, { added: true, resultMetric: "", loadMetric: "" });
        S.exercises.push(nx);
        openCards.add(S.exercises.length - 1);
        inp.value = "";
        redrawExercises();
        const card = document.querySelector(`.exc[data-i="${S.exercises.length - 1}"]`);
        if (card) {
          card.scrollIntoView({ behavior: "smooth", block: "start" });
          if (!name) { const f = card.querySelector("input"); if (f) f.focus({ preventScroll: true }); }
        }
        break;
      }
      case "add-suggest": {
        const s = D.suggestions.find((x) => x.id === b.dataset.id);
        S.exercises.push(exFromDef(s, { added: true }));
        redrawExercises();
        break;
      }
      case "add-q":
        S.qualitiesCustom.push({ name: "", score: null });
        document.getElementById("qcustom").innerHTML = qCustomRows();
        { const rows = document.querySelectorAll("#qcustom input[type=text]"); rows[rows.length - 1].focus(); }
        break;
      case "del-q":
        S.qualitiesCustom.splice(i, 1);
        document.getElementById("qcustom").innerHTML = qCustomRows();
        break;
      case "add-tech":
        S.technicalActions.push({ name: "", attemptsAndSuccess: false, how: "" });
        document.getElementById("techlist").innerHTML = techRows();
        { const rows = document.querySelectorAll("#techlist .tech-top input"); rows[rows.length - 1].focus(); }
        break;
      case "del-tech":
        S.technicalActions.splice(i, 1);
        document.getElementById("techlist").innerHTML = techRows();
        break;
      case "submit": return askSubmit();
      case "download": return downloadJSON();
      case "copy": return copyJSON(b);
      case "retry": closeDlg(); return doSubmit();
      case "close": return closeDlg();
      case "confirm-yes": closeDlg(); return doSubmit();
      case "reset":
        if (confirm(t("submit.resetConfirm"))) {
          localStorage.removeItem(storeKey());
          location.reload();
        }
        return;
      default: return;
    }
    save();
  }
  function reindexOpen(removedIndex) {
    const next = [];
    openCards.forEach((k) => { if (k < removedIndex) next.push(k); else if (k > removedIndex) next.push(k - 1); });
    openCards.clear();
    next.forEach((k) => openCards.add(k));
  }
  function redrawExercises() {
    document.getElementById("exlist").innerHTML = exList();
    document.getElementById("exsuggest").innerHTML = exSuggest();
  }
  function scrollIntoViewIfNeeded(i) {
    const el = document.querySelector(`.exc[data-i="${i}"]`);
    if (el && el.getBoundingClientRect().top < 80) el.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  // ---------- payload ----------
  function payload() {
    const q = {};
    Object.keys(S.qualities).forEach((k) => { if (S.qualities[k] !== null) q[k] = S.qualities[k]; });
    q.custom = S.qualitiesCustom.filter((c) => c.name.trim()).map((c) => ({ name: c.name.trim(), score: c.score }));
    const tracking = S.coach.tracking.slice();
    const out = {
      schemaVersion: SCHEMA_VERSION,
      responseId: S.responseId,
      version: S.submissions.length + 1,
      lang: LANG,
      submittedAt: new Date().toISOString(),
      discipline: S.discipline,
      coach: {
        name: S.coach.name.trim(),
        contact: S.coach.contact.trim(),
        style: S.coach.style.trim(),
        athleteLevels: S.coach.athleteLevels,
        athleteAge: S.coach.athleteAge.trim(),
        format: S.coach.format,
        currentTracking: tracking.join(", ") + (S.coach.trackingOther.trim() ? (tracking.length ? "; " : "") + S.coach.trackingOther.trim() : "")
      },
      structure: S.structure.trim(),
      qualities: q,
      exercises: S.exercises.map((e) => {
        const st = exStatus(e);
        return {
          id: e.id,
          status: st === "pending" ? "kept" : st,
          reviewed: st !== "pending",
          name: e.name.trim(),
          record: e.record,
          units: e.units,
          kind: e.kind,
          better: e.better,
          resultMetric: e.resultMetric.trim(),
          loadMetric: e.loadMetric.trim(),
          test: e.isTest ? { protocol: e.protocol.trim(), everyWeeks: e.everyWeeks ? Number(e.everyWeeks) : null } : null,
          loadCorridor: e.loadCorridor.trim(),
          overloadSign: e.overloadSign.trim(),
          enteredBy: e.enteredBy,
          bilateral: !!e.bilateral,
          comment: e.comment.trim()
        };
      }),
      technicalActions: S.technicalActions.filter((a) => a.name.trim()).map((a) => ({ name: a.name.trim(), attemptsAndSuccess: a.attemptsAndSuccess, how: a.how || null })),
      coachView: { athlete: S.coachView.athlete.trim(), group: S.coachView.group.trim() },
      athleteInput30s: S.athleteInput30s.trim(),
      risks: S.risks.trim(),
      comment: S.comment.trim(),
      consent: S.consent
    };
    if (D.askName) out.disciplineName = S.disciplineName.trim();
    if (S.website) out._hp = S.website;
    return out;
  }

  // ---------- submit ----------
  const dlg = () => document.getElementById("dlg");
  function openDlg(html) {
    const d = dlg();
    d.innerHTML = `<div class="dlg">${html}</div>`;
    if (d.showModal) d.showModal(); else d.setAttribute("open", "");
  }
  function closeDlg() {
    const d = dlg();
    if (d.close) d.close(); else d.removeAttribute("open");
  }
  function askSubmit() {
    if (!S.consent) {
      document.getElementById("submit-msg").innerHTML = `<p class="err">${esc(t("submit.needConsent"))}</p>`;
      document.querySelector(".consent").scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    openDlg(`<h3>${esc(t("submit.confirmTitle"))}</h3><p>${esc(t("submit.confirmText"))}</p>
      <div class="dlg-actions"><button type="button" class="btn" data-act="confirm-yes">${esc(t("submit.confirmYes"))}</button>
      <button type="button" class="btn-ghost" data-act="close">${esc(t("submit.confirmNo"))}</button></div>`);
  }

  async function doSubmit() {
    const data = payload();
    if (!CFG.endpoint) {
      openDlg(`<h3>${esc(t("submit.failTitle"))}</h3><p>${esc(t("submit.noEndpoint"))}</p>${fallbackButtons()}`);
      return;
    }
    const btn = document.querySelector('[data-act="submit"]');
    btn.disabled = true;
    btn.textContent = t("submit.sending");
    let ok = false;
    try {
      // text/plain — «простой» запрос без preflight, Apps Script его принимает.
      // credentials: "omit" — без cookie Google: иначе у тренеров, вошедших в Google, запрос уходит не туда.
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 30000);
      const r = await fetch(CFG.endpoint, { method: "POST", body: JSON.stringify(data), redirect: "follow", credentials: "omit", signal: ctl.signal });
      clearTimeout(timer);
      const res = await r.json();
      ok = !!(res && res.ok && res.responseId === data.responseId); // только подтверждение именно этого ответа
    } catch (e) {
      ok = false;
    }
    btn.disabled = false;
    if (ok) {
      S.submissions.push({ version: data.version, at: data.submittedAt });
      try { localStorage.setItem(storeKey(), JSON.stringify(S)); } catch (e) { /* ignore */ }
      btn.textContent = t("submit.btnAgain");
      document.getElementById("submit-history").innerHTML = historyText();
      openDlg(`<div class="ok-mark" aria-hidden="true">✓</div><h3>${esc(t("submit.okTitle"))}</h3>
        <p>${esc(t("submit.okText", { v: data.version }))}</p>
        <div class="dlg-actions"><button type="button" class="btn" data-act="close">${esc(t("submit.close"))}</button></div>`);
    } else {
      btn.textContent = S.submissions.length ? t("submit.btnAgain") : t("submit.btn");
      openDlg(`<h3>${esc(t("submit.failTitle"))}</h3><p>${esc(t("submit.failText"))}</p>
        <div class="dlg-actions"><button type="button" class="btn" data-act="retry">${esc(t("submit.retry"))}</button></div>${fallbackButtons()}`);
    }
  }
  function fallbackButtons() {
    return `<div class="dlg-actions">
      <button type="button" class="btn-ghost" data-act="download">${esc(t("submit.download"))}</button>
      <button type="button" class="btn-ghost" data-act="copy">${esc(t("submit.copy"))}</button>
      <button type="button" class="btn-link" data-act="close">${esc(t("submit.close"))}</button></div>`;
  }
  function downloadJSON() {
    const data = payload();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `primearch-${data.discipline}-${data.responseId.slice(0, 8)}-v${data.version}.json`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  async function copyJSON(btn) {
    const txt = JSON.stringify(payload(), null, 2);
    try {
      await navigator.clipboard.writeText(txt);
      btn.textContent = t("submit.copied");
    } catch (e) {
      const ta = document.createElement("textarea");
      ta.value = txt;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
      btn.textContent = t("submit.copied");
    }
  }

  boot();
})();
