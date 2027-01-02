/* データで見る坂道：メンバーデータの横断集計（出身地・ペンライト・ブログ投稿数・センター曲数） */
let MEMBERS = [], META = {}, PEN = {}, PHOTOS = {}, BLOGIDX = {};
let groupSel = "", activeOnly = true, homeSel = null, penSel = null;

const slugOf = (name) => { const f = PHOTOS[name]; return f ? f.replace(/\.jpg$/, "").replace(/_/g, "-") : ""; };
const photoOf = (name) => { const f = PHOTOS[name]; return f ? `${BASE}assets/member-photos/${f}` : ""; };
const pool = () => MEMBERS.filter(m => (!groupSel || m.group === groupSel) && (!activeOnly || !m.graduated));
const byName = (name) => MEMBERS.find(m => m.name === name);

function memGrid(list) {
  return list.map(m => {
    const sl = slugOf(m.name), img = photoOf(m.name);
    const inner = `${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : ""}<div class="nm">${esc(m.name)}</div><div class="gn">${esc(m.group.replace("46", ""))} ${m.gen}期</div>`;
    return sl ? `<a class="ins-mem" href="../members/${esc(sl)}/">${inner}</a>` : `<span class="ins-mem">${inner}</span>`;
  }).join("");
}

function rankRows(items) {
  return items.map((it, i) => {
    const img = photoOf(it.m.name), sl = slugOf(it.m.name);
    const href = it.href || (sl ? `../members/${sl}/` : "");
    const inner = `<span class="ins-rk">${i + 1}</span>${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : ""}<span><span style="font-weight:700">${esc(it.m.name)}</span><br><span class="ins-sub">${esc(it.m.group)} ${it.m.gen}期${it.m.graduated ? "・卒業生" : ""}</span></span><span class="ins-val">${esc(it.val)}</span>`;
    return href ? `<a class="ins-row" href="${esc(href)}">${inner}</a>` : `<div class="ins-row">${inner}</div>`;
  }).join("");
}

function renderHome() {
  const p = pool(), counts = {};
  p.forEach(m => { const h = (META[m.name] || {}).home; if (h) (counts[h] = counts[h] || []).push(m); });
  const prefs = Object.keys(counts).sort((a, b) => counts[b].length - counts[a].length || a.localeCompare(b, "ja"));
  if (!prefs.length) { document.getElementById("findHome").textContent = ""; document.getElementById("homeChips").innerHTML = ""; document.getElementById("homeGrid").innerHTML = ""; return; }
  if (!homeSel || !counts[homeSel]) homeSel = prefs[0];
  document.getElementById("findHome").textContent = `${prefs[0]}が最多で${counts[prefs[0]].length}人。${prefs.length}都道府県から集まっています。`;
  document.getElementById("homeChips").innerHTML = prefs.map(h =>
    `<button type="button" class="ychip${h === homeSel ? " on" : ""}" data-h="${esc(h)}">${esc(h)} ${counts[h].length}人</button>`).join("");
  document.querySelectorAll("#homeChips .ychip").forEach(ch => ch.addEventListener("click", () => { homeSel = ch.dataset.h; renderHome(); }));
  document.getElementById("homeGrid").innerHTML = memGrid(counts[homeSel]);
}

