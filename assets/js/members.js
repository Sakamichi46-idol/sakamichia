// メンバーページ：206人の一覧・検索と、ブログ/楽曲/ライブを横断した詳細表示
const GROUPS = ["乃木坂46", "櫻坂46", "日向坂46", "欅坂46", "けやき坂46"];
const GCOL = { "乃木坂46": "#7e57c2", "櫻坂46": "#e77a9b", "日向坂46": "#5aa9d6", "欅坂46": "#5eba53", "けやき坂46": "#a4c639" };
let MEMBERS = [], PHOTOS = {}, BLOGS = {}, SONGS = [], FORMS = {}, MEMBERLIVE = {}, GAL = {}, META = {};
let fGroupSet = new Set(), fShowGrad = false, fQuery = "", fSort = "group";
let viewMode = "grid";
try { if (localStorage.getItem("sakamichia-members-view") === "list") viewMode = "list"; } catch (e) {}
// 15 スプリット表示：PC幅（1024px以上）ではカードのタップで右の詳細パネルに出し、遷移しない
let selectedName = null;
const splitMQ = window.matchMedia("(min-width: 1024px)");
function ageOf(b) {
  if (!b) return null;
  const now = new Date();
  let a = now.getFullYear() - b[0];
  const m = now.getMonth() + 1;
  if (m < b[1] || (m === b[1] && now.getDate() < b[2])) a--;
  return a;
}
function renderDetail() {
  const box = document.getElementById("mbDetail");
  if (!box) return;
  const m = MEMBERS.find(x => x.name === selectedName);
  if (!m) { box.innerHTML = `<p class="md-empty">メンバーを選ぶと、ここに詳しい情報が出ます。</p>`; return; }
  const lg = lastGroup(m);
  const url = mainPhotoURL(m.name);
  const meta = META[m.name] || {};
  const age = ageOf(meta.b);
  const centers = centerSongsOf(m.name), centersT = centerSongsOf(m.name, true);
  const shows = (MEMBERLIVE[m.name] || {}).shows || 0;
  const sl = slugOf(m.name);
  const genTxt = isExchange(m) ? "交換留学生（SKE48から）" : (m.gen ? m.gen + "期" : "");
  const rows = [
    ["所属", [lg, genTxt, m.graduated ? "卒業" : ""].filter(Boolean).join("・")],
    meta.b ? ["誕生日", `${meta.b[0]}年${meta.b[1]}月${meta.b[2]}日${age !== null ? `（${age}歳）` : ""}`] : null,
    meta.home ? ["出身地", meta.home] : null,
    ["ブログ", `${BLOGS[m.name] || 0}件`],
    ["センター曲", `表題曲${centersT.length}曲・全${centers.length}曲`],
    ["ライブ参加", `${shows}公演`],
  ].filter(Boolean);
  box.innerHTML =
    (url ? `<img class="md-photo" src="${esc(url)}" alt="">` : "")
    + `<p class="md-name">${esc(m.name)}</p>`
    + `<p class="md-sub">${esc(m.reading || "")}</p>`
    + `<dl class="md-rows">${rows.map(r => `<span class="md-line"><dt>${esc(r[0])}</dt><dd>${esc(r[1])}</dd></span>`).join("")}</dl>`
    + `<div class="md-btns">`
    + (sl ? `<a class="btn" href="${esc(sl)}/">メンバー詳細へ</a>` : "")
    + `<a class="btn sub" href="${BASE}blog/?member=${encodeURIComponent(m.name)}">ブログ</a>`
    + `<a class="btn sub" href="${BASE}songs/?member=${encodeURIComponent(m.name)}">参加曲</a>`
    + `<button type="button" class="btn sub" id="mdFav">${FAVS.has(m.name) ? "★ 推し登録済み（外す）" : "★ 推しに登録"}</button>`
    + `</div>`;
  const favBtn = document.getElementById("mdFav");
  if (favBtn) favBtn.addEventListener("click", () => {
    if (FAVS.has(m.name)) FAVS.delete(m.name); else FAVS.add(m.name);
    saveFavs(); render();
  });
}
function selectMember(name) {
  selectedName = name;
  document.querySelectorAll(".mb-card,.mb-row").forEach(c => c.classList.toggle("sel", c.dataset.name === name));
  renderDetail();
}
// グループは複数選択可（選んだグループのいずれかに所属していれば通す＝OR、空＝すべて）
const groupMatch = mm => !fGroupSet.size || (mm.groups || [mm.group]).some(g => fGroupSet.has(g));
// 期の複数選択プルダウン（値は期番号の文字列の Set、選択同士は OR、空＝すべての期）
const fGenSet = new Set(); let genMS = null;
// 推し登録：localStorage の "sakamichia-favs"（メンバー名の配列）でトップページと共有する
const FAV_KEY = "sakamichia-favs";
function loadFavs() {
  try {
    const v = JSON.parse(localStorage.getItem(FAV_KEY) || "[]");
    return new Set(Array.isArray(v) ? v.filter(x => typeof x === "string") : []);
  } catch (e) { return new Set(); }
}
let FAVS = loadFavs();
function saveFavs() { try { localStorage.setItem(FAV_KEY, JSON.stringify([...FAVS])); } catch (e) {} }
function photoURL(name) { const f = PHOTOS[name]; return f ? BASE + "assets/member-photos/" + f : ""; }
// メンバー個別ページのスラッグ（写真ファイル名が正）
function slugOf(name) { const f = PHOTOS[name]; return f ? f.replace(/\.jpg$/, "").replace(/_/g, "-") : ""; }
function galURL(name, f) { const p = PHOTOS[name]; if (!p) return ""; return BASE + "assets/member-gallery/" + p.replace(/\.jpg$/, "") + "/" + f; }
// メイン表示は常に最新の歴代アー写（ギャラリーの最後の1枚）。ギャラリーが無い人はプロフィール写真
function latestGal(name) { const g = GAL[name] || []; return g.length ? g[g.length - 1] : null; }
function mainPhotoURL(name) { const l = latestGal(name); return l ? galURL(name, l.f) : photoURL(name); }
function galCap(g, isLatest) { return `${g.t ? g.t : "アー写"}${g.y ? `（${g.y}年）` : ""}${isLatest ? "・最新" : ""}`; }
// 所属は「最後に所属していたグループ」で表す（改名・移籍の世代順で判定）
const ERA_RANK = { "けやき坂46": 1, "欅坂46": 2, "櫻坂46": 3, "日向坂46": 3, "乃木坂46": 0 };
function lastGroup(m) {
  const gs = (m.groups && m.groups.length) ? m.groups : [m.group];
  let best = m.group, br = -1;
  for (const g of gs) { const r = (g in ERA_RANK) ? ERA_RANK[g] : 0; if (r > br) { br = r; best = g; } }
  return best;
}
// 並び順の「グループ」は改名をまたぐ系統で見る（櫻坂46・欅坂46は同一系統、日向坂46・けやき坂46も同一系統）。
// 表示上の所属（lastGroup）は最後の所属のままだが、並びは系統→期→五十音とする
// （欅坂46時代に卒業した1期生が、櫻坂46の2期生より下に来ないようにするため）。
const FAMILY = { "乃木坂46": "乃木坂46", "櫻坂46": "櫻坂46", "欅坂46": "櫻坂46", "日向坂46": "日向坂46", "けやき坂46": "日向坂46" };
function familyOf(m) { const lg = lastGroup(m); return FAMILY[lg] || lg; }
const isExchange = m => m.name === "松井玲奈";   // SKE48からの交換留学生
const genKey = m => (m.gen > 0 ? m.gen : 99);    // 期なし（ポカ・交換留学生）はグループ内の最後尾
function centerSongsOf(name, titleOnly = false) {
  // Wセンターは「A・B」形式なので分割して判定し、時系列順（発売日→収録順）で返す
  return SONGS.filter(s => s.center && s.center.split("・").includes(name) && (!titleOnly || s.type === "表題曲"))
    .sort((a, b) => (a.date || "").localeCompare(b.date || "") || (a.ord || 0) - (b.ord || 0));
}
function cardHTML(m) {
  const url = mainPhotoURL(m.name);
  const lg = lastGroup(m);
  const ph = url ? `<img loading="lazy" src="${esc(url)}" alt="">` : `<span class="fm-initial" style="background:${GCOL[lg] || "#999"}">${esc(m.name.slice(0, 1))}</span>`;
  const genTxt = isExchange(m) ? "・交換留学生" : (m.gen ? "・" + m.gen + "期" : "");
  return `<button type="button" class="mb-card rv" data-name="${esc(m.name)}">${FAVS.has(m.name) ? `<span class="mb-fav" title="推し登録済み">★</span>` : ""}<span class="mb-photo">${ph}</span><span class="fm-name">${esc(m.name)}</span><span class="fm-sub">${esc(lg)}${genTxt}${m.graduated ? "・卒業" : ""}</span><span class="fm-sub">ブログ ${BLOGS[m.name] || 0}件</span></button>`;
}
function rowHTML(m) {
  const url = mainPhotoURL(m.name);
  const lg = lastGroup(m);
  const ph = url ? `<img loading="lazy" src="${esc(url)}" alt="">` : `<span class="fm-initial" style="background:${GCOL[lg] || "#999"}">${esc(m.name.slice(0, 1))}</span>`;
  const genTxt = isExchange(m) ? "・交換留学生" : (m.gen ? "・" + m.gen + "期" : "");
  return `<button type="button" class="mb-row rv" data-name="${esc(m.name)}"><span class="mb-photo">${ph}</span><span class="mr-main"><span class="mr-name">${esc(m.name)}</span><span class="mr-sub">${esc(lg)}${genTxt}${m.graduated ? "・卒業" : ""} ・ ブログ ${BLOGS[m.name] || 0}件</span></span>${FAVS.has(m.name) ? `<span class="mb-fav" title="推し登録済み">★</span>` : ""}</button>`;
}
function render() {
  saveState();
  let list = MEMBERS.filter(m =>
    (groupMatch(m))
    && (!fGenSet.size || fGenSet.has(String(m.gen)))
    && (fShowGrad || !m.graduated)
    && (!fQuery || m.name.includes(fQuery) || (m.reading || "").includes(fQuery)));
  const order = g => GROUPS.indexOf(g);
  if (fSort === "kana") list.sort((a, b) => (a.reading || a.name).localeCompare(b.reading || b.name, "ja"));
  else if (fSort === "blog") list.sort((a, b) => (BLOGS[b.name] || 0) - (BLOGS[a.name] || 0));
  else if (fSort === "center") list.sort((a, b) => centerSongsOf(b.name).length - centerSongsOf(a.name).length);
  else if (fSort === "centerT") list.sort((a, b) => centerSongsOf(b.name, true).length - centerSongsOf(a.name, true).length);
  else list.sort((a, b) => order(familyOf(a)) - order(familyOf(b)) || genKey(a) - genKey(b) || (a.reading || a.name).localeCompare(b.reading || b.name, "ja"));
  document.getElementById("mbCount").textContent = fShowGrad
    ? `${list.length}人`
    : `現役 ${list.length}人を表示中（全${MEMBERS.length}人）`;
  const grid = document.getElementById("mbGrid");
  grid.classList.toggle("as-list", viewMode === "list");
  const itemHTML = viewMode === "list" ? rowHTML : cardHTML;
  if (!list.length) {
    grid.innerHTML = `<p style="color:var(--muted)">条件に合うメンバーがいません。</p>`;
  } else if (fSort === "group") {
    // グループ・期生順のときは系統ごとに区切り見出しを入れる
    const FAMLABEL = { "乃木坂46": "乃木坂46", "櫻坂46": "櫻坂46・欅坂46", "日向坂46": "日向坂46・けやき坂46" };
    let html = "", lastFam = null;
    for (const m of list) {
      const fam = familyOf(m);
      if (fam !== lastFam) {
        lastFam = fam;
        html += `<div class="mb-sec" style="--page:${GCOL[fam] || "#999"}">${esc(FAMLABEL[fam] || fam)}</div>`;
      }
      html += itemHTML(m);
    }
    grid.innerHTML = html;
  } else {
    grid.innerHTML = list.map(itemHTML).join("");
  }
  grid.querySelectorAll(".mb-card,.mb-row").forEach(c => c.addEventListener("click", () => {
    if (splitMQ.matches) { selectMember(c.dataset.name); return; }
    const sl = slugOf(c.dataset.name); if (sl) location.href = sl + "/";
  }));
  // スプリット表示：選択中メンバーが一覧から外れたら先頭を選び直す
  if (splitMQ.matches) {
    if (!list.some(m => m.name === selectedName)) selectedName = list.length ? list[0].name : null;
    grid.querySelectorAll(".mb-card,.mb-row").forEach(c => c.classList.toggle("sel", c.dataset.name === selectedName));
    renderDetail();
  }
  enterOnce(grid);
}
function syncGenOptions() {
  // 選択肢は表示中グループに実在する期だけにし、無くなった期の選択は自動で外す（MS 側で剪定される）
  const gens = [...new Set(MEMBERS.filter(m => groupMatch(m)).map(m => m.gen).filter(g => g > 0))].sort((a, b) => a - b);
  if (genMS) genMS.setOptions(gens.map(g => ({ value: String(g), label: g + "期生" })));
}

