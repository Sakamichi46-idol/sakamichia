// サカミチア 共通処理：データ読み込み・カード描画・絞り込み
const BASE = document.body.dataset.base || "./";
// ダークモード：保存済みの選択を即時適用（切替はドロワー内のボタン）
const THEME_KEY = "sakamichia-theme";
function applyTheme(t) {
  if (t === "dark") document.documentElement.dataset.theme = "dark";
  else delete document.documentElement.dataset.theme;
  try { localStorage.setItem(THEME_KEY, t); } catch (e) {}
}
try { if (localStorage.getItem(THEME_KEY) === "dark") document.documentElement.dataset.theme = "dark"; } catch (e) {}
// 軽量モード：写真を小さく・アニメーションと先読みを止める（切替はドロワー内、切替時に再読み込み）
const LITE_KEY = "sakamichia-lite";
function applyLite(on) {
  if (on) document.documentElement.dataset.lite = "1";
  else delete document.documentElement.dataset.lite;
  try { localStorage.setItem(LITE_KEY, on ? "1" : "0"); } catch (e) {}
}
try { if (localStorage.getItem(LITE_KEY) === "1") document.documentElement.dataset.lite = "1"; } catch (e) {}
// 軽量版では、data-lite-text 属性のある要素を「簡潔で短い専用の文章」に差し替える。
// 文章量を減らす分、その短い文だけで内容が分かるようにするための仕組み。
// ※属性名は data-lite-text にすること（data-lite は <html> の dataset.lite と衝突する）
function applyLiteCopy() {
  if (document.documentElement.dataset.lite !== "1") return;
  document.querySelectorAll("[data-lite-text]").forEach(el => { el.textContent = el.getAttribute("data-lite-text"); });
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", applyLiteCopy);
else applyLiteCopy();
let loadFailShown = false;
function showLoadFail(){
  if(loadFailShown) return; loadFailShown = true;
  const el = document.createElement("div");
  el.className = "load-fail";
  el.textContent = "データを読み込めませんでした。通信環境を確認して、ページを再読み込みしてください。";
  document.body.appendChild(el);
}
async function loadJSON(name){
  try{
    const r = await fetch(BASE + "data/" + name);
    if(!r.ok){ showLoadFail(); return []; }
    return await r.json();
  }catch(e){ showLoadFail(); return []; }
}
// お知らせの年別シャード（data/news/index.json + y<year>.json）を新しい年から順に読み、
// 各年が揃うたびに onBatch(蓄積済みの全件) を呼ぶ。全期間版 news.json（6MB超）を
// 丸ごと読まずに段階的に表示・検索できるようにするための共通ローダー。
// シャードが無い場合は null を返す（呼び出し側で news.json にフォールバックする）。
async function loadNewsShards(onBatch){
  const idx = await loadJSON("news/index.json");
  if(!idx || !Array.isArray(idx.years) || !idx.years.length) return null;
  let all = [];
  for(const y of idx.years){
    const d = await loadJSON("news/y" + y + ".json");
    if(d && d.items && d.items.length){
      all = all.concat(d.items);
      if(onBatch) onBatch(all);
    }
  }
  return all;
}
function esc(s){return String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function groupChip(g){return g ? `<span class="chip g-${esc(g)}">${esc(g)}</span>` : "";}
function tags(list){return (list||[]).map(t=>`<span class="tag">${esc(t)}</span>`).join("");}
// カタカナをひらがなに寄せる（「アイシー」⇔「あいしー」のような表記ゆれを吸収する）。
// NFKCで半角カナ・全角英数も寄せる（ｱｲｼｰ／Ｉ などでも当たるように）
function kanaNorm(s){ return String(s ?? "").normalize("NFKC").replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60)); }
// リリースコードはデータ上の分類用に接頭辞が付く（K=欅坂46、S=櫻坂46、HK=けやき坂46）。
// ユーザーに見せる表示では接頭辞を外す（ユーザー要望 2026-11-03）。データ自体は変えない。
function relLabel(code){ return String(code || "").replace(/^(?:HK|K|S)(?=\d|Digital|BestAL|Unreleased)/, ""); }
function includesAll(hay, q){
  if(!q) return true;
  return kanaNorm(hay.toLowerCase()).includes(kanaNorm(q.toLowerCase()));
}
function itemText(parts){return parts.flat(Infinity).filter(Boolean).join(" ");}