function renderPen() {
  const p = pool(), inPool = new Set(p.map(m => m.name)), combos = {};
  Object.entries(PEN.members || {}).forEach(([name, v]) => {
    if (!inPool.has(name) || !v.c || v.c.length < 2) return;
    const key = v.c.join("×");
    (combos[key] = combos[key] || { c: v.c, list: [] }).list.push(byName(name) || { name, group: "", gen: "" });
  });
  const keys = Object.keys(combos).sort((a, b) => combos[b].list.length - combos[a].list.length || a.localeCompare(b, "ja")).slice(0, 12);
  if (!keys.length) { document.getElementById("findPen").textContent = ""; document.getElementById("penChips").innerHTML = ""; document.getElementById("penGrid").innerHTML = ""; return; }
  if (!penSel || !combos[penSel]) penSel = keys[0];
  const top = combos[keys[0]];
  document.getElementById("findPen").textContent = `一番多い組み合わせは「${keys[0]}」で${top.list.length}人。`;
  const dots = (c) => `<span class="ins-dots">${c.map(n => `<span class="ins-dot" style="background:${esc((PEN.colors || {})[n] || "#ccc")}"></span>`).join("")}</span>`;
  document.getElementById("penChips").innerHTML = keys.map(k =>
    `<button type="button" class="ychip${k === penSel ? " on" : ""}" data-k="${esc(k)}">${dots(combos[k].c)}${esc(k)} ${combos[k].list.length}人</button>`).join("");
  document.querySelectorAll("#penChips .ychip").forEach(ch => ch.addEventListener("click", () => { penSel = ch.dataset.k; renderPen(); }));
  document.getElementById("penGrid").innerHTML = memGrid(combos[penSel].list);
}

function renderBlog() {
  const p = pool(), inPool = new Set(p.map(m => m.name)), sums = {};
  Object.entries(BLOGIDX.memberCounts || {}).forEach(([key, n]) => {
    const name = key.split("|").pop();
    if (inPool.has(name)) sums[name] = (sums[name] || 0) + n;
  });
  const top = Object.entries(sums).sort((a, b) => b[1] - a[1]).slice(0, 15)
    .map(([name, n]) => ({ m: byName(name), val: `${n.toLocaleString()}件`, href: `${BASE}blog/?member=${encodeURIComponent(name)}` })).filter(x => x.m);
  document.getElementById("findBlog").textContent = top.length ? `1位は${top[0].m.name}の${top[0].val}。サカミチアが収集した記事の実数です。` : "";
  document.getElementById("blogRows").innerHTML = rankRows(top);
}

function renderCenter() {
  const top = pool().filter(m => (m.centerSongs || []).length)
    .sort((a, b) => b.centerSongs.length - a.centerSongs.length || a.name.localeCompare(b.name, "ja")).slice(0, 15)
    .map(m => ({ m, val: `${m.centerSongs.length}曲` }));
  document.getElementById("findCenter").textContent = top.length ? `最多は${top[0].m.name}の${top[0].val}。` : "";
  document.getElementById("centerRows").innerHTML = rankRows(top);
}

function renderAll() {
  const p = pool();
  document.getElementById("insCount").textContent = `対象は${p.length}人です`;
  renderHome(); renderPen(); renderBlog(); renderCenter();
}

async function initInsights() {
  [MEMBERS, META, PEN, PHOTOS, BLOGIDX] = await Promise.all([
    loadJSON("members.json"), loadJSON("member-meta.json"), loadJSON("penlight.json"),
    loadJSON("member-photos.json"), loadJSON("blogs/index.json")]);
  const groups = [...new Set(MEMBERS.map(m => m.group))];
  const order = ["乃木坂46", "櫻坂46", "日向坂46", "欅坂46"];
  groups.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  const box = document.getElementById("insGroups");
  box.innerHTML = [`<button type="button" class="ychip on" data-g="">すべて</button>`]
    .concat(groups.map(g => `<button type="button" class="ychip" data-g="${esc(g)}">${esc(g)}</button>`)).join("");
  box.querySelectorAll(".ychip").forEach(ch => ch.addEventListener("click", () => {
    groupSel = ch.dataset.g; homeSel = null; penSel = null;
    box.querySelectorAll(".ychip").forEach(c => c.classList.toggle("on", c === ch));
    renderAll();
  }));
  document.getElementById("insActiveOnly").addEventListener("change", (e) => { activeOnly = e.target.checked; homeSel = null; penSel = null; renderAll(); });
  renderAll();
}
document.addEventListener("DOMContentLoaded", initInsights);