// 絞り込み条件の保存・復元（ブログと同じ方式：一覧へ戻ったときに条件を保つ）
const SKEY="sakamichia-filters-members";
function saveState(){
  try{ localStorage.setItem(SKEY, JSON.stringify({g:[...fGroupSet], gen:[...fGenSet], grad:fShowGrad, q:fQuery, sort:fSort})); }catch(e){}
}
function loadState(){ try{ return JSON.parse(localStorage.getItem(SKEY)||"null"); }catch(e){ return null; } }
async function init() {
  document.getElementById("mbCount").textContent = "";
  document.getElementById("mbGrid").innerHTML = Array.from({ length: 12 }, () => `<div class="skel-card"><div class="skel skel-img"></div><div class="skel skel-line"></div><div class="skel skel-line short"></div></div>`).join("");
  MEMBERS = await loadJSON("members.json");
  PHOTOS = await loadJSON("member-photos.json");
  const bidx = await loadJSON("blogs/index.json");
  BLOGS = {};
  for (const [k, v] of Object.entries((bidx && bidx.memberCounts) || {})) {
    const nm = k.split("|").pop();           // キーは「グループ|名前」。複数グループ所属は合算
    BLOGS[nm] = (BLOGS[nm] || 0) + v;
  }
  SONGS = await loadJSON("songs.json");
  FORMS = await loadJSON("formations.json");
  MEMBERLIVE = await loadJSON("member-live.json");
  GAL = await loadJSON("member-galleries.json");
  META = await loadJSON("member-meta.json");
  if (!META || Array.isArray(META)) META = {};
  if (!GAL || Array.isArray(GAL)) GAL = {};
  if (!Array.isArray(MEMBERS)) MEMBERS = [];
  if (!Array.isArray(SONGS)) SONGS = [];
  if (!FORMS || Array.isArray(FORMS)) FORMS = {};
  if (!MEMBERLIVE || Array.isArray(MEMBERLIVE)) MEMBERLIVE = {};
  const chips = document.getElementById("mbGroups");
  const paintChips = () => chips.querySelectorAll("button").forEach(x =>
    x.classList.toggle("on", x.dataset.g === "all" ? !fGroupSet.size : fGroupSet.has(x.dataset.g)));
  chips.innerHTML = ["all", ...GROUPS].map(g =>
    `<button type="button" class="ychip" data-g="${g}">${g === "all" ? "すべて" : g}</button>`).join("");
  paintChips();
  chips.querySelectorAll("button").forEach(b => b.addEventListener("click", () => {
    if (b.dataset.g === "all") fGroupSet.clear();
    else if (fGroupSet.has(b.dataset.g)) fGroupSet.delete(b.dataset.g);
    else fGroupSet.add(b.dataset.g);
    fGenSet.clear(); syncGenOptions(); paintChips();
    render();
  }));
  genMS = createMultiSelect(document.getElementById("mbGenMS"), {
    allLabel: "すべての期", selected: fGenSet, ariaLabel: "期生",
    options: [], onChange: render
  });
  syncGenOptions();
  document.getElementById("mbQuery").addEventListener("input", e => { fQuery = e.target.value.trim(); render(); });
  // 検索サジェスト：名前・読みから候補を出す。卒業生が選ばれたら「卒業生も表示」を自動でオンにする
  attachSuggest(document.getElementById("mbQuery"), q => {
    const hits = t => kanaNorm(String(t || "").toLowerCase()).includes(kanaNorm(q.toLowerCase()));
    return MEMBERS.filter(m => hits(m.name) || hits(m.reading)).slice(0, 8).map(m => ({
      kind: "メンバー", cls: "member", label: m.name,
      sub: [lastGroup(m), m.gen ? m.gen + "期" : "", m.graduated ? "卒業" : ""].filter(Boolean).join(" ・ ")
    }));
  }, (it, input) => {
    const m = MEMBERS.find(x => x.name === it.label);
    if (m && m.graduated && !fShowGrad) { fShowGrad = true; document.getElementById("mbShowGrad").checked = true; }
    input.value = it.label; fQuery = it.label; render(); input.focus();
  });
  document.getElementById("mbShowGrad").addEventListener("change", e => { fShowGrad = e.target.checked; render(); });
  // 格子⇔一覧の切替（遷移100選「グリッド切り替え」）：選択は端末に保存する
  const paintViewBtns = () => {
    document.getElementById("mbViewGrid").classList.toggle("on", viewMode === "grid");
    document.getElementById("mbViewList").classList.toggle("on", viewMode === "list");
  };
  paintViewBtns();
  const setView = v => { viewMode = v; try { localStorage.setItem("sakamichia-members-view", v); } catch (e) {} paintViewBtns(); render(); };
  document.getElementById("mbViewGrid").addEventListener("click", () => setView("grid"));
  document.getElementById("mbViewList").addEventListener("click", () => setView("list"));
  document.getElementById("mbSort").addEventListener("input", e => { fSort = e.target.value; render(); });
  if (splitMQ.addEventListener) splitMQ.addEventListener("change", () => render());
  // 条件をリセット：グループ・期・卒業生表示・検索・並び替えをすべて初期状態に戻す
  document.getElementById("mbReset").addEventListener("click", () => {
    fGroupSet.clear(); fGenSet.clear(); fShowGrad = false; fQuery = ""; fSort = "group";
    document.getElementById("mbQuery").value = "";
    document.getElementById("mbShowGrad").checked = false;
    document.getElementById("mbSort").value = "group";
    paintChips();
    syncGenOptions();
    render();
  });
  // 保存済みの絞り込み条件を復元する
  const saved=loadState();
  if (saved) {
    (saved.g||[]).forEach(v=>fGroupSet.add(v));
    paintChips();
    syncGenOptions();
    (saved.gen||[]).forEach(v=>fGenSet.add(v));
    if (genMS) genMS.refresh();
    fShowGrad=!!saved.grad;
    document.getElementById("mbShowGrad").checked=fShowGrad;
    fQuery=saved.q||"";
    document.getElementById("mbQuery").value=fQuery;
    fSort=saved.sort||"group";
    document.getElementById("mbSort").value=fSort;
  }
  // ?member= の旧ディープリンクは個別ページへ引き継ぐ
  const q = new URLSearchParams(location.search).get("member");
  if (q && MEMBERS.some(m => m.name === q)) { location.replace(slugOf(q) + "/"); return; }
  render();
}
init();