// おみくじ（共通ロジック）：トップページとおみくじページで同じ結果になるよう共通化。
// 1日1回・結果は端末ごとの抽選で決まり、localStorage に保存して両ページで共有する。
const OMIKUJI_RANKS = ["大吉", "中吉", "小吉", "吉", "末吉", "凶", "大凶"];
// 出現ウェイト（合計100）：凶はたまに、大凶は滅多に出ない
const OMIKUJI_WEIGHTS = [16, 24, 24, 20, 10, 5, 1];
const OMIKUJI_MSGS = {
  "大吉": ["推しのブログ更新が早そう。通知の見逃しに注意。", "ライブ運も絶好調。チケット運が上がっています。", "推しの笑顔にたくさん出会える一日。"],
  "中吉": ["推しの懐かしい写真との出会いがありそう。写真ガチャがおすすめ。", "楽曲図鑑で新しい発見がありそう。", "推しの誕生日カウントダウンをチェックしてみて。"],
  "小吉": ["まったり推し活日和。ブログアーカイブの旅が吉。", "好きな曲を聴き返すと運気アップ。", "推しのセンター曲を聴くと良いことがありそう。"],
  "吉": ["焦らずマイペースに。推しは逃げません。", "年表を眺めると懐かしい記憶がよみがえりそう。", "今日は情報を集める日。お知らせチェックが吉。"],
  "末吉": ["運気はこれから上昇。モザイククイズで腕試しを。", "見逃しは明日取り戻せます。無理せず休息も大事。", "小さな幸運は夕方から。ブログの新着を待ってみて。"],
  "凶": ["今日は静かに推す日。無理せず、好きな曲を聴いて過ごして。", "見逃しがあっても大丈夫。アーカイブが待っています。", "運気は底打ち間近。明日に期待しましょう。"],
  "大凶": ["今日はお休みモードで。推し活は明日から本気出す。", "何をやっても裏目な日かも。懐かしいブログ記事でのんびりと。", "レアな大凶を引きました。逆に記念日です。"]
};
const OMIKUJI_KEY = "sakamichia-omikuji";
function omikujiTodayStr() { const n = new Date(); return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}-${String(n.getDate()).padStart(2, "0")}`; }
function omikujiLoad() {
  try { const v = JSON.parse(localStorage.getItem(OMIKUJI_KEY) || "null"); return (v && v.date === omikujiTodayStr() && v.name) ? v : null; } catch (e) { return null; }
}
function omikujiDraw(members) {
  let favs = [];
  try { const v = JSON.parse(localStorage.getItem("sakamichia-favs") || "[]"); if (Array.isArray(v)) favs = v.filter(x => typeof x === "string"); } catch (e) {}
  let pool = (members || []).filter(m => favs.includes(m.name));
  if (!pool.length) pool = (members || []).filter(m => !m.graduated);
  if (!pool.length) return null;
  // 端末ごとにランダムに引く（引いた結果はその日その端末に保存され、引き直しはできない）
  const m = pool[Math.floor(Math.random() * pool.length)];
  let rank = "吉";
  { let x = Math.random() * 100, acc = 0; for (let i = 0; i < OMIKUJI_RANKS.length; i++) { acc += OMIKUJI_WEIGHTS[i]; if (x < acc) { rank = OMIKUJI_RANKS[i]; break; } } }
  const msgs = OMIKUJI_MSGS[rank] || OMIKUJI_MSGS["吉"];
  return { date: omikujiTodayStr(), name: m.name, group: m.group, rank, msg: msgs[Math.floor(Math.random() * msgs.length)] };
}
function omikujiSave(res) { try { localStorage.setItem(OMIKUJI_KEY, JSON.stringify(res)); } catch (e) {} }

// クイズの自己ベスト（端末に保存）。quizBestSave は新記録のとき true を返す
function quizBest(key) { try { return +localStorage.getItem("sakamichia-best-" + key) || 0; } catch (e) { return 0; } }
function quizBestSave(key, score) { try { if (score > quizBest(key)) { localStorage.setItem("sakamichia-best-" + key, String(score)); return true; } } catch (e) {} return false; }

// 出題の重複回避（端末ごとの記録）：出題済みのIDを古い順に localStorage へ持ち、
// 未出題のものを優先して引く。未出題が足りない場合は、最も昔に出たものから補う
// （直近に出たものは最後まで避ける）。サーバーは使わず端末内だけで完結する。
function quizSeenGet(key) { try { const v = JSON.parse(localStorage.getItem("sakamichia-seen-" + key) || "[]"); return Array.isArray(v) ? v : []; } catch (e) { return []; } }
function quizSeenSave(key, arr) { try { localStorage.setItem("sakamichia-seen-" + key, JSON.stringify(arr.slice(-3000))); } catch (e) {} }
function quizSeenTouch(key, ids) {
  if (!ids || !ids.length) return;
  const uniq = [...new Set(ids)];
  quizSeenSave(key, quizSeenGet(key).filter(id => !uniq.includes(id)).concat(uniq));
}
// pool から n 件を重複回避つきで引く。idFn(item) が各 item の一意なIDを返す。
// 戻り値はランダム順で、引いた item は出題済みとして記録される。
function quizPick(key, pool, n, idFn) {
  const seen = quizSeenGet(key), seenSet = new Set(seen);
  const fresh = pool.filter(it => !seenSet.has(idFn(it)));
  const shuf = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  let picks;
  if (fresh.length >= n) {
    picks = shuf(fresh).slice(0, n);
  } else {
    picks = [...fresh];
    const byId = new Map(pool.map(it => [idFn(it), it]));
    for (const id of seen) { // 記録は古い順：最も昔に出たものから補う
      if (picks.length >= n) break;
      const it = byId.get(id);
      if (it && !picks.includes(it)) picks.push(it);
    }
    if (picks.length < n) picks = picks.concat(shuf(pool.filter(it => !picks.includes(it))).slice(0, n - picks.length));
    picks = shuf(picks);
  }
  quizSeenTouch(key, picks.map(idFn));
  return picks;
}

// ゲーム結果の画像共有（共通）：結果カード画像（1200x630）を作って共有/保存する
async function shareScoreImage(opts, btn) {
  const lines = (opts.cond ? [opts.cond, ...(opts.lines || [])] : (opts.lines || [])).slice(0, 12);
  const H = Math.max(630, 392 + lines.length * 40 + 64);
  const cv = document.createElement("canvas"); cv.width = 1200; cv.height = H;
  const ctx = cv.getContext("2d");
  ctx.fillStyle = "#faf9fb"; ctx.fillRect(0, 0, 1200, H);
  // ロゴの三色（縦分割・単色のみ、グラデーションなし）
  ["#7e57c2", "#e77a9b", "#5aa9d6"].forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(64 + i * 26, 56, 26, 74); });
  ctx.fillStyle = "#2b2430"; ctx.textBaseline = "alphabetic";
  ctx.font = "900 44px 'Hiragino Maru Gothic ProN','Hiragino Sans',sans-serif";
  ctx.fillText("サカミチア", 172, 112);
  ctx.font = "700 40px 'Hiragino Maru Gothic ProN','Hiragino Sans',sans-serif";
  ctx.fillText(opts.game || "", 64, 208);
  ctx.font = "900 92px 'Hiragino Maru Gothic ProN','Hiragino Sans',sans-serif";
  ctx.fillStyle = "#7e57c2";
  ctx.fillText(opts.score || "", 64, 322);
  ctx.fillStyle = "#2b2430";
  lines.forEach((ln, i) => {
    const s = String(ln);
    ctx.font = "400 30px 'Hiragino Sans',sans-serif";
    const w = ctx.measureText(s).width;
    if (w > 1072) ctx.font = `400 ${Math.max(18, Math.floor(30 * 1072 / w))}px 'Hiragino Sans',sans-serif`;
    ctx.fillText(s, 64, 392 + i * 40);
  });
  ctx.fillStyle = "#7a7080"; ctx.font = "400 26px 'Hiragino Sans',sans-serif";
  ctx.fillText("sakamichia.pages.dev", 64, H - 44);
  const blob = await new Promise(r => cv.toBlob(r, "image/png"));
  const fileName = "sakamichia-result.png";
  const shareText = opts.text || `サカミチア「${opts.game || ""}」で${opts.score || ""}でした${opts.cond ? `（${opts.cond}）` : ""}。`;
  if (blob && navigator.canShare) {
    const file = new File([blob], fileName, { type: "image/png" });
    if (navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: "サカミチア", text: withShareTag(shareText) }); return; } catch (e) { /* キャンセル時は何もしない */ return; }
    }
  }
  if (blob) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = fileName; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    if (btn) { const t = btn.textContent; btn.textContent = "画像を保存しました"; setTimeout(() => { btn.textContent = t; }, 1800); }
    return;
  }
  shareContent({ text: shareText }, btn);
}

// 検索サジェスト共通部品：入力の下に候補ドロップダウンを出す（Google式）。
// attachSuggest(input, provider, onPick)
//   provider(q) -> [{label, sub, kind, cls}]（最大8件まで表示）
//   onPick(item, input) -> 候補を選んだときの処理
// 日本語入力の変換中（composition中）は候補を更新せず、変換確定後にだけ出す。
function attachSuggest(input, provider, onPick){
  if(!input || input.dataset.sgAttached) return;
  input.dataset.sgAttached="1";
  input.setAttribute("autocomplete","off");
  const wrap=document.createElement("span"); wrap.className="sg-wrap";
  input.parentNode.insertBefore(wrap, input); wrap.appendChild(input);
  const box=document.createElement("div"); box.className="suggest sg-box"; box.hidden=true; wrap.appendChild(box);
  let items=[], active=-1, composing=false;
  function close(){ box.hidden=true; items=[]; active=-1; }
  function render(){
    if(composing) return;
    const q=input.value.trim();
    if(!q){ close(); return; }
    items=(provider(q)||[]).slice(0,8);
    if(!items.length){ close(); return; }
    box.innerHTML=items.map((it,i)=>`<button type="button" class="sg-row sg-item${i===active?" on":""}" data-i="${i}">${it.kind?`<span class="sg-kind sg-${esc(it.cls||"member")}">${esc(it.kind)}</span>`:""}<span class="sg-label">${esc(it.label)}</span>${it.sub?`<span class="sg-sub">${esc(it.sub)}</span>`:""}</button>`).join("");
    box.hidden=false;
    box.querySelectorAll(".sg-item").forEach(b=>b.addEventListener("mousedown",e=>{ e.preventDefault(); pick(+b.dataset.i); }));
  }
  function pick(i){ const it=items[i]; if(!it) return; close(); onPick(it, input); }
  input.addEventListener("input", render);
  input.addEventListener("focus", render);
  input.addEventListener("compositionstart", ()=>{ composing=true; });
  input.addEventListener("compositionend", ()=>{ composing=false; render(); });
  input.addEventListener("keydown", e=>{
    if(box.hidden || !items.length) return;
    if(e.key==="ArrowDown"){ e.preventDefault(); active=Math.min(active+1, items.length-1); render(); }
    else if(e.key==="ArrowUp"){ e.preventDefault(); active=Math.max(active-1, 0); render(); }
    else if(e.key==="Enter"){ if(active>=0){ e.preventDefault(); pick(active); } }
    else if(e.key==="Escape"){ close(); }
  });
  input.addEventListener("blur", ()=>setTimeout(close, 120));
}

// 共有文には必ずハッシュタグ「#サカミチア」を末尾に付ける（既に含まれていれば二重に付けない）
function withShareTag(text, url){
  let t=(text||"").trim();
  let link=url||"";
  const m=t.match(/https:\/\/sakamichia\.pages\.dev[^\s]*/);
  if(m){ if(!link) link=m[0]; t=t.replace(m[0],"").trim(); }
  t=t.replace(/#サカミチア/g,"").replace(/[ \t]{2,}/g," ").trim();
  if(!link){ try{ link=location.origin+location.pathname; }catch(e){ link="https://sakamichia.pages.dev/"; } }
  return (t ? t+" " : "")+"#サカミチア "+link;
}

// 共有：対応環境では共有シートを開き、なければクリップボードへコピーする
async function shareContent(data, btn){
  const fallbackText=(data.text||"").trim() ? data.text : (document.title.split("|").map(s=>s.trim()).filter(p=>p && p!=="サカミチア")[0]||"");
  const payload={title:data.title||document.title, text:withShareTag(fallbackText, data.url)};
  if(navigator.share){
    try{ await navigator.share(payload); }catch(e){ /* キャンセル時は何もしない */ }
    return;
  }
  try{
    await navigator.clipboard.writeText(payload.text);
    if(btn){ const t=btn.textContent; btn.textContent="コピーしました"; setTimeout(()=>{btn.textContent=t;},1800); }
  }catch(e){ if(btn){ const t=btn.textContent; btn.textContent="コピーできませんでした"; setTimeout(()=>{btn.textContent=t;},1800); } }
}

// 複数選択プルダウン（フィルター用共通部品）：ボタン風トリガーを押すとチェックボックス一覧が開く。
// 閉じた状態では「すべて（allLabel）」「（1件だけならその名前）」「◯件選択中」の要約を出す。
// 選択は selected（Set、値は文字列）で保持し、空＝すべて扱い。項目同士は OR 条件で使う想定。
// チェック操作と「選択をクリア」は onChange を発火するが、setOptions / clear / setValues は
// 発火しない（選択の復元やリセットはページ側の描画フローに委ねるため）。
let MSEL_OPEN = null;
function createMultiSelect(mount, cfg){
  if(!mount) return null;
  cfg = cfg || {};
  const allLabel = cfg.allLabel || "すべて";
  const selected = cfg.selected || new Set();
  let options = [];
  mount.classList.add("msel");
  mount.innerHTML =
    `<button type="button" class="msel-btn" aria-haspopup="true" aria-expanded="false"><span class="msel-sum"></span><span class="msel-caret">▼</span></button>`
    + `<div class="msel-pop" hidden><div class="msel-pop-head"><span class="msel-state"></span><button type="button" class="msel-clear">選択をクリア</button></div><div class="msel-list"></div></div>`;
  const btn = mount.querySelector(".msel-btn"), pop = mount.querySelector(".msel-pop"),
        list = mount.querySelector(".msel-list"), sum = mount.querySelector(".msel-sum"),
        state = mount.querySelector(".msel-state");
  if(cfg.ariaLabel) btn.setAttribute("aria-label", cfg.ariaLabel);
  function refresh(){
    if(!selected.size) sum.textContent = allLabel;
    else if(selected.size === 1){
      const v = [...selected][0], o = options.find(x => String(x.value) === v);
      sum.textContent = o ? o.label : v;
    } else sum.textContent = `${selected.size}件選択中`;
    btn.classList.toggle("has", selected.size > 0);
    state.textContent = selected.size ? `${selected.size}件選択中` : "すべて（未選択）";
    list.querySelectorAll(".msel-opt").forEach(lab => {
      const on = selected.has(lab.dataset.v);
      lab.classList.toggle("on", on);
      const cb = lab.querySelector("input"); if(cb) cb.checked = on;
    });
  }
  function buildList(){
    list.innerHTML = options.map(o =>
      `<label class="msel-opt" data-v="${esc(String(o.value))}"><input type="checkbox" value="${esc(String(o.value))}"><span>${esc(o.label)}</span></label>`).join("");
    list.querySelectorAll("input").forEach(cb => cb.addEventListener("change", () => {
      if(cb.checked) selected.add(cb.value); else selected.delete(cb.value);
      refresh();
      if(cfg.onChange) cfg.onChange();
    }));
    refresh();
  }
  function close(){
    if(pop.hidden) return;
    pop.hidden = true;
    btn.setAttribute("aria-expanded", "false");
    if(MSEL_OPEN === api) MSEL_OPEN = null;
  }
  function open(){
    if(MSEL_OPEN && MSEL_OPEN !== api) MSEL_OPEN.close();
    pop.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    MSEL_OPEN = api;
    // 画面右端ではみ出す場合はポップオーバーを右寄せに切り替える
    pop.classList.remove("right");
    pop.style.left = "";
    const r = pop.getBoundingClientRect();
    if(r.right > window.innerWidth - 8){
      pop.classList.add("right");
      // 右寄せで今度は左端がはみ出す場合は、画面の左端に合わせてずらす
      if(pop.getBoundingClientRect().left < 8){
        pop.classList.remove("right");
        pop.style.left = Math.round(8 - mount.getBoundingClientRect().left) + "px";
      }
    }
  }
  btn.addEventListener("click", e => { e.stopPropagation(); if(pop.hidden) open(); else close(); });
  pop.addEventListener("click", e => e.stopPropagation());
  mount.querySelector(".msel-clear").addEventListener("click", () => {
    if(!selected.size) return;
    selected.clear(); refresh();
    if(cfg.onChange) cfg.onChange();
  });
  document.addEventListener("click", close);
  document.addEventListener("keydown", e => { if(e.key === "Escape") close(); });
  const api = { el: mount, selected, refresh, close,
    setOptions(opts){
      options = opts || [];
      const ok = new Set(options.map(o => String(o.value)));
      [...selected].forEach(v => { if(!ok.has(v)) selected.delete(v); });
      buildList();
    },
    clear(){ selected.clear(); refresh(); },
    setValues(vals){ selected.clear(); (vals || []).forEach(v => selected.add(String(v))); refresh(); }
  };
  api.setOptions(cfg.options || []);
  return api;
}

// 個別ページの戻りリンク（data-backlink）：サイト内の別のページから来た場合は
// 一覧固定ではなく「前のページに戻る」にする（一覧から来た場合と直接アクセスは
// そのまま一覧へ）。来たページそのものへの再読み込み等は対象外。
document.addEventListener("DOMContentLoaded",()=>{
  const link=document.querySelector("a[data-backlink]");
  if(!link) return;
  let ref=null;
  try{ ref=document.referrer?new URL(document.referrer):null; }catch(e){}
  if(!ref||ref.origin!==location.origin) return;
  const fallback=new URL(link.getAttribute("href"), location.href);
  if(ref.pathname===fallback.pathname||ref.pathname===location.pathname) return;
  link.textContent="← 前のページに戻る";
  link.addEventListener("click",e=>{ e.preventDefault(); history.back(); });
});

// グループ絞り込みに連動して、ページの差し色をそのグループの色に切り替える
document.addEventListener("DOMContentLoaded",()=>{
  const sel=document.getElementById("group");
  if(!sel) return;
  const apply=()=>{document.body.dataset.group=sel.value||"";};
  sel.addEventListener("input",apply);
  sel.addEventListener("change",apply);
  apply();
});

// PWA：マニフェストを差し込み、サービスワーカーを登録する（全ページ共通）
(function(){
  if(!document.querySelector('link[rel="manifest"]')){
    const l=document.createElement("link");
    l.rel="manifest";l.href=BASE+"manifest.webmanifest";
    document.head.appendChild(l);
  }
  if("serviceWorker" in navigator){
    // 更新版のSWが有効になったら知らせる。JS/CSSは stale-while-revalidate のため、
    // 開いているページは旧版のまま動き続ける（「直したのに見えない」の一因）。
    // 初回登録時は controller が無いので通知しない。
    const hadController = !!navigator.serviceWorker.controller;
    let updateShown = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController || updateShown) return;
      updateShown = true;
      const bar = document.createElement("div");
      bar.className = "update-toast";
      bar.innerHTML = `<span>サイトが更新されました</span><button type="button">再読み込み</button>`;
      bar.querySelector("button").addEventListener("click", () => location.reload());
      document.body.appendChild(bar);
    });
    window.addEventListener("load",()=>{
      navigator.serviceWorker.register(BASE+"sw.js").catch(()=>{});
    });
  }
})();

// スマホ用ボトムナビ（画面下の固定タブバー。表示はCSS側でモバイル幅のみ）
document.addEventListener("DOMContentLoaded",()=>{
  if(document.querySelector(".bottomnav")) return;
  const seg=(location.pathname.split("/").filter(Boolean)[0]||"");
  const activeKey = seg==="" ? "home"
    : seg==="blog" ? "blog"
    : seg==="members" ? "members"
    : seg==="live" ? "live"
    : (seg==="games"||seg==="formation"||seg==="setlist") ? "games"
    : "";
  const ICONS={
    home:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v9.5h13V10"/><path d="M9.5 19.5v-5h5v5"/></svg>',
    blog:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.5A1.5 1.5 0 0 0 5 19.5z"/><path d="M5 19.5A1.5 1.5 0 0 1 6.5 18H19v3H6.5"/><path d="M9 7.5h6.5M9 11h6.5"/></svg>',
    members:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="3.6"/><path d="M5 20c.8-3.4 3.6-5 7-5s6.2 1.6 7 5"/></svg>',
    live:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h13A1.5 1.5 0 0 1 20 8.5v2a2.5 2.5 0 0 0 0 5v2a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5v-2a2.5 2.5 0 0 0 0-5z"/><path d="M13.5 7v2M13.5 11v2M13.5 15v2" stroke-dasharray="0.5 2.6"/></svg>',
    games:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><circle cx="9" cy="9" r="0.6" fill="currentColor"/><circle cx="15" cy="9" r="0.6" fill="currentColor"/><circle cx="12" cy="12" r="0.6" fill="currentColor"/><circle cx="9" cy="15" r="0.6" fill="currentColor"/><circle cx="15" cy="15" r="0.6" fill="currentColor"/></svg>'
  };
  const ITEMS=[
    {key:"home", label:"ホーム", href:BASE},
    {key:"blog", label:"ブログ", href:BASE+"blog/"},
    {key:"members", label:"メンバー", href:BASE+"members/"},
    {key:"live", label:"ライブ", href:BASE+"live/"},
    {key:"games", label:"遊ぶ", href:BASE+"games/"}
  ];
  const nav=document.createElement("nav");
  nav.className="bottomnav";nav.setAttribute("aria-label","メインナビゲーション");
  nav.innerHTML=ITEMS.map(it=>
    `<a href="${it.href}"${it.key===activeKey?' class="on" aria-current="page"':""}>${ICONS[it.key]}<span>${it.label}</span></a>`
  ).join("");
  document.body.appendChild(nav);
  document.body.classList.add("has-bnav");
  // 04 タブ切り替え：選択中タブへ下線（インジケーター）を滑らせる。
  // 前のページでいたタブ位置から滑ってくるよう、遷移元は sessionStorage に残す。
  const activeIdx=ITEMS.findIndex(it=>it.key===activeKey);
  if(activeIdx>=0){
    const ind=document.createElement("span");
    ind.className="bnav-ind";ind.setAttribute("aria-hidden","true");
    nav.appendChild(ind);
    const links=[...nav.querySelectorAll("a")];
    const place=(idx,animate)=>{
      const a=links[idx]; if(!a) return;
      ind.style.width=a.offsetWidth+"px";
      ind.style.transition=animate?"transform .32s cubic-bezier(.32,.72,.24,1)":"none";
      ind.style.transform=`translateX(${a.offsetLeft}px)`;
    };
    let from=activeIdx;
    try{ const v=parseInt(sessionStorage.getItem("sakamichia-bnav-from")||"",10); if(Number.isInteger(v)&&v>=0&&v<ITEMS.length) from=v; }catch(e){}
    place(from,false);
    requestAnimationFrame(()=>requestAnimationFrame(()=>place(activeIdx,true)));
    links.forEach((a,i)=>a.addEventListener("click",()=>{
      try{
        sessionStorage.setItem("sakamichia-bnav-from",String(activeIdx));
        if(i!==activeIdx) sessionStorage.setItem("sakamichia-bnav-dir",JSON.stringify({from:activeIdx,to:i}));
      }catch(e){}
    }));
    window.addEventListener("resize",()=>place(activeIdx,false));
  }
  // トップへ戻るボタン（長くスクロールしたときだけ出す）
  const toTop = document.createElement("button");
  toTop.type = "button"; toTop.className = "toTop"; toTop.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 15l7-7 7 7"/></svg>'; toTop.setAttribute("aria-label", "トップへ戻る");
  toTop.addEventListener("click", () => window.scrollTo({ top: 0, behavior: document.documentElement.dataset.lite === "1" ? "auto" : "smooth" }));
  document.body.appendChild(toTop);
  let ticking = false;
  window.addEventListener("scroll", () => {
    if (ticking) return; ticking = true;
    requestAnimationFrame(() => { toTop.classList.toggle("show", window.scrollY > 300); ticking = false; });
  }, { passive: true });
});

// 推しフローティングボタン：推し登録（localStorage "sakamichia-favs"）があるときだけ、
// スマホ右下に推しの丸い写真を出す（日向坂公式のポカアイコン寄り：大きめ・枠なし・影なし）。
// ページ表示の約1秒後に下からぴょこっと弾んで現れ、写真タップでメニュー
// （最新ブログ／ブログ一覧／写真一覧／参加曲／メンバー詳細／次の推しへ／非表示にする）を開く。非表示は誤タップ
// 防止のためメニュー内からのみ行い、セッション内は再表示しない。45秒ローテーションは
// 従来どおり。表示範囲（768px以下だけ）・登場アニメ・ボトムナビとの重なり・
// ドラフト指名バー表示中の退避は style.css 側で制御する。
document.addEventListener("DOMContentLoaded",()=>{
  if (document.documentElement.dataset.lite === "1") return;  // 軽量モードでは推しフローティングを出さない
  let favs=[];
  try{
    const v=JSON.parse(localStorage.getItem("sakamichia-favs")||"[]");
    if(Array.isArray(v)) favs=v.filter(x=>typeof x==="string"&&x);
  }catch(e){}
  if(!favs.length) return;  // 推し未登録の訪問者にはデータを読ませない
  const DISMISS_KEY="sakamichia-favfloat-dismissed";
  try{ if(sessionStorage.getItem(DISMISS_KEY)) return; }catch(e){}
  Promise.all([loadJSON("member-photos.json"),loadJSON("member-latest.json")]).then(([photos,latest])=>{
    // 推し写真：歴代アー写から選んだ1枚（localStorage "sakamichia-fav-photos"：{名前: ギャラリーのファイル名}）。
    // 設定があるメンバーは、プロフィール写真ではなくギャラリーのその写真を出す（members.js の galURL と同じ組み立て）。
    let favPhotos={};
    try{
      const v=JSON.parse(localStorage.getItem("sakamichia-fav-photos")||"{}");
      if(v&&typeof v==="object"&&!Array.isArray(v))
        for(const k of Object.keys(v)) if(typeof v[k]==="string"&&v[k]) favPhotos[k]=v[k];
    }catch(e){}
    const photosMap=(photos&&!Array.isArray(photos))?photos:{};
    const profileOf=name=>{
      const f=photosMap[name];
      return f?BASE+"assets/member-photos/"+f:"";
    };
    const latestOf=name=>{
      const arr=(latest&&!Array.isArray(latest))?latest[name]:null;
      return (Array.isArray(arr)&&arr.length)?arr[0]:null;
    };
    // 写真のある推しを登録順に候補化する（推し写真が設定されていればギャラリー写真を優先）
    const cands=[];
    for(const name of favs){
      const prof=profileOf(name);
      if(!prof) continue;
      const setF=favPhotos[name];
      const galSrc=setF?BASE+"assets/member-gallery/"+photosMap[name].replace(/\.jpg$/,"")+"/"+setF:"";
      cands.push({name, prof, galSrc, article:latestOf(name)});
    }
    if(!cands.length) return;  // 写真のある推しがいない場合は出さない
    const srcOf=c=>c.galSrc||c.prof;
    const hrefOf=c=>c.article
      ? BASE+"blog/?open="+encodeURIComponent(c.article.id)
      : BASE+"blog/?member="+encodeURIComponent(c.name);
    const memberHrefOf=c=>BASE+"members/?member="+encodeURIComponent(c.name);
    const blogListHrefOf=c=>BASE+"blog/?member="+encodeURIComponent(c.name);
    // 写真一覧はブログの写真ウォール（blog.js の ?view=photos 深リンク）をそのメンバーで絞って開く
    const photosHrefOf=c=>blogListHrefOf(c)+"&view=photos";
    // 参加曲は楽曲図鑑の ?member= 深リンク（songs.js が formations の参加メンバーで絞る）
    const songsHrefOf=c=>BASE+"songs/?member="+encodeURIComponent(c.name);
    // 初期表示は現行ルール：最新記事が最も新しい推し（同点・記事なしは登録順を優先）
    let cur=cands[0];
    for(const c of cands){
      if(c.article&&(!cur.article||String(c.article.date)>String(cur.article.date))) cur=c;
    }
    const wrap=document.createElement("div");
    wrap.className="favfloat";
    wrap.innerHTML=
      `<div class="favfloat-menu">`
      +`<a class="favfloat-item" data-act="blog" href="">最新ブログ</a>`
      +`<a class="favfloat-item" data-act="blogs" href="">ブログ一覧</a>`
      +`<a class="favfloat-item" data-act="photos" href="">写真一覧</a>`
      +`<a class="favfloat-item" data-act="songs" href="">参加曲</a>`
      +`<a class="favfloat-item" data-act="member" href="">メンバー詳細</a>`
      +(cands.length>=2?`<button type="button" class="favfloat-item" data-act="next">次の推しへ</button>`:"")
      +`<button type="button" class="favfloat-item" data-act="hide">非表示にする</button>`
      +`</div>`
      +`<button type="button" class="favfloat-main" aria-label="" aria-haspopup="true" aria-expanded="false"><img src="" alt=""></button>`;
    const mainBtn=wrap.querySelector(".favfloat-main");
    const img=wrap.querySelector("img");
    const blogItem=wrap.querySelector('[data-act="blog"]');
    const blogsItem=wrap.querySelector('[data-act="blogs"]');
    const photosItem=wrap.querySelector('[data-act="photos"]');
    const songsItem=wrap.querySelector('[data-act="songs"]');
    const memberItem=wrap.querySelector('[data-act="member"]');
    const nextItem=wrap.querySelector('[data-act="next"]');
    const show=c=>{
      cur=c;
      blogItem.href=hrefOf(c);
      blogsItem.href=blogListHrefOf(c);
      photosItem.href=photosHrefOf(c);
      songsItem.href=songsHrefOf(c);
      memberItem.href=memberHrefOf(c);
      mainBtn.setAttribute("aria-label",c.name+"のメニューを開く");
      // 推し写真のファイルが見つからない場合はプロフィール写真にフォールバックする
      img.onerror=()=>{ if(c.galSrc){ c.galSrc=""; img.src=c.prof; } };
      img.src=srcOf(c);
    };
    show(cur);
    // 交代に備えて全候補の写真を先読みしておく
    for(const c of cands){ const pre=new Image(); pre.src=srcOf(c); }
    // ローテーション：推しが2人以上いれば45秒ごとにフェードで交代する。
    // 全員を一巡してからシャッフルし直し、同じ人が連続しないようにする。
    let closed=false, menuOpen=false, timer=null, fadeTimer=null, enterTimer=null, cycle=[], idx=0;
    const shuffled=a=>{ const r=a.slice(); for(let i=r.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [r[i],r[j]]=[r[j],r[i]]; } return r; };
    cycle=[cur].concat(shuffled(cands.filter(c=>c!==cur)));  // 最初の巡回は初期表示の人から始める
    idx=1;
    const pickNext=()=>{
      if(idx>=cycle.length){
        cycle=shuffled(cands);
        if(cycle.length>1&&cycle[0]===cur){ const t=cycle[0]; cycle[0]=cycle[1]; cycle[1]=t; }
        idx=0;
      }
      return cycle[idx++];
    };
    const swapTo=nxt=>{
      if(!nxt||nxt===cur) return;
      wrap.style.opacity="0";
      if(fadeTimer) clearTimeout(fadeTimer);
      fadeTimer=setTimeout(()=>{ if(!closed){ show(nxt); wrap.style.opacity="1"; } },460);
    };
    const advance=()=>{
      if(closed||menuOpen) return;
      swapTo(pickNext());
    };
    const startTimer=()=>{ if(!closed&&!menuOpen&&!document.hidden&&cands.length>=2&&!timer) timer=setInterval(advance,45000); };
    const stopTimer=()=>{ if(timer){ clearInterval(timer); timer=null; } };
    // メニューの開閉：開いている間はローテーションを一時停止する
    const setMenu=open=>{
      if(closed) return;
      menuOpen=open;
      wrap.classList.toggle("open",open);
      mainBtn.setAttribute("aria-expanded",String(open));
      if(open) stopTimer(); else startTimer();
    };
    mainBtn.addEventListener("click",()=>setMenu(!menuOpen));
    // メニュー外をタップしたら閉じる
    document.addEventListener("click",e=>{
      if(menuOpen&&e.target&&!wrap.contains(e.target)) setMenu(false);
    });
    // 「次の推しへ」：その場で次の推しに切り替えてメニューを閉じ、ローテーションのタイマーをリセットする
    if(nextItem) nextItem.addEventListener("click",()=>{
      setMenu(false);
      swapTo(pickNext());
      stopTimer(); startTimer();
    });
    startTimer();
    // タブが非表示の間はタイマーを止め、戻ってきたら再開する
    document.addEventListener("visibilitychange",()=>{
      if(document.hidden) stopTimer(); else startTimer();
    });
    // 「非表示にする」：要素を消してセッション内は再表示しない（タイマー類も全て止める）
    wrap.querySelector('[data-act="hide"]').addEventListener("click",()=>{
      closed=true;
      stopTimer();
      if(fadeTimer){ clearTimeout(fadeTimer); fadeTimer=null; }
      if(enterTimer){ clearTimeout(enterTimer); enterTimer=null; }
      wrap.remove();
      document.body.classList.remove("has-favfloat");
      try{ sessionStorage.setItem(DISMISS_KEY,"1"); }catch(e){}
    });
    document.body.appendChild(wrap);
    document.body.classList.add("has-favfloat");
    // 登場アニメーション：約1秒後に表示クラスを付けて下からぴょこっと弾ませる（アニメ自体はCSS側）
    enterTimer=setTimeout(()=>{ if(!closed) wrap.classList.add("favfloat-in"); },1000);
  }).catch(()=>{});
});

// ヘッダーのメニューを「≡ボタン＋右サイドドロワー」に置き換える（旧サイト『坂道日和』方式）
document.addEventListener("DOMContentLoaded",()=>{
  const bar=document.querySelector("header.site .nav");
  const nav=bar?bar.querySelector("nav"):null;
  if(!bar||!nav) return;
  const links=[...nav.querySelectorAll("a")];
  if(!links.length) return;
  const btn=document.createElement("button");
  btn.type="button";btn.className="menu-btn";btn.textContent="≡";
  btn.setAttribute("aria-label","メニューを開く");btn.setAttribute("aria-expanded","false");
  bar.appendChild(btn);
  const scrim=document.createElement("div");scrim.className="scrim";
  const drawer=document.createElement("aside");
  drawer.className="drawer";drawer.setAttribute("aria-label","サイトメニュー");drawer.setAttribute("aria-hidden","true");
  const logo=document.querySelector("header.site .logo");
  const head=document.createElement("div");head.className="drawer-head";
  if(logo){const l=document.createElement("a");l.className="logo";l.href=logo.getAttribute("href");l.innerHTML=logo.innerHTML;head.appendChild(l);}
  const close=document.createElement("button");
  close.type="button";close.className="drawer-close";close.textContent="×";close.setAttribute("aria-label","メニューを閉じる");
  head.appendChild(close);drawer.appendChild(head);
  const list=document.createElement("nav");list.className="drawer-links";
  // 4カテゴリ型の階層でドロワーを構成する：ホーム／調べる／遊ぶ／作る／お知らせ（2026-11-05決定）
  const NAV_GROUPS=[
    {label:"調べる", keys:["songs/","live/","blog/","members/"], extras:[["tenure/","在籍日数ランキング"],["formation-history/","フォーメーションの変遷"],["penlight/","サイリウムカラー"],["links/","公式リンク集"]]},
    {label:"遊ぶ", keys:["games/"], extras:[["games/penlight-quiz/","サイリウムクイズ"]]},
    {label:"作る", keys:["formation/","setlist/"], extras:[["my-lives/","参戦記録"],["my-nine/","私を構成する9人・9曲"]]},
  ];
  const items=links.map(a=>{
    let path="/";
    try{ path=new URL(a.getAttribute("href"), location.href).pathname; }catch(e){}
    return {a, path};
  });
  const keyOf=it=>it.path==="/"?"/":(it.path.replace(/\/$/,"").split("/").pop()+"/");
  const used=new Set();
  const appendLink=it=>{
    const c=document.createElement("a");
    c.href=it.a.getAttribute("href");c.textContent=it.a.textContent;
    if(it.a.classList.contains("on"))c.className="on";
    list.appendChild(c);used.add(it);
  };
  items.filter(it=>keyOf(it)==="/").forEach(appendLink);
  for(const g of NAV_GROUPS){
    const members=g.keys.map(k=>items.find(it=>keyOf(it)===k)).filter(Boolean);
    const extras=g.extras||[];
    if(!members.length && !extras.length) continue;
    const h=document.createElement("div");h.className="drawer-glabel";h.textContent=g.label;
    list.appendChild(h);
    members.forEach(appendLink);
    for(const [path,label] of extras){
      const c=document.createElement("a");
      c.href=BASE+path;c.textContent=label;
      if(location.pathname.replace(/\/?$/,"/")===("/"+path)) c.className="on";
      list.appendChild(c);
    }
  }
  items.filter(it=>!used.has(it)).forEach(appendLink);
  drawer.appendChild(list);
  const shareBtn=document.createElement("button");
  shareBtn.type="button";shareBtn.className="btn sub drawer-share";shareBtn.textContent="このページを共有する";
  shareBtn.addEventListener("click",()=>shareContent({},shareBtn));
  drawer.appendChild(shareBtn);
  const contactLink=document.createElement("a");
  contactLink.className="drawer-contact";
  contactLink.href=BASE+"contact/";
  contactLink.textContent="データの誤り・ご要望";
  contactLink.style.cssText="display:block;text-align:center;margin:10px 0 2px;font-size:.85em;color:var(--accent,#7e57c2)";
  drawer.appendChild(contactLink);
  const xLink=document.createElement("a");
  xLink.className="drawer-x";
  xLink.href="https://x.com/sakamichia46";
  xLink.target="_blank";xLink.rel="noopener";
  xLink.textContent="X（お知らせ）";
  xLink.style.cssText="display:block;text-align:center;margin:2px 0 2px;font-size:.85em;color:var(--accent,#7e57c2)";
  drawer.appendChild(xLink);
  const themeBtn=document.createElement("button");
  themeBtn.type="button";themeBtn.className="btn sub drawer-share";
  const syncThemeBtn=()=>{ themeBtn.textContent=document.documentElement.dataset.theme==="dark"?"ライトモードに切り替え":"ダークモードに切り替え"; };
  themeBtn.addEventListener("click",()=>{ applyTheme(document.documentElement.dataset.theme==="dark"?"light":"dark"); syncThemeBtn(); });
  syncThemeBtn();
  drawer.appendChild(themeBtn);
  const liteBtn=document.createElement("button");
  liteBtn.type="button";liteBtn.className="btn sub drawer-share";
  const syncLiteBtn=()=>{ liteBtn.textContent=document.documentElement.dataset.lite==="1"?"簡易版：ON（タップで通常版）":"簡易版：OFF（タップでON）"; };
  liteBtn.addEventListener("click",()=>{ applyLite(document.documentElement.dataset.lite!=="1"); location.reload(); });
  syncLiteBtn();
  drawer.appendChild(liteBtn);
  const note=document.createElement("p");note.className="drawer-note";
  note.textContent="坂道ファンによる非公式ファンサイトです。公式運営とは関係ありません。";
  drawer.appendChild(note);
  document.body.append(scrim,drawer);
  document.body.classList.add("has-drawer");
  const setOpen=(open)=>{
    document.body.classList.toggle("drawer-open",open);
    btn.setAttribute("aria-expanded",String(open));
    btn.setAttribute("aria-label",open?"メニューを閉じる":"メニューを開く");
    drawer.setAttribute("aria-hidden",String(!open));
    if(open)close.focus({preventScroll:true});
    else btn.focus({preventScroll:true});
  };
  btn.addEventListener("click",()=>setOpen(!document.body.classList.contains("drawer-open")));
  close.addEventListener("click",()=>setOpen(false));
  scrim.addEventListener("click",()=>setOpen(false));
  list.addEventListener("click",()=>setOpen(false));
  document.addEventListener("keydown",e=>{
    if(e.key==="Escape"&&document.body.classList.contains("drawer-open"))setOpen(false);
  });
  // 07 ドロワー：開いているときは右へスワイプして閉じられる（引き出す動きの対）。
  // 縦スクロールと競合しないよう、横移動が勝ったときだけ追従させる。
  let swX=0,swY=0,swActive=false,swId=null;
  drawer.style.touchAction="pan-y";
  drawer.addEventListener("pointerdown",e=>{
    if(!document.body.classList.contains("drawer-open")||!e.isPrimary) return;
    swX=e.clientX; swY=e.clientY; swActive=true; swId=e.pointerId;
  });
  drawer.addEventListener("pointermove",e=>{
    if(!swActive||e.pointerId!==swId) return;
    const dx=e.clientX-swX, dy=e.clientY-swY;
    if(dx>8&&dx>Math.abs(dy)*1.4){
      drawer.style.transition="none";
      drawer.style.transform=`translateX(${dx}px)`;
    }
  });
  const swEnd=e=>{
    if(!swActive||(e.pointerId!=null&&e.pointerId!==swId)) return;
    swActive=false;
    const dx=(e.clientX!=null?e.clientX:swX)-swX;
    drawer.style.transition=""; drawer.style.transform="";
    if(dx>70) setOpen(false);
  };
  drawer.addEventListener("pointerup",swEnd);
  drawer.addEventListener("pointercancel",swEnd);
});

// ===== 小さな動き（2026-11-29） =====
// リップル：ボタン・チップ・選択肢を押した位置から波紋を広げる。
// 既存の :active の沈み込みと併用し、押下の瞬間だけ出す（遷移や判定表示とは競合しない）。
document.addEventListener("pointerdown", (e) => {
  if (e.button != null && e.button !== 0) return;
  const el = e.target && e.target.closest ? e.target.closest(".btn,.ychip,.quiz-opt,.mz-choice,.msel-btn,.pager button") : null;
  if (!el || el.disabled) return;
  if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return;
  el.classList.add("rip-host");
  const d = Math.max(r.width, r.height) * 2.2;
  const s = document.createElement("span");
  s.className = "ripple";
  s.style.width = s.style.height = d + "px";
  s.style.left = (e.clientX - r.left) + "px";
  s.style.top = (e.clientY - r.top) + "px";
  el.appendChild(s);
  setTimeout(() => { s.remove(); }, 600);
}, { passive: true });

// トースト：完了が分かりにくい操作の結果を下部に短く知らせる。
// モーダルダイアログ表示中は、そのダイアログの中に出す（外に出すと背面に隠れるため）。
function showToast(msg) {
  let t = document.querySelector(".app-toast");
  if (!t) { t = document.createElement("div"); t.className = "app-toast"; t.setAttribute("role", "status"); }
  const host = document.querySelector("dialog[open]") || document.body;
  if (t.parentNode !== host) host.appendChild(t);
  t.textContent = msg;
  requestAnimationFrame(() => t.classList.add("show"));
  clearTimeout(t._hideTimer);
  t._hideTimer = setTimeout(() => t.classList.remove("show"), 2200);
}

// ===== 第3弾（2026-12-02）：空状態から一覧へ／拡大プレビュー／レールの慣性スクロール =====
// 空状態（読み込み中など）から一覧へ：その一覧の初回表示だけ、子要素を少しずつ遅らせてふわっと出す。
const _enteredOnce = new WeakSet();
function enterOnce(el) {
  if (!el || _enteredOnce.has(el)) return;
  _enteredOnce.add(el);
  el.classList.add("enter-once");
  setTimeout(() => el.classList.remove("enter-once"), 1000);
}

// 写真の拡大プレビュー：画面いっぱいに大きく見せ、タップ／×／Escで閉じる。
function openPhotoPreview(src, cap) {
  let ov = document.querySelector(".photo-preview");
  if (!ov) {
    ov = document.createElement("div");
    ov.className = "photo-preview";
    ov.innerHTML = `<button type="button" class="pp-close" aria-label="閉じる">×</button><img alt=""><div class="pp-cap"></div>`;
    ov.addEventListener("click", () => { ov.hidden = true; });
    ov.querySelector(".pp-close").addEventListener("click", (e) => { e.stopPropagation(); ov.hidden = true; });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") ov.hidden = true; });
    document.body.appendChild(ov);
  }
  const pimg = ov.querySelector("img");
  pimg.style.width = ""; pimg.style.height = "";
  pimg.onload = () => {
    // 元画像が小さい場合は最大2倍まで引き伸ばして「拡大」らしく見せる（それ以上は粗くなるため上限つき）
    const nw = pimg.naturalWidth, nh = pimg.naturalHeight;
    if (!nw || !nh) return;
    const scale = Math.min((window.innerWidth * 0.94) / nw, (window.innerHeight * 0.84) / nh, 2);
    if (scale > 1) { pimg.style.width = Math.round(nw * scale) + "px"; pimg.style.height = Math.round(nh * scale) + "px"; }
  };
  pimg.src = src;
  ov.querySelector(".pp-cap").textContent = cap || "";
  ov.hidden = false;
}

// 慣性スクロール：横レールをマウスでつかんで弾くと、勢いで滑ってから止まる。
// タッチ操作は標準の勢い＋スクロールスナップに任せ、ここでは扱わない。
document.addEventListener("DOMContentLoaded", () => {
  document.querySelectorAll(".rail").forEach((rail) => {
    let down = false, dragging = false, startX = 0, startL = 0, lastX = 0, lastT = 0, vel = 0, raf = 0, movedAt = 0;
    const stopInertia = () => { if (raf) cancelAnimationFrame(raf); raf = 0; };
    rail.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      stopInertia();
      down = true; dragging = false;
      startX = lastX = e.clientX; startL = rail.scrollLeft; vel = 0; lastT = performance.now();
    });
    rail.addEventListener("pointermove", (e) => {
      if (!down) return;
      const dx = e.clientX - startX;
      if (!dragging && Math.abs(dx) > 6) {
        dragging = true; rail.classList.add("dragging");
        try { rail.setPointerCapture(e.pointerId); } catch (err) {}
      }
      if (!dragging) return;
      rail.scrollLeft = startL - dx;
      const now = performance.now(), dt = now - lastT;
      if (dt > 0) { vel = (e.clientX - lastX) / dt; lastX = e.clientX; lastT = now; }
    });
    const end = () => {
      if (!down) return;
      down = false;
      if (!dragging) return;
      dragging = false; movedAt = performance.now();
      rail.classList.remove("dragging");
      let v = -vel * 16;
      const step = () => {
        if (Math.abs(v) < 0.4) { raf = 0; return; }
        rail.scrollLeft += v; v *= 0.94;
        raf = requestAnimationFrame(step);
      };
      if (Math.abs(v) >= 0.4) raf = requestAnimationFrame(step);
    };
    rail.addEventListener("pointerup", end);
    rail.addEventListener("pointercancel", end);
    rail.addEventListener("click", (e) => {
      if (performance.now() - movedAt < 250) { e.preventDefault(); e.stopPropagation(); }
    }, true);
  });
});

// ===== 画面遷移（2026-12-01） =====
// 03 クロスフェード＋04 タブ切り替え：下部ナビ経由の遷移では、View Transitions の
// 種別（bnav-next / bnav-prev）を付けて中身を横に送る（CSS側でアニメーションを切替）。
// 非対応ブラウザでは、遷移先ページの main に横送りクラスを付けて代替する。
window.addEventListener("pagereveal", (e) => {
  let raw = null;
  try { raw = sessionStorage.getItem("sakamichia-bnav-dir"); if (raw) sessionStorage.removeItem("sakamichia-bnav-dir"); } catch (err) {}
  if (!raw) return;
  let d = null;
  try { d = JSON.parse(raw); } catch (err) {}
  if (!d || d.from === d.to) return;
  if (e.viewTransition) {
    try { e.viewTransition.types.add(d.to > d.from ? "bnav-next" : "bnav-prev"); } catch (err) {}
  } else {
    const el = document.querySelector("main");
    if (el) el.classList.add(d.to > d.from ? "pageslide-f" : "pageslide-b");
  }
});

// 16 ヘッダー縮小：少し下へスクロールしたらヘッダーを小さく畳み、上の方では戻す。
document.addEventListener("DOMContentLoaded", () => {
  const header = document.querySelector("header.site");
  if (!header) return;
  let ticking = false;
  const sync = () => {
    ticking = false;
    const y = window.scrollY || 0;
    if (y > 90) header.classList.add("shrink");
    else if (y < 40) header.classList.remove("shrink");
  };
  window.addEventListener("scroll", () => {
    if (ticking) return; ticking = true;
    requestAnimationFrame(sync);
  }, { passive: true });
  sync();
});

// 12 ダイアログ：確認系を中央ダイアログに統一する。
// showConfirmDialog(message, {okText, cancelText, danger}) → Promise<boolean>
// showChoiceDialog(message, [{text, value, danger, sub}]) → Promise<value|null>（Esc・背景タップ・×は null）
let __choiceDlg = null, __choiceResolve = null;
function __settleChoice(v) {
  if (!__choiceResolve) return;
  const r = __choiceResolve; __choiceResolve = null;
  if (__choiceDlg && __choiceDlg.open) __choiceDlg.close();
  r(v);
}
function showChoiceDialog(message, buttons) {
  return new Promise((resolve) => {
    if (!__choiceDlg) {
      __choiceDlg = document.createElement("dialog");
      __choiceDlg.className = "confirm-dialog";
      __choiceDlg.setAttribute("aria-label", "確認");
      __choiceDlg.innerHTML = `<p class="confirm-msg"></p><div class="confirm-btns"></div>`;
      __choiceDlg.addEventListener("cancel", (e) => { e.preventDefault(); __settleChoice(null); });
      __choiceDlg.addEventListener("click", (e) => { if (e.target === __choiceDlg) __settleChoice(null); });
      document.body.appendChild(__choiceDlg);
    }
    if (__choiceResolve) __settleChoice(null);
    __choiceResolve = resolve;
    __choiceDlg.querySelector(".confirm-msg").textContent = message;
    const box = __choiceDlg.querySelector(".confirm-btns");
    box.innerHTML = "";
    for (const b of buttons) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "btn" + (b.sub ? " sub" : "") + (b.danger ? " danger" : "");
      btn.textContent = b.text;
      btn.addEventListener("click", () => __settleChoice(b.value));
      box.appendChild(btn);
    }
    __choiceDlg.showModal();
    const first = box.querySelector(".btn:not(.sub)");
    if (first) first.focus({ preventScroll: true });
  });
}
function showConfirmDialog(message, opts = {}) {
  return showChoiceDialog(message, [
    { text: opts.cancelText || "やめる", value: false, sub: true },
    { text: opts.okText || "OK", value: true, danger: !!opts.danger },
  ]).then(v => v === true);
}

// 04 タブ切り替え（ページ内タブ）：タブの下線を滑らせ、切り替え先の中身を横から送る。
// 使い方：wireTabs(tabBox, contentEl)。tabBox 内の button のうち .on が選択中。
// .on の付け替えは各ページの既存処理に任せ、ここではクリック後に下線と中身の動きだけを合わせる。
function wireTabs(tabBox, contentEl) {
  if (!tabBox) return;
  tabBox.classList.add("tabbox");
  const ind = document.createElement("span");
  ind.className = "tab-ind"; ind.setAttribute("aria-hidden", "true");
  tabBox.appendChild(ind);
  const btns = [...tabBox.querySelectorAll("button")];
  const place = () => {
    const on = tabBox.querySelector("button.on") || btns[0];
    if (!on) { ind.style.width = "0px"; return; }
    ind.style.width = on.offsetWidth + "px";
    // offsetLeft は offsetParent 基準で tabBox 基準とは限らないため、画面上の実座標の差で合わせる
    ind.style.transform = `translateX(${on.getBoundingClientRect().left - tabBox.getBoundingClientRect().left}px)`;
  };
  requestAnimationFrame(place);
  window.addEventListener("resize", place);
  btns.forEach((b, i) => b.addEventListener("click", () => {
    const prev = btns.indexOf(tabBox.querySelector("button.on"));
    requestAnimationFrame(() => {
      place();
      if (contentEl && prev >= 0 && prev !== i) {
        contentEl.classList.remove("tabslide-f", "tabslide-b");
        void contentEl.offsetWidth;
        contentEl.classList.add(i > prev ? "tabslide-f" : "tabslide-b");
      }
    });
  }));
}

// ボトムシート：スマホ幅のときだけ、詳細フィルター（#advanced / #advPanel）を
// 下からせり出すシートとして表示する。開閉そのものは各ページの既存トグルに任せ、
// ここではパネルの hidden の変化に合わせて見た目と背景幕だけを同期する。
document.addEventListener("DOMContentLoaded", () => {
  const panel = document.getElementById("advanced") || document.getElementById("advPanel");
  const toggle = document.getElementById("advToggle");
  if (!panel || !toggle) return;
  const mq = window.matchMedia("(max-width: 768px)");
  let backdrop = null;
  const sync = () => {
    const open = !panel.hidden && mq.matches;
    panel.classList.toggle("sheet-on", open);
    document.body.classList.toggle("sheet-open", open);
    if (open && !backdrop) {
      backdrop = document.createElement("div");
      backdrop.className = "sheet-backdrop";
      backdrop.addEventListener("click", () => toggle.click());
      document.body.appendChild(backdrop);
      requestAnimationFrame(() => backdrop.classList.add("show"));
    } else if (!open && backdrop) {
      const b = backdrop; backdrop = null;
      b.classList.remove("show");
      setTimeout(() => b.remove(), 260);
    }
  };
  new MutationObserver(sync).observe(panel, { attributes: true, attributeFilter: ["hidden"] });
  if (mq.addEventListener) mq.addEventListener("change", sync);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !panel.hidden && mq.matches) toggle.click();
  });
  sync();
});

// グループテーマ：保存済みの選択を全ページで適用する（切替チップはトップにある）
(function () {
  try {
    const v = localStorage.getItem("sakamichia-gtint") || "";
    if (v) document.body.dataset.gtint = v;
  } catch (e) { }
})();
// 入場アニメーション：.rv を画面内で1回だけ出す。簡易版と「動きを減らす」設定では無効（CSS側でも常時表示に戻す）
(function () {
  if (document.documentElement.dataset.lite === "1") return;
  if (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  if (!("IntersectionObserver" in window)) return;
  document.documentElement.classList.add("rv-on");
  const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { threshold: 0.1, rootMargin: "0px 0px -4% 0px" });
  const seen = new WeakSet();
  const watch = el => {
    if (seen.has(el)) return;
    seen.add(el);
    if (el.parentElement) {
      const sibs = [...el.parentElement.children].filter(x => x.classList && x.classList.contains("rv"));
      const i = sibs.indexOf(el);
      if (i > 0) el.style.setProperty("--d", Math.min(i * 0.06, 0.36) + "s");
    }
    io.observe(el);
  };
  const scan = root => {
    if (!root || root.nodeType !== 1) return;
    if (root.classList && root.classList.contains("rv")) watch(root);
    if (root.querySelectorAll) root.querySelectorAll(".rv").forEach(watch);
  };
  scan(document.body);
  new MutationObserver(ms => { for (const m of ms) m.addedNodes.forEach(scan); }).observe(document.body, { childList: true, subtree: true });
})();
