let INDEX=null; const YEARS={}; const IMGS={};
const YEAR_PROM={}; const IMG_PROM={};
let MEMBERS=[]; let VIEW="articles"; let WALL=[]; const WPHOTO=96;
let yearSel=null; let loadingYears=false; let apage=1, ppage=1; let ROWS=[];
const GSEL=new Set();
function syncGroupChips(){
  document.querySelectorAll(".gchip").forEach(ch=>{
    const g=ch.dataset.g;
    ch.classList.toggle("on", g==="" ? GSEL.size===0 : GSEL.has(g));
  });
}
let MEDIA=""; const GENMAP={};
// 期生の複数選択プルダウン（値は「グループ|期」文字列の Set、選択同士は OR）
const GEN_SEL=new Set(); let genMS=null;
// メンバーは複数選択可（メンバー名・リレーシリーズ名の Set、選択同士は OR、空＝すべてのメンバー）
const MSEL=new Set(); let memberMS=null; let MEMBER_OPTION_VALUES=new Set();
function photoN(b){ return (b.media||0)||(b.imgn||0); }
// 一覧表示のサムネイルは画像プロキシ経由で小さく軽くする(原寸約250KB→約7KB)。
// 通信制限中でも一覧が見られるようにするため(ユーザー要望)。タップ後の
// 拡大表示は従来どおり公式の原寸を使う。プロキシが失敗したら原寸に戻す。
function thumbSrc(u, wall){
  if(!/^https?:\/\//.test(u||"")) return u;
  // 二重エンコードURL（%25 を含む）は weserv が取得できないため、原寸を直接表示する
  if(u.includes("%25")) return u;
  const lite=document.documentElement.dataset.lite==="1";
  // 写真一覧のタイルは表示サイズが小さいので、取得サイズも小さくして転送量を半分程度にする
  const w=wall ? (lite?180:252) : (lite?220:360), q=lite?50:62;
  return "https://images.weserv.nl/?url="+encodeURIComponent(u.replace(/^https?:\/\//,""))+`&w=${w}&h=${w}&fit=cover&q=${q}&output=webp`;
}
function thumbFallback(img, original){
  img.addEventListener("error", ()=>{ if(img.src!==original) img.src=original; }, {once:true});
}
// 簡易版の本文写真用：切り抜きなしで幅だけ縮小するプロキシURL（小さい画像は拡大されない）
function bodyImgSrc(u){
  if(!/^https?:\/\//.test(u||"")) return u;
  if(u.includes("%25")) return u;
  return "https://images.weserv.nl/?url="+encodeURIComponent(u.replace(/^https?:\/\//,""))+"&w=900&q=60&output=webp";
}
// スタンプ（小さい装飾画像）の寸法判定。本文中の画像と同じく、幅・高さとも
// 128px以下をスタンプとする。写真一覧とフォールバックグリッドのサムネイルは
// weserv が 360×360 に拡大して返すため、表示中の img の naturalWidth では
// 判定できない。そこで weserv の output=json で原寸の寸法だけを問い合わせる
// （結果はURL単位でキャッシュ）。寸法が確定できなかった場合は安全側に倒し、
// 写真として残す（通常の写真を誤って消さないため）。
const STAMP_MAX=128;
const DIMCACHE=new Map();
function probeDims(u){
  if(!/^https?:\/\//.test(u||"")) return Promise.resolve(null);
  if(!DIMCACHE.has(u)){
    const purl="https://images.weserv.nl/?url="+encodeURIComponent(u.replace(/^https?:\/\//,""))+"&output=json";
    // 応答が返らない問い合わせで判定全体が止まらないよう、12秒で打ち切る
    const sig=(typeof AbortSignal!=="undefined"&&AbortSignal.timeout)?AbortSignal.timeout(12000):undefined;
    DIMCACHE.set(u, fetch(purl, sig?{signal:sig}:undefined).then(r=>r.ok?r.json():null)
      .then(j=>(j&&+j.width>0&&+j.height>0)?{w:+j.width,h:+j.height}:null)
      .catch(()=>null)
      .then(d=>{ if(d) stampMemSet(u, isStampDims(d)); return d; }));
  }
  return DIMCACHE.get(u);
}
function isStampDims(d){ return !!d&&d.w<=STAMP_MAX&&d.h<=STAMP_MAX; }
// スタンプ判定の永続キャッシュ（URL→スタンプかどうか）。写真一覧では、判定を
// ページ分割と件数計算の前に適用して総数とページ数を正しく出す必要がある。
// 判定結果を localStorage に残すことで、再訪時は読み込み直後から正しい
// 件数・ページ数になる。上限を超えたら古いものから捨てる。
const STAMP_LSK="sakamichia-stamp-cache";
const STAMP_CACHE_MAX=6000;
let STAMPMEM=null;
function stampMem(){
  if(STAMPMEM) return STAMPMEM;
  STAMPMEM=new Map();
  try{
    const obj=JSON.parse(localStorage.getItem(STAMP_LSK)||"null");
    if(obj) for(const k of Object.keys(obj)) STAMPMEM.set(k, !!obj[k]);
  }catch(e){}
  return STAMPMEM;
}
let stampSaveTimer=null;
function stampMemSet(u, isStamp){
  const m=stampMem();
  if(m.get(u)===isStamp) return;
  m.delete(u); m.set(u, isStamp); // 末尾に寄せ、最近判定したものを残す
  clearTimeout(stampSaveTimer);
  stampSaveTimer=setTimeout(()=>{
    try{
      let entries=[...stampMem().entries()];
      if(entries.length>STAMP_CACHE_MAX) entries=entries.slice(entries.length-STAMP_CACHE_MAX);
      const obj={}; for(const [k,v] of entries) obj[k]=v;
      localStorage.setItem(STAMP_LSK, JSON.stringify(obj));
    }catch(e){}
  }, 300);
}
function dtVal(b){ return b.date+"T"+(b.time||"00:00"); }
function dateTime(b){ return b.date+(b.time?" "+b.time:""); }
function resetPages(){ apage=1; ppage=1; }
const PAGE=48;
async function loadYear(y){
  if(YEARS[y]) return;
  // 取得中のリクエストを共有し、同じ年ファイルを二重に取りに行かない
  if(!YEAR_PROM[y]) YEAR_PROM[y]=loadJSON(`blogs/y${y}.json`).then(d=>{ YEARS[y]=d; });
  await YEAR_PROM[y];
}
const SKEY="sakamichia-blog-state-v1";
function saveState(){
  try{ localStorage.setItem(SKEY, JSON.stringify({
    year:yearSel,
    q:document.getElementById("q").value,
    bq:document.getElementById("bq").value,
    groups:[...GSEL],
    member:[...MSEL],
    from:dateVal("from"),
    to:dateVal("to"),
    sort:document.getElementById("sort").value,
    gen:[...GEN_SEL],
    media:MEDIA,
    view:VIEW, aPage:apage, pPage:ppage })); }catch(e){}
}
function loadState(){ try{ return JSON.parse(localStorage.getItem(SKEY)||"null"); }catch(e){ return null; } }
// 年チップの件数：メンバー（またはシリーズ）指定時は、その人の年別件数を出す
function yearCounts(){
  if(MSEL.size && INDEX.memberYears){
    const out={}; let any=false;
    for(const mv of MSEL){ const my=INDEX.memberYears[mv]; if(my){ any=true; for(const y in my) out[y]=(out[y]||0)+my[y]; } }
    if(any) return out;
  }
  return INDEX.years;
}
function renderYearChips(){
  const counts=yearCounts();
  const years=Object.keys(INDEX.years).sort().reverse().filter(y=>!MSEL.size || (counts[y]||0)>0);
  const box=document.getElementById("years");
  box.innerHTML=`<button type="button" class="ychip" data-year="">全期間</button>`+years.map(y=>`<button type="button" class="ychip" data-year="${y}">${y}年（${counts[y]||0}件）</button>`).join("");
  box.querySelectorAll(".ychip").forEach(ch=>ch.addEventListener("click", async ()=>{
    const y=ch.dataset.year;
    yearSel = (!y || yearSel===y) ? null : y;
    if(yearSel) await loadYear(yearSel);
    syncChips(); resetPages(); render(); saveState();
  }));
  syncChips();
}
async function init(){
  document.getElementById("count").textContent="";
  document.getElementById("list").innerHTML=`<div class="grid">${Array.from({ length: 6 }, () => `<div class="skel-card"><div class="skel skel-line"></div><div class="skel skel-line"></div><div class="skel skel-line short"></div></div>`).join("")}</div>`;
  INDEX=await loadJSON("blogs/index.json");
  const years=Object.keys(INDEX.years).sort().reverse();
  // 期間指定カレンダーの選択範囲は、データの最古年〜今日まで
  ["from","to"].forEach(id=>{ const el=document.getElementById(id); el.min=`${years[years.length-1]}-01-01`; el.max=ymd(new Date()); });
  renderYearChips();
  MEMBERS=await loadJSON("members.json");
  memberMS=createMultiSelect(document.getElementById("memberMS"),{
    allLabel:"すべてのメンバー", selected:MSEL, ariaLabel:"メンバー", options:[],
    onChange:()=>{ resetPages(); render(); renderYearChips(); syncAdvBtn(); saveState(); }
  });
  buildMemberOptions();
  genMS=createMultiSelect(document.getElementById("genMS"),{
    allLabel:"すべての期生", selected:GEN_SEL, ariaLabel:"期生", options:[],
    onChange:()=>{ resetPages(); render(); syncAdvBtn(); saveState(); }
  });
  buildGenOptions();
  syncGroupChips();
  document.querySelectorAll(".gchip").forEach(ch=>ch.addEventListener("click",()=>{
    const g=ch.dataset.g;
    if(g==="") GSEL.clear();
    else if(GSEL.has(g)) GSEL.delete(g);
    else GSEL.add(g);
    syncGroupChips(); buildMemberOptions(); renderYearChips(); resetPages(); render(); saveState();
  }));
  document.getElementById("viewArticles").addEventListener("click",()=>setView("articles"));
  // 「写真」ボタンに触れた時点で写真データを先読みし、切り替えを速くする
  const prefetchImgs=()=>{ prefetchToken++; if(INDEX&&INDEX.years) loadYearsOrdered(yearPriorityOrder(poolYears()), null); };
  document.getElementById("viewPhotos").addEventListener("pointerenter",prefetchImgs);
  document.getElementById("viewPhotos").addEventListener("focus",prefetchImgs);
  document.getElementById("viewPhotos").addEventListener("click",()=>setView("photos"));
  const latest=years[0]; LATEST=latest;
  // 前回の状態を復元（再読み込みしても検索条件と表示モードを保持する）
  const saved=loadState();
  if(saved){
    if(saved.year&&INDEX.years[saved.year]) yearSel=saved.year;
    else if(Array.isArray(saved.years)&&saved.years.length===1&&INDEX.years[saved.years[0]]&&saved.years[0]!==latest) yearSel=saved.years[0];
  }
  await loadYear(latest);
  if(yearSel) await loadYear(yearSel);
  syncChips();
  // 全期間が対象なので、残りの年も裏で読み込む（点滅を避けるため、途中で再描画せず最後に1回だけ反映する）
  (async()=>{ loadingYears=true; syncChips();
    for(const y of years){ if(!YEARS[y]){ await loadYear(y); } }
    loadingYears=false; syncChips(); render();
  })();
  if(saved){
    const sg = Array.isArray(saved.groups) ? saved.groups : (saved.group ? [saved.group] : []);
    sg.forEach(g=>{ if(GORDER.includes(g)) GSEL.add(g); });
    if(GSEL.size){ syncGroupChips(); buildMemberOptions(); }
    if(saved.member){ (Array.isArray(saved.member)?saved.member:[saved.member]).forEach(v=>MSEL.add(v)); if(memberMS) memberMS.refresh(); }
    if(saved.q) document.getElementById("q").value=saved.q;
    if(saved.bq) document.getElementById("bq").value=saved.bq;
    // 保存済みの日付は ISO（yyyy-mm-dd）と旧表示形式（yyyy/mm/dd）の両方を受ける
    if(saved.from) document.getElementById("from").value=parseDateText(saved.from);
    if(saved.to) document.getElementById("to").value=parseDateText(saved.to);
    if(saved.sort) document.getElementById("sort").value=saved.sort;
    // 期生の保存形式は新形式（配列）と旧形式（"グループ|期" の単一文字列）の両方を受ける
    if(saved.gen){
      const vals=Array.isArray(saved.gen)?saved.gen:(typeof saved.gen==="string"&&saved.gen?[saved.gen]:[]);
      vals.forEach(v=>{ if(typeof v==="string"&&v) GEN_SEL.add(v); });
      if(genMS) genMS.refresh();
    }
    if(saved.media){ MEDIA=saved.media; }
    if(saved.view==="photos"){
      VIEW="photos";
      document.getElementById("viewArticles").classList.remove("on");
      document.getElementById("viewPhotos").classList.add("on");
    }
    if(+saved.aPage>=1) apage=+saved.aPage;
    if(+saved.pPage>=1) ppage=+saved.pPage;
  }
  const qMember=new URLSearchParams(location.search).get("member");
  if(qMember && MEMBER_OPTION_VALUES.has(qMember)){ MSEL.add(qMember); if(memberMS) memberMS.refresh(); resetPages(); }
  // ディープリンク（?year=YYYY）：ブログ統計の年別バーなどから、その年だけに絞って開く
  const qYear=new URLSearchParams(location.search).get("year");
  if(qYear && /^\d{4}$/.test(qYear)){ yearSel=qYear; }
  // ディープリンク（?view=photos|articles）：推しフローティングの「写真一覧」などから表示モードを指定して開く。
  // 利用者の保存済みの表示モードは上書きしないよう、setView（保存する）は使わず今回の表示だけに効かせる
  const qView=new URLSearchParams(location.search).get("view");
  if(qView==="photos"||qView==="articles"){
    VIEW=qView;
    document.getElementById("viewArticles").classList.toggle("on", qView==="articles");
    document.getElementById("viewPhotos").classList.toggle("on", qView==="photos");
  }
  // ディープリンク（?open=<記事id>）：トップの「◯年前の今日」などから記事を直接開く。
  // 全年ロードの完了を待ち、保存済みの年絞り込みと合わない記事はその年に切り替えてから開く
  const qOpen=new URLSearchParams(location.search).get("open");
  if(qOpen){
    const tryOpen=()=>{
      const found=Object.values(YEARS).flat().find(x=>x.id===qOpen);
      if(!found) return false;
      const y=String(found.date||"").slice(0,4);
      if(yearSel&&y&&y!==String(yearSel)){ yearSel=y; syncChips(); render(); }
      openBlog(qOpen);
      return true;
    };
    if(!tryOpen()){
      const iv=setInterval(()=>{ if(tryOpen()||!loadingYears) clearInterval(iv); },400);
    }
  }
  renderYearChips();
  ["q","from","to","sort","bq"].forEach(id=>document.getElementById(id).addEventListener("input",()=>{resetPages();render();syncAdvBtn();saveState();}));
  // 検索サジェスト：メンバー名（漢字・読み）から候補を出す
  attachSuggest(document.getElementById("q"), q=>{
    const hits=t=>kanaNorm(String(t||"").toLowerCase()).includes(kanaNorm(q.toLowerCase()));
    return MEMBERS.filter(m=>hits(m.name)||hits(m.reading)).slice(0,8).map(m=>({kind:"メンバー", cls:"member", label:m.name, sub:(m.groups||[m.group]).join("・")}));
  }, (it,input)=>{ input.value=it.label; input.dispatchEvent(new Event("input",{bubbles:true})); input.focus(); });
  // type="date" はブラウザによって input だけ／change だけのことがあるため、change でも同じ再描画を行う
  ["from","to"].forEach(id=>document.getElementById(id).addEventListener("change",()=>{resetPages();render();syncAdvBtn();saveState();}));
  document.querySelectorAll(".mchip").forEach(ch=>ch.addEventListener("click",()=>{ MEDIA=ch.dataset.media; syncMediaChips(); resetPages(); render(); syncAdvBtn(); saveState(); }));
  document.querySelectorAll("[data-preset]").forEach(ch=>ch.addEventListener("click",()=>applyPreset(ch.dataset.preset)));
  // 条件をリセット：絞り込み・詳細検索の条件をすべて初期状態に戻し、保存状態も上書きする
  document.getElementById("resetAll").addEventListener("click",()=>{
    GSEL.clear(); syncGroupChips(); buildMemberOptions();
    MSEL.clear(); if(memberMS) memberMS.refresh();
    document.getElementById("q").value="";
    document.getElementById("bq").value="";
    document.getElementById("from").value="";
    document.getElementById("to").value="";
    document.getElementById("sort").value="new";
    GEN_SEL.clear(); if(genMS) genMS.refresh();
    MEDIA=""; syncMediaChips();
    yearSel=null; renderYearChips();
    kickBodySearch();
    resetPages(); render(); syncAdvBtn(); saveState();
  });
  syncMediaChips();
  const adv=document.getElementById("advanced"), tog=document.getElementById("advToggle");
  tog.addEventListener("click",()=>{
    adv.hidden=!adv.hidden;
    tog.setAttribute("aria-expanded", String(!adv.hidden));
    syncAdvBtn();
  });
  const dlg=document.getElementById("dlg");
  document.getElementById("dlgClose").addEventListener("click",()=>dlg.close());
  dlg.addEventListener("click",e=>{
    if(e.target===dlg) dlg.close();
  });
  syncAdvBtn();
  render();
}
let LATEST="";
// 詳細検索（.advanced）内で有効になっている条件の数。トグルのバッジ表示に使う
function advCount(){
  let n=0;
  if(dateVal("from")) n++;
  if(dateVal("to")) n++;
  if(yearSel!==null) n++;
  if(MEDIA) n++;
  if(document.getElementById("sort").value!=="new") n++;
  if(GEN_SEL.size) n++;
  if(document.getElementById("bq").value) n++;
  return n;
}
function syncMediaChips(){
  document.querySelectorAll(".mchip").forEach(ch=>ch.classList.toggle("on", ch.dataset.media===MEDIA));
}
function buildGenOptions(){
  for(const m of MEMBERS) for(const gr of (m.groups||[m.group])) GENMAP[gr+"|"+m.name]=m.gen;
  const pairs=[...new Set(MEMBERS.flatMap(m=>(m.groups||[m.group]).map(gr=>gr+"|"+m.gen)))];
  pairs.sort((a,b)=>{ const [ga,na]=a.split("|"), [gb,nb]=b.split("|");
    return (GORDER.indexOf(ga)-GORDER.indexOf(gb)) || ((+na===0?99:+na)-(+nb===0?99:+nb)); });
  if(genMS) genMS.setOptions(pairs.map(p=>{
    const [gr,gn]=p.split("|");
    return {value:p, label:`${gr}・${+gn>=1?gn+"期生":"その他"}`};
  }));
}
function ymd(d){ return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; }
// 日付欄はカレンダー選択（input type="date"）で、値は ISO 形式（yyyy-mm-dd）。
// parseDateText は保存済みの旧形式（yyyy/mm/dd）も ISO に直して受けるための正規化。
function parseDateText(v){
  const d=String(v||"").replace(/[^\d]/g,"");
  if(d.length!==8) return "";
  const mo=+d.slice(4,6), da=+d.slice(6,8);
  if(mo<1||mo>12||da<1||da>31) return "";
  return `${d.slice(0,4)}-${d.slice(4,6)}-${d.slice(6,8)}`;
}
function dateVal(id){ return parseDateText(document.getElementById(id).value); }
function applyPreset(k){
  if(k!=="clear") return;
  document.getElementById("from").value="";
  document.getElementById("to").value="";
  resetPages(); render(); syncAdvBtn(); saveState();
}
function syncAdvBtn(){
  const tog=document.getElementById("advToggle"); if(!tog) return;
  const open=!document.getElementById("advanced").hidden;
  const n=advCount();
  tog.innerHTML=`詳細検索${n?` <span class="adv-badge">${n}</span>`:""} ${open?"▲":"▼"}`;
}
function syncChips(){
  document.querySelectorAll("#years .ychip").forEach(ch=>ch.classList.toggle("on", (ch.dataset.year||null)===yearSel));
  syncAdvBtn();
  let effTotal=INDEX.total;
  if(MSEL.size && INDEX.memberYears){
    let s=0, any=false;
    for(const mv of MSEL){ const my=INDEX.memberYears[mv]; if(my){ any=true; s+=Object.values(my).reduce((a,x)=>a+x,0); } }
    if(any) effTotal=s;
  }
  document.getElementById("yearHint").textContent = yearSel
    ? `${yearSel}年だけを表示中です。もう一度押すか「全期間」を押すと全期間に戻ります。`
    : (loadingYears ? `全期間が対象です（他の年を読み込み中…）。` : `全期間（${effTotal}件）が対象です。年を押すとその年だけに絞れます。`);
}
const GORDER=["乃木坂46","櫻坂46","日向坂46","欅坂46","けやき坂46"];
function buildMemberOptions(){
  const groups=GSEL.size?GORDER.filter(x=>GSEL.has(x)):GORDER;
  const MC=(INDEX&&INDEX.memberCounts)||null;
  const opts=[];
  for(const gr of groups){
    const mem=MEMBERS.filter(m=>(m.groups||[m.group]).includes(gr) && (!MC || (MC[gr+"|"+m.name]||0)>0));
    const gens=[...new Set(mem.map(m=>m.gen))].sort((a,b)=>(a===0?99:a)-(b===0?99:b));
    for(const gen of gens){
      mem.filter(m=>m.gen===gen).sort((a,b)=>String(a.reading).localeCompare(String(b.reading),"ja"))
        .forEach(m=>opts.push({value:m.name, label:m.name}));
    }
    const RELAYS={"乃木坂46":["研究生リレーブログ","3期生リレーブログ","4期生リレーブログ","新4期生リレーブログ","5期生リレーブログ","6期生リレーブログ"],"櫻坂46":["櫻坂46三期生リレーブログ","櫻坂46四期生リレーブログ"],"欅坂46":["欅坂46二期生リレーブログ","欅坂46新二期生リレーブログ"],"けやき坂46":["けやき坂46二期生リレーブログ"],"日向坂46":["日向坂46新三期生リレーブログ","日向坂46四期生リレーブログ","日向坂46五期生リレーブログ"]};
    if(RELAYS[gr]) RELAYS[gr].forEach(r=>opts.push({value:r, label:r}));
  }
  MEMBER_OPTION_VALUES=new Set(opts.map(o=>String(o.value)));
  if(memberMS) memberMS.setOptions(opts);
}
/* ===== ビュー切り替え時のDOM保持 =====
   記事一覧⇔写真一覧の切り替えでは、作ったDOMをフラグメントへ退避し、
   スクロール位置と一緒に復元する。条件（stateKey）が同じ間は再構築も
   再fetchもしない。写真側は全データがそろった完成状態のときだけ復元する。 */
let listOwner=null;
const viewLiveKey={articles:"",photos:""};
const viewStash={articles:null,photos:null};
let wallCompleteKey="";
function stashCurrentView(){
  if(!listOwner) return;
  const list=document.getElementById("list");
  const frag=document.createDocumentFragment();
  while(list.firstChild) frag.appendChild(list.firstChild);
  viewStash[listOwner]={key:stateKey(), frag, scrollY:window.scrollY||0,
    complete: listOwner==="photos" ? (wallCompleteKey===wallKey()) : true};
  listOwner=null;
}
function tryRestoreView(view){
  const st=viewStash[view];
  if(!st) return false;
  viewStash[view]=null;
  if(st.key!==stateKey()||!st.complete) return false;
  const list=document.getElementById("list");
  list.innerHTML="";
  list.appendChild(st.frag);
  listOwner=view; viewLiveKey[view]=st.key;
  if(view==="photos"){
    WALLVIEW=wallView(); wallDirty=false;
    document.getElementById("count").textContent=wallCountText();
    probeWallStamps();
  } else {
    document.getElementById("count").textContent=`${ROWS.length}件の記事情報`;
  }
  const y=st.scrollY;
  requestAnimationFrame(()=>window.scrollTo(0,y));
  return true;
}
function setView(v){
  if(v!==VIEW) stashCurrentView();
  VIEW=v; saveState();
  document.getElementById("viewArticles").classList.toggle("on", v==="articles");
  document.getElementById("viewPhotos").classList.toggle("on", v==="photos");
  render();
}
function poolYears(){ return yearSel?[yearSel]:Object.keys(INDEX.years).sort().reverse(); }
function pool(){ return poolYears().flatMap(y=>YEARS[y]||[]); }
/* ===== 本文キーワード検索（索引方式） =====
   索引は tools/build_body_index.py が生成する data/body-index/ 一式を使う。
   形式: meta.json（版・年別件数）/ ids.json（通し番号順の記事ID）/
   shard-<n>.bin（バイグラム→記事番号リストの二進ポスティング。差分varint符号化）。
   バイグラムは本文テキスト（空白除去後）の UTF-16 コードユニット2つ組で、
   FNV-1a ハッシュで64シャードに振り分ける（ビルダー側と一致させること）。
   意味づけ: 2文字クエリはバイグラムそのものなので完全一致になる。
   3文字はトライグラム索引（data/body-index3/）、4文字以上は 4-gram 索引
   （data/body-index4/）の AND で引くため、ほぼ完全一致になる（語の断片が
   別々の場所に現れる記事だけが混ざりうる）。
   本文を再取得しての完全な検証はしない（シャードが大きく現実的でないため）。 */
let BODYSET=null;      // Set<id> | null（null=本文条件なし、または未解決）
let bodyPending=false; // 索引を解決中かどうか
let bodyQuery="";      // 解決対象の正規化済みクエリ
let bidxMeta=null, bidxIds=null; const bidxShards={};
const BWS=/[ \t\n\r　]/g;
function normBodyQ(v){ return String(v||"").replace(BWS,""); }
function bqValue(){ const el=document.getElementById("bq"); return el?normBodyQ(el.value):""; }
function bodyBigramShard(u1,u2){
  let h=0x811c9dc5;
  h^=u1; h=Math.imul(h,0x01000193);
  h^=u2; h=Math.imul(h,0x01000193);
  return (h>>>0)%64;
}
async function loadBodyIndexMeta(){
  if(bidxMeta) return bidxMeta;
  const r=await fetch(BASE+"data/body-index/meta.json");
  if(!r.ok) throw new Error("body-index meta");
  bidxMeta=await r.json();
  const ri=await fetch(BASE+`data/body-index/ids.json?v=${encodeURIComponent(bidxMeta.builtAt)}`);
  if(!ri.ok) throw new Error("body-index ids");
  bidxIds=await ri.json();
  return bidxMeta;
}
function decodeBodyShard(buf){
  const dv=new DataView(buf); let off=0;
  const K=dv.getUint32(off,true); off+=4;
  const map=new Map();
  const readVarint=()=>{ let v=0,s=0; for(;;){ const b=dv.getUint8(off++); v|=(b&0x7f)<<s; if(!(b&0x80)) break; s+=7; } return v; };
  for(let i=0;i<K;i++){
    const u1=dv.getUint16(off,true), u2=dv.getUint16(off+2,true); off+=4;
    const M=dv.getUint32(off,true); off+=4;
    const arr=new Uint32Array(M); let cur=0;
    for(let j=0;j<M;j++){ cur+=readVarint(); arr[j]=cur; }
    map.set((u1<<16)|u2, arr);
  }
  return map;
}
function loadBodyShard(n){
  if(!(n in bidxShards)){
    bidxShards[n]=loadBodyIndexMeta()
      .then(()=>fetch(BASE+`data/body-index/shard-${n}.bin?v=${encodeURIComponent(bidxMeta.builtAt)}`))
      .then(r=>{ if(!r.ok) throw new Error("body-index shard"); return r.arrayBuffer(); })
      .then(decodeBodyShard);
  }
  return bidxShards[n];
}
/* --- トライグラム索引（3文字以上のクエリ用、data/body-index3/） ---
   形式はバイグラムと同型で、キーが UTF-16 コードユニット3つ組（48bit 数値）、
   FNV-1a ハッシュで128シャードに振り分ける（ビルダー側と一致させること）。 */
let bidx3Meta=null, bidx3Ids=null; const bidx3Shards={};
function bodyTrigramShard(u1,u2,u3){
  let h=0x811c9dc5;
  h^=u1; h=Math.imul(h,0x01000193);
  h^=u2; h=Math.imul(h,0x01000193);
  h^=u3; h=Math.imul(h,0x01000193);
  return (h>>>0)%128;
}
async function loadBodyIndex3Meta(){
  if(bidx3Meta) return bidx3Meta;
  const r=await fetch(BASE+"data/body-index3/meta.json");
  if(!r.ok) throw new Error("body-index3 meta");
  bidx3Meta=await r.json();
  const ri=await fetch(BASE+`data/body-index3/ids.json?v=${encodeURIComponent(bidx3Meta.builtAt)}`);
  if(!ri.ok) throw new Error("body-index3 ids");
  bidx3Ids=await ri.json();
  return bidx3Meta;
}
function decodeBodyShard3(buf){
  const dv=new DataView(buf); let off=0;
  const K=dv.getUint32(off,true); off+=4;
  const map=new Map();
  const readVarint=()=>{ let v=0,s=0; for(;;){ const b=dv.getUint8(off++); v|=(b&0x7f)<<s; if(!(b&0x80)) break; s+=7; } return v; };
  for(let i=0;i<K;i++){
    const u1=dv.getUint16(off,true), u2=dv.getUint16(off+2,true), u3=dv.getUint16(off+4,true); off+=6;
    const M=dv.getUint32(off,true); off+=4;
    const arr=new Uint32Array(M); let cur=0;
    for(let j=0;j<M;j++){ cur+=readVarint(); arr[j]=cur; }
    map.set((u1*65536+u2)*65536+u3, arr);
  }
  return map;
}
function loadBodyShard3(n){
  if(!(n in bidx3Shards)){
    bidx3Shards[n]=loadBodyIndex3Meta()
      .then(()=>fetch(BASE+`data/body-index3/shard-${n}.bin?v=${encodeURIComponent(bidx3Meta.builtAt)}`))
      .then(r=>{ if(!r.ok) throw new Error("body-index3 shard"); return r.arrayBuffer(); })
      .then(decodeBodyShard3);
  }
  return bidx3Shards[n];
}
async function resolveBodySet3(q){
  const grams=[], need=new Set();
  for(let i=0;i<q.length-2;i++){
    const u1=q.charCodeAt(i), u2=q.charCodeAt(i+1), u3=q.charCodeAt(i+2);
    grams.push((u1*65536+u2)*65536+u3);
    need.add(bodyTrigramShard(u1,u2,u3));
  }
  const shardNums=[...need];
  const maps=await Promise.all(shardNums.map(loadBodyShard3));
  const byShard={}; shardNums.forEach((n,i)=>byShard[n]=maps[i]);
  await loadBodyIndex3Meta();
  let cur=null;
  for(let i=0;i<grams.length;i++){
    const post=byShard[bodyTrigramShard(q.charCodeAt(i),q.charCodeAt(i+1),q.charCodeAt(i+2))].get(grams[i]);
    if(!post){ cur=[]; break; }
    if(cur===null){ cur=Array.from(post); continue; }
    const set=new Set(post);
    cur=cur.filter(n=>set.has(n));
    if(!cur.length) break;
  }
  const ids=new Set();
  for(const n of (cur||[])) ids.add(bidx3Ids[n]);
  return ids;
}
/* --- 4-gram 索引（4文字以上のクエリ用、data/body-index4/） ---
   レコードのキーは 4-gram の FNV-1a 32bit ハッシュ値（ビルダー側と一致）。
   シャード内ではキー昇順に差分 varint で格納される。ハッシュが衝突した
   4-gram 同士はポスティングが合体する（ヒット漏れはなく、外れが僅かに増える）。 */
let bidx4Meta=null, bidx4Ids=null; const bidx4Shards={};
function bodyQuadgramHash(u1,u2,u3,u4){
  let h=0x811c9dc5;
  h^=u1; h=Math.imul(h,0x01000193);
  h^=u2; h=Math.imul(h,0x01000193);
  h^=u3; h=Math.imul(h,0x01000193);
  h^=u4; h=Math.imul(h,0x01000193);
  return h>>>0;
}
function bodyQuadgramShard(u1,u2,u3,u4){ return bodyQuadgramHash(u1,u2,u3,u4)%256; }
async function loadBodyIndex4Meta(){
  if(bidx4Meta) return bidx4Meta;
  const r=await fetch(BASE+"data/body-index4/meta.json");
  if(!r.ok) throw new Error("body-index4 meta");
  bidx4Meta=await r.json();
  const ri=await fetch(BASE+`data/body-index4/ids.json?v=${encodeURIComponent(bidx4Meta.builtAt)}`);
  if(!ri.ok) throw new Error("body-index4 ids");
  bidx4Ids=await ri.json();
  return bidx4Meta;
}
function decodeBodyShard4(buf){
  const dv=new DataView(buf); let off=0;
  const K=dv.getUint32(off,true); off+=4;
  const map=new Map();
  const readVarint=()=>{ let v=0,s=0; for(;;){ const b=dv.getUint8(off++); v+=(b&0x7f)*Math.pow(2,s); if(!(b&0x80)) break; s+=7; } return v; };
  let key=0;
  for(let i=0;i<K;i++){
    key+=readVarint();
    const M=readVarint();
    const arr=new Uint32Array(M); let cur=0;
    for(let j=0;j<M;j++){ cur+=readVarint(); arr[j]=cur; }
    map.set(key, arr);
  }
  return map;
}
function loadBodyShard4(n){
  if(!(n in bidx4Shards)){
    bidx4Shards[n]=loadBodyIndex4Meta()
      .then(()=>fetch(BASE+`data/body-index4/shard-${n}.bin?v=${encodeURIComponent(bidx4Meta.builtAt)}`))
      .then(r=>{ if(!r.ok) throw new Error("body-index4 shard"); return r.arrayBuffer(); })
      .then(decodeBodyShard4);
  }
  return bidx4Shards[n];
}
async function resolveBodySet4(q){
  const grams=[], need=new Set();
  for(let i=0;i<q.length-3;i++){
    const u1=q.charCodeAt(i), u2=q.charCodeAt(i+1), u3=q.charCodeAt(i+2), u4=q.charCodeAt(i+3);
    grams.push(bodyQuadgramHash(u1,u2,u3,u4));
    need.add(bodyQuadgramShard(u1,u2,u3,u4));
  }
  const shardNums=[...need];
  const maps=await Promise.all(shardNums.map(loadBodyShard4));
  const byShard={}; shardNums.forEach((n,i)=>byShard[n]=maps[i]);
  await loadBodyIndex4Meta();
  let cur=null;
  for(let i=0;i<grams.length;i++){
    const post=byShard[bodyQuadgramShard(q.charCodeAt(i),q.charCodeAt(i+1),q.charCodeAt(i+2),q.charCodeAt(i+3))].get(grams[i]);
    if(!post){ cur=[]; break; }
    if(cur===null){ cur=Array.from(post); continue; }
    const set=new Set(post);
    cur=cur.filter(n=>set.has(n));
    if(!cur.length) break;
  }
  const ids=new Set();
  for(const n of (cur||[])) ids.add(bidx4Ids[n]);
  return ids;
}
async function resolveBodySet(q){
  if(q.length>=4){
    try{ return await resolveBodySet4(q); }
    catch(e){ /* 4-gram 索引が読めない場合はトライグラムへフォールバック */ }
  }
  if(q.length>=3){
    try{ return await resolveBodySet3(q); }
    catch(e){ /* トライグラム索引が読めない場合はバイグラム近似にフォールバック */ }
  }
  const grams=[], need=new Set();
  for(let i=0;i<q.length-1;i++){
    grams.push((q.charCodeAt(i)<<16)|q.charCodeAt(i+1));
    need.add(bodyBigramShard(q.charCodeAt(i), q.charCodeAt(i+1)));
  }
  const shardNums=[...need];
  const maps=await Promise.all(shardNums.map(loadBodyShard));
  const byShard={}; shardNums.forEach((n,i)=>byShard[n]=maps[i]);
  let cur=null;
  for(const key of grams){
    const post=byShard[bodyBigramShard((key>>16)&0xffff, key&0xffff)].get(key);
    if(!post){ cur=[]; break; }
    if(cur===null){ cur=Array.from(post); continue; }
    const set=new Set(post);
    cur=cur.filter(n=>set.has(n));
    if(!cur.length) break;
  }
  const ids=new Set();
  for(const n of (cur||[])) ids.add(bidxIds[n]);
  return ids;
}
function kickBodySearch(){
  const q=bqValue();
  const note=document.getElementById("bqNote");
  if(q.length<2){
    if(BODYSET||bodyPending) bodyVersion++;
    BODYSET=null; bodyPending=false; bodyQuery=q;
    if(note) note.textContent= q.length===1
      ? "本文キーワードは2文字以上で入力してください。"
      : "本文のある記事のみ対象です。タイトル検索とは別に、本文の中身で絞り込めます（2文字以上）。";
    return;
  }
  if(q===bodyQuery&&(BODYSET||bodyPending)) return;
  bodyQuery=q; BODYSET=null; bodyPending=true;
  if(note) note.textContent="本文のある記事のみ対象です。タイトル検索とは別に、本文の中身で絞り込めます（2文字以上）。";
  resolveBodySet(q).then(set=>{
    if(bodyQuery!==q) return; // 解決中にクエリが変わっていたら結果を捨てる
    BODYSET=set; bodyPending=false; bodyVersion++; render();
  }).catch(()=>{
    if(bodyQuery!==q) return;
    BODYSET=new Set(); bodyPending=false; bodyVersion++;
    if(note) note.textContent="本文の索引を読み込めませんでした。";
    render();
  });
}
/* 本文キーワードでヒットした記事に、該当箇所の抜粋を後から差し込む（描画はブロックしない） */
let snippetSeq=0;
async function attachSnippets(){
  const q=bqValue();
  if(q.length<2||!BODYSET) return;
  const seq=++snippetSeq;
  const slice=ROWS.slice((apage-1)*PAGE, apage*PAGE);
  const cards=document.querySelectorAll("#list .blog-card");
  for(let i=0;i<slice.length;i++){
    const b=slice[i], card=cards[i];
    if(!b.body||!card) continue;
    const d=await loadBody(b.id).catch(()=>null);
    if(seq!==snippetSeq||!card.isConnected) return;
    if(!d) continue;
    const text=(d.blocks||[]).filter(x=>x.type==="paragraph").map(x=>x.text||"").join("").replace(BWS,"");
    const at=text.indexOf(q);
    if(at<0) continue;
    const from=Math.max(0,at-40), to=Math.min(text.length,at+q.length+40);
    const p=document.createElement("p");
    p.className="snippet";
    p.innerHTML=`${from>0?"…":""}${esc(text.slice(from,at))}<mark>${esc(text.slice(at,at+q.length))}</mark>${esc(text.slice(at+q.length,to))}${to<text.length?"…":""}`;
    card.appendChild(p);
  }
}
function filtered(){
  const q=document.getElementById("q").value;
  const from=dateVal("from"), to=dateVal("to");
  const sv=document.getElementById("sort").value;
  const arr=pool().filter(b=>{
      const mHit=MSEL.has(b.member)||(b.series&&MSEL.has(b.series));
      if(MSEL.size&&!mHit) return false;
      if(GSEL.size&&!GSEL.has(b.group)) return false;
      // 期生は複数選択可（選んだ「グループ・期」のいずれかに合えば通す＝OR）
      if(GEN_SEL.size){
        let gHit=false;
        for(const gv of GEN_SEL){ const [gg,gn]=gv.split("|"); if(b.group===gg&&GENMAP[b.group+"|"+b.member]===+gn){ gHit=true; break; } }
        if(!gHit) return false;
      }
      if(MEDIA==="photo"&&photoN(b)<=0) return false;
      if(MEDIA==="body"&&!b.body) return false;
      if(BODYSET&&!BODYSET.has(b.id)) return false;
      return (!from||b.date>=from)&&(!to||b.date<=to)&&includesAll(itemText([b.title,b.group,b.member,b.date,b.series||""]),q);
    });
  if(sv==="old") arr.sort((a,b)=>dtVal(a).localeCompare(dtVal(b)));
  else if(sv==="photos") arr.sort((a,b)=>photoN(b)-photoN(a)||dtVal(b).localeCompare(dtVal(a)));
  else arr.sort((a,b)=>dtVal(b).localeCompare(dtVal(a)));
  return arr;
}
/* ===== 絞り込み状態のキーと結果キャッシュ =====
   render のたびに全記事の絞り込みや全写真の配列構築をやり直すと、ビュー
   切り替えのような無変更の再描画でも重い処理が走る。入力条件と読み込み
   済みデータ（年別ファイルの有無）の組をキーにして結果を再利用し、キー
   が変わったときだけ再計算する。 */
let BYID=new Map();
let bodyVersion=0;
function inputSig(){
  return [document.getElementById("q").value,
    [...MSEL].sort().join(","),
    [...GSEL].sort().join(","), [...GEN_SEL].sort().join(","),
    MEDIA, yearSel||"", document.getElementById("sort").value,
    dateVal("from"), dateVal("to"), bodyQuery, bodyVersion, bodyPending?"P":"", apage, ppage].join("|");
}
function stateKey(){ return inputSig()+"#Y"+poolYears().map(y=>YEARS[y]?"1":"0").join(""); }
function wallKey(){ return stateKey()+"#I"+poolYears().map(y=>IMGS[y]?"1":"0").join(""); }
const rowsCache={key:"",rows:null};
function currentRows(){
  const key=stateKey();
  if(rowsCache.key===key&&rowsCache.rows) return rowsCache.rows;
  const rows=filtered();
  rowsCache.key=key; rowsCache.rows=rows;
  BYID=new Map(rows.map(b=>[b.id,b]));
  return rows;
}
const LOGOS={"乃木坂46":"nogi","櫻坂46":"sakura","欅坂46":"keyaki","日向坂46":"hinata","けやき坂46":"hiragana"};
// タイトル・本文のフォントを各グループ公式ブログに合わせるためのクラス。
// 原則は記事のグループで判定する。グループが無い記事（卒業メンバーの復元記事など）は、
// 著者が所属していたグループ（名簿の group 欄＝最後の所属）から判定する。
const FONT_GROUPS=["乃木坂46","櫻坂46","欅坂46","日向坂46","けやき坂46"];
function fontCls(b){
  let g=(b&&b.group)||"";
  if(!FONT_GROUPS.includes(g)){
    const m=MEMBERS.find(x=>x.name===(b&&b.member));
    if(m) g=m.group||"";
  }
  return g==="乃木坂46" ? "bf-nogi" : (g==="櫻坂46"||g==="欅坂46") ? "bf-sakura" : "bf-hinata";
}
function thumbHTML(b){
  if(b.thumb) return `<div class="bthumb" data-open="${b.id}"><img loading="lazy" src="${esc(b.thumb)}" alt=""></div>`;
  const logo=LOGOS[b.group]||"nogi";
  return `<div class="bthumb" data-open="${b.id}"><img class="logo-img" loading="lazy" src="${BASE}assets/blog-group-logos/${logo}.webp" alt="${esc(b.group)}"></div>`;
}
function cardHTML(b){
  const nphoto=photoN(b);
  const badges=[nphoto?`<span class="badge">写真${nphoto}枚</span>`:"", b.body?`<span class="badge">本文あり</span>`:""].join("");
  return `<div class="card rv blog-card">${thumbHTML(b)}${groupChip(b.group)}
    <h3 class="${fontCls(b)}" data-open="${b.id}">${esc(b.title)}${badges}</h3><p>${esc(dateTime(b))} ・ ${esc(b.member)}${b.series&&b.series!==b.member?`（${esc(b.series)}）`:""}</p>
    <p class="card-actions"><button data-open="${b.id}">記事を見る</button>${b.url&&!b.urldead?`<a class="btn sub" href="${esc(b.url)}" target="_blank" rel="noopener">公式サイトへ</a>`:""}</p></div>`;
}
function render(){
  if(VIEW==="photos"){ renderPhotos(); return; }
  renderArticles();
}
function pagerHTML(pages, cur){
  if(pages<=1) return "";
  const nums=new Set([1, pages, cur-1, cur, cur+1]);
  if(cur<=3){ nums.add(2); nums.add(3); nums.add(4); }
  if(cur>=pages-2){ nums.add(pages-1); nums.add(pages-2); nums.add(pages-3); }
  const arr=[...nums].filter(p=>p>=1&&p<=pages).sort((a,b)=>a-b);
  let out=`<div class="pager"><button type="button" data-pg="prev" ${cur<=1?"disabled":""}>← 前へ</button>`;
  let last=0;
  for(const p of arr){
    if(p-last>1) out+=`<span class="gap">…</span>`;
    out+=`<button type="button" data-pg="${p}" class="${p===cur?"on":""}">${p}</button>`;
    last=p;
  }
  out+=`<button type="button" data-pg="next" ${cur>=pages?"disabled":""}>次へ →</button></div>`;
  return out;
}
function bindPager(scope, cur, pages, go){
  scope.querySelectorAll("[data-pg]").forEach(b=>b.addEventListener("click",()=>{
    const v=b.dataset.pg;
    const target= v==="prev" ? cur-1 : v==="next" ? cur+1 : +v;
    if(target>=1&&target<=pages&&target!==cur) go(target);
  }));
}
function scrollToList(){
  const el=document.querySelector(".count-row");
  if(el&&typeof el.scrollIntoView==="function") el.scrollIntoView({block:"start"});
}
function renderArticles(){
  kickBodySearch();
  if(bodyPending){
    listOwner=null;
    document.getElementById("count").textContent="本文を検索しています…";
    document.getElementById("list").innerHTML=`<div class="empty">本文を検索しています…</div>`;
    return;
  }
  ROWS=currentRows();
  // 同じ条件で表示中のDOM・退避済みDOMがあれば作り直さない（ビュー切り替え対策）
  if(listOwner==="articles"&&viewLiveKey.articles===stateKey()){ scheduleImgPrefetch(); return; }
  if(tryRestoreView("articles")){ scheduleImgPrefetch(); return; }
  document.getElementById("count").textContent=`${ROWS.length}件の記事情報`;
  const pages=Math.max(1, Math.ceil(ROWS.length/PAGE));
  if(apage>pages) apage=pages;
  const list=document.getElementById("list");
  list.innerHTML= ROWS.length ? `<div class="grid">${ROWS.slice((apage-1)*PAGE, apage*PAGE).map(cardHTML).join("")}</div>${pagerHTML(pages, apage)}`
    : `<div class="empty">条件に合う記事がありません。</div>`;
  enterOnce(list.querySelector(".grid"));
  bindOpen(list);
  bindPager(list, apage, pages, p=>{ apage=p; renderArticles(); scrollToList(); saveState(); });
  listOwner="articles"; viewLiveKey.articles=stateKey();
  attachSnippets();
  scheduleImgPrefetch();
}
// キャプション・ラベルは記事データから都度引く（ウォール項目自体は
// URL・記事id・スタンプ判定だけの軽量な形にして、全件分の文字列を持たない）
function wallCap(p){
  const b=BYID.get(p.id); if(!b) return "";
  return `${b.member}${b.series&&b.series!==b.member?`（${b.series}）`:""} ・ ${b.date.slice(5).replace("-","/")}`;
}
function wallLabel(p){
  const b=BYID.get(p.id); if(!b) return "";
  return `${b.member}${b.series&&b.series!==b.member?`（${b.series}）`:""} ・ ${dateTime(b)} ・ ${b.title}`;
}
function pcellHTML(p,i){
  // 表示中ページの先頭分は優先読み込み（lazy一律だと先頭行も後回しになるため）
  const pos=i-(ppage-1)*WPHOTO;
  const eager=pos>=0&&pos<16;
  const prio=pos>=0&&pos<8?' fetchpriority="high"':"";
  return `<figure class="pcell" data-wi="${i}"><img ${eager?'loading="eager"':'loading="lazy"'}${prio} decoding="async" src="${esc(thumbSrc(p.u, true))}" alt=""><figcaption>${esc(wallCap(p))}</figcaption></figure>`;
}
// ウォールの実効リスト：スタンプと確定したものを除いたもの。件数表示・
// ページ分割・タイル描画・ライトボックスはすべてこのリストを基準にする
// （除去前の全件でページ計算すると、総数が水増しされ後ろのページが空く）。
let WALLVIEW=[];
let wallProbing=false;
let wallDirty=true;
let wallLoadingUI=false;
const wallCache={key:""};
function wallView(){ return WALL.filter(p=>!p.stamp); }
function wallCountText(){
  // 読み込み中は途中経過の写真件数を出さない（件数のチラつき防止）
  if(wallLoadingUI) return `${ROWS.length}件の記事情報（写真を読み込んでいます…）`;
  return `${ROWS.length}件の記事情報（写真${WALLVIEW.length}枚${wallProbing?"・集計中":""}）`;
}
// ライトボックス用の全件配列はクリックのたびに作らず、ウォールの版が
// 変わるまで使い回す
let stampVersion=0;
const wallLbCache={key:"",urls:null,metas:null};
function wallLbArrays(){
  const key=wallCache.key+"|"+stampVersion+"|"+WALLVIEW.length;
  if(wallLbCache.key!==key){
    wallLbCache.key=key;
    wallLbCache.urls=WALLVIEW.map(p=>p.u);
    wallLbCache.metas=WALLVIEW.map(p=>({id:p.id, label:wallLabel(p)}));
  }
  return wallLbCache;
}
function bindWall(scope){
  scope.querySelectorAll("[data-wi]").forEach(el=>{
    const entry=WALLVIEW[+el.dataset.wi];
    if(!entry) return;
    const img=el.querySelector("img");
    if(img) thumbFallback(img, entry.u);
    el.addEventListener("click",()=>{
      const idx=WALLVIEW.indexOf(entry);
      if(idx<0) return;
      const lb=wallLbArrays();
      openLightbox(lb.urls, idx, lb.metas);
    });
  });
}
// ウォール全件のスタンプ判定を裏で進める。判定が確定した分から WALL に
// 反映して再描画し、件数・総ページ数を正しい値に収束させる（現在のページ
// 位置は維持し、ページ数が減って範囲外になったら drawWall 側で最終ページに
// 丸める）。判定結果は probeDims 経由で永続キャッシュにも残るため、次回は
// 最初から正しい件数になる。判定できないURLは写真として数える。
const wallProbeTried=new Set();
let wallPumpRunning=false;
let wallRedrawTimer=null;
function scheduleWallRedraw(){
  if(wallRedrawTimer) return;
  wallRedrawTimer=setTimeout(()=>{ wallRedrawTimer=null; if(VIEW==="photos") drawWall(); },250);
}
function probeWallStamps(){
  if(wallPumpRunning) return;
  // 対象は表示中のページ分だけに絞る。全期間表示では写真が26万枚規模になり、
  // 全件を裏で測ると終わらず「集計中」が消えなくなるため。絞り込みで件数が
  // 少ない場合は全件でもすぐ終わるので、その場合は全件を対象にする。
  const start=(ppage-1)*WPHOTO;
  const scope=WALLVIEW.length<=WPHOTO*10?WALLVIEW:WALLVIEW.slice(start, start+WPHOTO);
  const urls=[...new Set(scope.map(p=>p.u))].filter(u=>!wallProbeTried.has(u)&&!stampMem().has(u));
  if(!urls.length){ wallProbing=false; if(VIEW==="photos") scheduleWallRedraw(); return; }
  wallPumpRunning=true; wallProbing=true;
  if(VIEW==="photos") scheduleWallRedraw();
  let i=0, active=0;
  const finish=()=>{
    wallPumpRunning=false; wallProbing=false;
    if(VIEW==="photos") drawWall();
  };
  const pump=()=>{
    while(active<8&&i<urls.length){
      const u=urls[i++]; wallProbeTried.add(u); active++;
      probeDims(u).then(d=>{
        active--;
        if(isStampDims(d)){
          let changed=false;
          for(const p of WALL) if(p.u===u&&!p.stamp){ p.stamp=true; changed=true; }
          if(changed){ wallDirty=true; stampVersion++; if(VIEW==="photos") scheduleWallRedraw(); }
        }
        if(i>=urls.length&&active===0) finish(); else pump();
      });
    }
  };
  pump();
}
let wallToken=0;
function buildWall(){
  WALL=[];
  for(const b of ROWS){
    const yi=b.date.slice(0,4);
    if(!IMGS[yi]) continue; // 未取得の年は丸ごと飛ばし、そろった分だけで先に描く
    const imgs=IMGS[yi][b.id];
    const photos=(imgs&&imgs.length)?imgs:(b.thumb?[b.thumb]:[]);
    photos.forEach(u=>WALL.push({u, id:b.id, stamp:stampMem().get(u)===true}));
  }
  wallDirty=true;
}
function wallPagerGo(p){ ppage=p; renderPhotos(); scrollToList(); saveState(); }
function drawWall(){
  const key=wallKey();
  if(wallCache.key!==key){ buildWall(); wallCache.key=key; }
  if(wallDirty){ WALLVIEW=wallView(); wallDirty=false; }
  document.getElementById("count").textContent=wallCountText();
  const pages=Math.max(1, Math.ceil(WALLVIEW.length/WPHOTO));
  if(ppage>pages) ppage=pages;
  const start=(ppage-1)*WPHOTO;
  const list=document.getElementById("list");
  const slice=WALLVIEW.slice(start, start+WPHOTO);
  const sk=key+"|"+ppage+"|"+slice.length+"|"+(slice.length?slice[0].u+"|"+slice[slice.length-1].u:"");
  const grid=list.querySelector(".pgrid");
  if(grid&&grid.dataset.sk===sk&&listOwner==="photos"){
    // 表示中ページの顔ぶれが同じなら、グリッドは作り直さず件数とページャーだけ合わせる
    const tmp=document.createElement("div"); tmp.innerHTML=pagerHTML(pages, ppage);
    const newPg=tmp.firstElementChild, oldPg=list.querySelector(".pager");
    if(oldPg&&newPg) oldPg.replaceWith(newPg);
    else if(!oldPg&&newPg) list.appendChild(newPg);
    else if(oldPg&&!newPg) oldPg.remove();
    if(newPg) bindPager(list, ppage, pages, wallPagerGo);
    if(!wallLoadingUI) probeWallStamps();
    return;
  }
  list.innerHTML= WALLVIEW.length ? `<div class="pgrid" data-sk="${esc(sk)}">${slice.map((p,i)=>pcellHTML(p,start+i)).join("")}</div>${pagerHTML(pages, ppage)}`
    : `<div class="empty">写真のある記事がありません。</div>`;
  bindWall(list);
  bindPager(list, ppage, pages, wallPagerGo);
  if(!wallLoadingUI) probeWallStamps();
}
// 写真データは年別ファイル合計25MB超あり、全年そろうまで待つと切り替えが
// 重かった。現在のページを埋めるのに必要な年から優先して読み込み、ページ
// の顔ぶれが確定した時点で先に描く（残りは裏で読み込み、そろったら最終
// 描画する）。途中経過の写真件数は出さず、件数のチラつきを避ける。
function yearPriorityOrder(years){
  const inPool=new Set(years), seen=[];
  for(const b of (rowsCache.rows||[])){
    const y=b.date.slice(0,4);
    if(inPool.has(y)&&!seen.includes(y)) seen.push(y);
  }
  for(const y of years) if(!seen.includes(y)) seen.push(y);
  return seen;
}
function loadYearsOrdered(years, onYear){
  const queue=years.filter(y=>!IMGS[y]);
  if(!queue.length) return Promise.resolve();
  return new Promise(resolve=>{
    let active=0;
    const pump=()=>{
      while(active<6&&queue.length){
        const y=queue.shift(); active++;
        ensureImgs(y).then(()=>{ active--; if(onYear) onYear(y); if(!queue.length&&active===0) resolve(); else pump(); });
      }
    };
    pump();
  });
}
// 現在のページの範囲に入る記事の年がすべて読み込み済みか（未読込の年は
// 写真数の上限で見積もる）。ページの顔ぶれが確定したかの判定
function wallPageReady(){
  const need=ppage*WPHOTO;
  let acc=0;
  for(const b of ROWS){
    const yi=b.date.slice(0,4);
    if(IMGS[yi]){
      const im=IMGS[yi][b.id];
      acc+=(im&&im.length)?im.length:(b.thumb?1:0);
    } else {
      acc+=photoN(b)||(b.thumb?1:0);
      if(acc>=need) return false; // ページ範囲内に未読込の年がある
    }
    if(acc>=need) return true;
  }
  return poolYears().every(y=>IMGS[y]);
}
/* 写真データの先読み：記事一覧を見ている間に、現在の絞り込みで必要になる
   年から順にアイドル時間で読み込んでおき、写真一覧への切り替えを即時にする */
let prefetchToken=0;
function scheduleImgPrefetch(){
  if(document.documentElement.dataset.lite==="1") return;  // 軽量モードでは先読みしない
  if(!INDEX||!INDEX.years) return;
  if(poolYears().every(y=>IMGS[y])) return;
  const token=++prefetchToken;
  const run=()=>{ if(token===prefetchToken) loadYearsOrdered(yearPriorityOrder(poolYears()), null); };
  if(VIEW==="photos"){ run(); return; }  // 写真一覧を表示中なら待たずに読み始める
  if(window.requestIdleCallback) requestIdleCallback(run,{timeout:2500});
  else setTimeout(run,1200);
}
let wallLoadingSig="";
async function renderPhotos(){
  kickBodySearch();
  if(bodyPending){
    wallToken++; wallLoadingSig=""; listOwner=null; // 進行中の古い描画を無効化する
    document.getElementById("count").textContent="本文を検索しています…";
    document.getElementById("list").innerHTML=`<div class="empty">本文を検索しています…</div>`;
    return;
  }
  ROWS=currentRows();
  // 同じ条件で完成したウォールが表示中なら何もしない
  if(listOwner==="photos"&&viewLiveKey.photos===stateKey()&&wallCompleteKey===wallKey()) return;
  if(tryRestoreView("photos")) return;
  const sig=stateKey();
  if(wallLoadingSig===sig) return; // 同じ条件の読み込みが進行中
  const token=++wallToken; wallLoadingSig=sig;
  const years=poolYears();
  const finish=()=>{
    if(token!==wallToken||VIEW!=="photos") return;
    wallLoadingSig=""; wallLoadingUI=false;
    drawWall();
    listOwner="photos"; viewLiveKey.photos=stateKey(); wallCompleteKey=wallKey();
  };
  if(years.every(y=>IMGS[y])){ finish(); return; }
  wallLoadingUI=true;
  document.getElementById("count").textContent=`${ROWS.length}件の記事情報（写真を読み込んでいます…）`;
  drawWall();  // 骨組みと読み込み済み分の写真を先に出す（真っ白な待ち時間をなくす）
  let lastDraw=0;
  await loadYearsOrdered(yearPriorityOrder(years), ()=>{
    if(token!==wallToken||VIEW!=="photos") return;
    const now=Date.now();
    if(now-lastDraw>=250&&wallPageReady()){ lastDraw=now; drawWall(); }
  });
  finish();
}
function bindOpen(scope){
  scope.querySelectorAll("[data-open]").forEach(el=>el.addEventListener("click",()=>openBlog(el.dataset.open)));
}
async function ensureImgs(year){
  if(IMGS[year]) return;
  // 取得中のリクエストを共有し、同じ年ファイルを二重に取りに行かない
  if(!IMG_PROM[year]){
    IMG_PROM[year]=(async()=>{
      try{ const r=await fetch(BASE+`data/blog-imgs/y${year}.json`); IMGS[year]= r.ok ? await r.json() : {}; }
      catch(e){ IMGS[year]={}; }
    })();
  }
  await IMG_PROM[year];
}
let LB={list:[], idx:0, metas:null};
let lbSettling=false;
function lbEl(){ return document.getElementById("lightbox"); }
function lbFilm(){ return lbEl().querySelector(".lb-film"); }
function lbVp(){ return lbEl().querySelector(".lb-viewport"); }
function lbW(){ return lbVp().clientWidth||300; }
function lbCurImg(){ return lbEl().querySelector(".lb-slide.cur img"); }
/* ズーム（旧サイトのビューアと同じ操作：ピンチ・ダブルタップ・拡大時のドラッグ移動） */
const Z={scale:1,x:0,y:0,pinch:null,pan:null,pointers:new Map(),lastTap:null,ignore:false};
const zClamp=(v,a,b)=>Math.min(b,Math.max(a,v));
function zPaint(){
  const img=lbCurImg(); if(!img) return;
  img.style.transform=`translate3d(${Z.x}px,${Z.y}px,0) scale(${Z.scale})`;
  const out=lbEl().querySelector('[data-z="out"]'), inn=lbEl().querySelector('[data-z="in"]'), rst=lbEl().querySelector('[data-z="reset"]');
  if(out) out.disabled=Z.scale<=1;
  if(inn) inn.disabled=Z.scale>=4;
  if(rst) rst.disabled=Z.scale<=1;
}
function zLimits(nx,ny,scale){
  const r=lbVp().getBoundingClientRect(), img=lbCurImg();
  let fw=r.width, fh=r.height;
  if(img&&img.naturalWidth&&img.naturalHeight){
    const ratio=Math.min(r.width/img.naturalWidth, r.height/img.naturalHeight);
    fw=img.naturalWidth*ratio; fh=img.naturalHeight*ratio;
  }
  const bx=Math.max(0,(fw*scale-r.width)/2), by=Math.max(0,(fh*scale-r.height)/2);
  return {x:zClamp(nx,-bx,bx), y:zClamp(ny,-by,by)};
}
function zSetScale(value,cx,cy){
  const r=lbVp().getBoundingClientRect();
  const next=zClamp(value,1,4);
  if(next===1){ Z.scale=1; Z.x=0; Z.y=0; zPaint(); return; }
  if(cx===undefined){ cx=r.width/2; cy=r.height/2; }
  const f=next/Z.scale;
  const p=zLimits((cx-r.width/2)-(cx-r.width/2-Z.x)*f,(cy-r.height/2)-(cy-r.height/2-Z.y)*f,next);
  Z.scale=next; Z.x=p.x; Z.y=p.y; zPaint();
}
function zReset(){ Z.scale=1; Z.x=0; Z.y=0; Z.pinch=null; Z.pan=null; Z.pointers.clear(); Z.lastTap=null; Z.ignore=false; zPaint(); }
function zBlocking(){ return Z.scale>1.001||!!Z.pinch||Z.ignore; }
/* フィルム（前・現在の3枚が指に追従して動き、端では循環する） */
function lbRender(){
  const n=LB.list.length, slides=lbEl().querySelectorAll(".lb-slide");
  const set=(el,url,show)=>{
    const img=el.querySelector("img");
    if(show&&url){ if(img.getAttribute("src")!==url) img.src=url; img.style.visibility=""; }
    else { img.removeAttribute("src"); img.style.visibility="hidden"; }
  };
  set(slides[0], n?LB.list[(LB.idx-1+n)%n]:null, n>1);
  set(slides[1], n?LB.list[LB.idx]:null, n>0);
  set(slides[2], n?LB.list[(LB.idx+1)%n]:null, n>1);
  lbEl().querySelector(".lb-count").textContent=n?`${LB.idx+1} / ${n}`:"";
  const meta=lbEl().querySelector(".lb-meta"), ab=lbEl().querySelector('[data-lb="article"]');
  if(LB.metas&&n){ meta.textContent=LB.metas[LB.idx].label; ab.hidden=false; }
  else { meta.textContent=""; ab.hidden=true; }
  lbEl().querySelector('[data-lb="prev"]').disabled=n<2;
  lbEl().querySelector('[data-lb="next"]').disabled=n<2;
  zReset();
}
function lbSetDrag(px){ lbFilm().style.setProperty("--drag-x", px+"px"); }
function swipeStep(dx,width,ms){
  const d=Math.abs(dx);
  if(!isFinite(d)||d<25) return 0;
  const th=Math.min(90,Math.max(44,(width||300)*0.18));
  if(d<th && d/Math.max(ms||1,1)<0.55) return 0;
  return dx<0?1:-1;
}
function lbFinish(step){
  const film=lbFilm(), n=LB.list.length;
  film.classList.remove("settling");
  film.style.transition="none";
  if(step&&n>1) LB.idx=(LB.idx+step+n)%n;
  lbRender();
  lbSetDrag(0);
  void film.offsetWidth;
  film.style.removeProperty("transition");
  lbSettling=false;
}
function lbSettle(step){
  const film=lbFilm(); if(!film||lbSettling) return;
  if(window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches){ lbFinish(step); return; }
  lbSettling=true;
  film.classList.add("settling");
  lbSetDrag(step?(step>0?-lbW():lbW()):0);
  let done=false;
  const fin=()=>{ if(done) return; done=true; film.removeEventListener("transitionend",onEnd); lbFinish(step); };
  const onEnd=e=>{ if(e.target===film&&e.propertyName==="transform") fin(); };
  film.addEventListener("transitionend",onEnd);
  setTimeout(fin,330);
}
function lbDragShift(dx){
  const n=LB.list.length, W=lbW();
  if(n<2) return Math.sign(dx)*Math.min(Math.abs(dx)*0.18,34);
  return Math.max(-W,Math.min(W,dx));
}
function openLightbox(list, idx, metas){
  LB={list, idx, metas:metas||null};
  let lb=lbEl();
  if(!lb){
    lb=document.createElement("div"); lb.id="lightbox"; lb.className="lightbox"; lb.hidden=true;
    lb.innerHTML=`<div class="lb-viewport"><div class="lb-film"><div class="lb-slide"><img alt="" draggable="false"></div><div class="lb-slide cur"><img alt="" draggable="false"></div><div class="lb-slide"><img alt="" draggable="false"></div></div></div><div class="lb-meta"></div><div class="lb-bar"><button data-lb="prev">← 前へ</button><span class="lb-count"></span><button data-lb="next">次へ →</button><span class="lb-zoom"><button data-z="out" title="縮小する">−</button><button data-z="in" title="拡大する">＋</button><button data-z="reset" title="拡大を解除する">等倍</button></span><button data-lb="article" hidden>記事を開く</button><button data-lb="close">閉じる</button></div>`;
    document.body.appendChild(lb);
    const vp=lb.querySelector(".lb-viewport");
    const closeLb=()=>{ lb.hidden=true; zReset(); lbSetDrag(0); };
    lb.addEventListener("click",e=>{ if(e.target===lb) closeLb(); });
    lb.querySelectorAll("[data-lb]").forEach(b=>b.addEventListener("click",()=>{
      const a=b.dataset.lb;
      if(a==="close") closeLb();
      if(a==="article"&&LB.metas){ const id=LB.metas[LB.idx].id; closeLb(); openBlog(id); }
      if(a==="prev") lbSettle(-1);
      if(a==="next") lbSettle(1);
    }));
    lb.querySelectorAll("[data-z]").forEach(b=>b.addEventListener("click",()=>{
      const a=b.dataset.z;
      if(a==="in") zSetScale(Z.scale+0.5);
      if(a==="out") zSetScale(Z.scale-0.5);
      if(a==="reset") zSetScale(1);
    }));
    /* 指に追従するスライド：タッチは専用経路（長押し保存を妨げないよう、横ドラッグが確定するまでブラウザに任せる） */
    let tDrag=null, mDrag=null;
    const cancelDrags=()=>{ tDrag=null; mDrag=null; lbSetDrag(0); };
    vp.addEventListener("touchstart",e=>{
      if(e.touches.length!==1||lbSettling||zBlocking()){ if(tDrag&&tDrag.active) lbSetDrag(0); tDrag=null; return; }
      const t=e.touches[0];
      tDrag={id:t.identifier,x:t.clientX,y:t.clientY,dx:0,start:performance.now(),active:false,vertical:false};
    },{passive:true});
    vp.addEventListener("touchmove",e=>{
      if(!tDrag) return;
      if(lbSettling||zBlocking()){ if(tDrag.active) lbSetDrag(0); tDrag=null; return; }
      const t=[...e.changedTouches].find(t=>t.identifier===tDrag.id); if(!t) return;
      const dx=t.clientX-tDrag.x, dy=t.clientY-tDrag.y;
      if(tDrag.vertical) return;
      if(!tDrag.active){
        if(Math.abs(dy)>12&&Math.abs(dy)>Math.abs(dx)*1.12){ tDrag.vertical=true; return; }
        if(Math.abs(dx)<8||Math.abs(dx)<=Math.abs(dy)*1.12) return;
        tDrag.active=true;
      }
      if(e.cancelable) e.preventDefault();
      tDrag.dx=dx; lbSetDrag(lbDragShift(dx));
    },{passive:false});
    const tEnd=canceled=>{
      if(!tDrag) return;
      const d=tDrag; tDrag=null;
      if(!d.active) return;
      lbSettle(!canceled&&LB.list.length>1?swipeStep(d.dx,lbW(),performance.now()-d.start):0);
    };
    vp.addEventListener("touchend",e=>{ if(tDrag&&![...e.changedTouches].some(t=>t.identifier===tDrag.id)) return; tEnd(false); },{passive:true});
    vp.addEventListener("touchcancel",()=>tEnd(true),{passive:true});
    /* マウス/ペンはポインター経路で同じ追従をする */
    vp.addEventListener("pointerdown",e=>{
      if(lb.hidden||lbSettling||e.pointerType==="touch"||zBlocking()||(e.pointerType==="mouse"&&e.button!==0)||e.isPrimary===false) return;
      mDrag={id:e.pointerId,x:e.clientX,y:e.clientY,dx:0,start:performance.now(),active:false,vertical:false};
    });
    vp.addEventListener("pointermove",e=>{
      if(e.pointerType==="touch") return;
      if(zBlocking()){ mDrag=null; return; }
      if(!mDrag||e.pointerId!==mDrag.id||lbSettling) return;
      const dx=e.clientX-mDrag.x, dy=e.clientY-mDrag.y;
      if(mDrag.vertical) return;
      if(!mDrag.active){
        if(Math.abs(dy)>12&&Math.abs(dy)>Math.abs(dx)*1.12){ mDrag.vertical=true; return; }
        if(Math.abs(dx)<8||Math.abs(dx)<=Math.abs(dy)*1.12) return;
        mDrag.active=true;
        try{ vp.setPointerCapture(e.pointerId); }catch(_e){}
      }
      if(e.cancelable) e.preventDefault();
      mDrag.dx=dx; lbSetDrag(lbDragShift(dx));
    });
    const mEnd=(e,canceled)=>{
      if(e.pointerType==="touch"||!mDrag||mDrag.id!==e.pointerId) return;
      const d=mDrag; mDrag=null;
      try{ if(vp.hasPointerCapture(e.pointerId)) vp.releasePointerCapture(e.pointerId); }catch(_e){}
      if(!d.active) return;
      lbSettle(!canceled&&LB.list.length>1?swipeStep(d.dx,lbW(),performance.now()-d.start):0);
    };
    vp.addEventListener("pointerup",e=>mEnd(e,false));
    vp.addEventListener("pointercancel",e=>mEnd(e,true));
    /* ズーム：ピンチ／ダブルタップ／拡大時のパン（スワイプより優先） */
    vp.addEventListener("pointerdown",e=>{
      if(lb.hidden||(e.pointerType==="mouse"&&e.button!==0)) return;
      const r=vp.getBoundingClientRect(), p={x:e.clientX-r.left,y:e.clientY-r.top};
      Z.pointers.set(e.pointerId,{...p,startX:p.x,startY:p.y,startTime:e.timeStamp,moved:false,type:e.pointerType});
      if(Z.pointers.size>=2){
        if(!Z.pinch){ Z.ignore=true; cancelDrags(); }
        const [a,b2]=[...Z.pointers.values()];
        Z.pinch={distance:Math.max(1,Math.hypot(a.x-b2.x,a.y-b2.y)),cx:(a.x+b2.x)/2,cy:(a.y+b2.y)/2,scale:Z.scale,x:Z.x,y:Z.y};
        Z.pan=null;
      } else if(Z.scale>1.001) Z.pan={id:e.pointerId,startX:p.x,startY:p.y,x:Z.x,y:Z.y};
    });
    vp.addEventListener("pointermove",e=>{
      const old=Z.pointers.get(e.pointerId); if(!old) return;
      const r=vp.getBoundingClientRect(), nx=e.clientX-r.left, ny=e.clientY-r.top;
      if(Math.hypot(nx-old.startX,ny-old.startY)>9) old.moved=true;
      old.x=nx; old.y=ny;
      if(Z.pinch&&Z.pointers.size>=2){
        const [a,b2]=[...Z.pointers.values()];
        const d=Math.max(1,Math.hypot(a.x-b2.x,a.y-b2.y));
        const z=zClamp(Z.pinch.scale*d/Z.pinch.distance,1,4), f=z/Z.pinch.scale;
        const cx=(a.x+b2.x)/2, cy=(a.y+b2.y)/2;
        const p=zLimits(cx-r.width/2-(Z.pinch.cx-r.width/2-Z.pinch.x)*f, cy-r.height/2-(Z.pinch.cy-r.height/2-Z.pinch.y)*f, z);
        Z.scale=z; Z.x=p.x; Z.y=p.y; zPaint();
        if(e.cancelable) e.preventDefault();
        return;
      }
      if(Z.pan&&Z.pan.id===e.pointerId&&Z.scale>1.001){
        const p=zLimits(Z.pan.x+nx-Z.pan.startX, Z.pan.y+ny-Z.pan.startY, Z.scale);
        Z.x=p.x; Z.y=p.y; zPaint();
        if(e.cancelable) e.preventDefault();
      }
    });
    const zEnd=e=>{
      const p=Z.pointers.get(e.pointerId); if(!p) return;
      Z.pointers.delete(e.pointerId);
      if(Z.pinch){
        Z.pinch=null;
        if(Z.scale<1.01){ Z.scale=1; Z.x=0; Z.y=0; zPaint(); }
        if(Z.pointers.size===1){ const [id,one]=[...Z.pointers.entries()][0]; Z.pan=Z.scale>1.001?{id,startX:one.x,startY:one.y,x:Z.x,y:Z.y}:null; }
      } else if(p.type==="touch"&&!p.moved&&e.type==="pointerup"&&e.timeStamp-p.startTime<300&&!Z.ignore){
        if(Z.lastTap&&e.timeStamp-Z.lastTap.time<330&&Math.hypot(Z.lastTap.x-p.x,Z.lastTap.y-p.y)<36){
          zSetScale(Z.scale>1.001?1:2.5,p.x,p.y); Z.lastTap=null;
        } else Z.lastTap={time:e.timeStamp,x:p.x,y:p.y};
      }
      if(!Z.pointers.size){ Z.pan=null; Z.ignore=false; }
    };
    vp.addEventListener("pointerup",zEnd);
    vp.addEventListener("pointercancel",zEnd);
    vp.addEventListener("dblclick",e=>{
      if(e.pointerType==="touch") return;
      const r=vp.getBoundingClientRect();
      zSetScale(Z.scale>1.001?1:2.5, e.clientX-r.left, e.clientY-r.top);
    });
    document.addEventListener("keydown",e=>{
      if(lb.hidden) return;
      if(e.key==="Escape") closeLb();
      if(e.key==="ArrowLeft") lbSettle(-1);
      if(e.key==="ArrowRight") lbSettle(1);
    });
  }
  lb.hidden=false;
  lbSetDrag(0);
  lbRender();
}
// 本文は配信用シャード（data/bodies-pack/<h3>.json）から読む。h3 は tools/pack_bodies.py の shard_of と一致
function bodyShard(id){
  let h=0x811c9dc5;
  for(let i=0;i<id.length;i++){h^=id.charCodeAt(i);h=Math.imul(h,0x01000193);}
  h^=h>>>16;h=Math.imul(h,0x85ebca6b);h^=h>>>13;h=Math.imul(h,0xc2b2ae35);h^=h>>>16;
  return (h&0xfff).toString(16).padStart(3,"0");
}
const SHARD_CACHE={};
async function loadBody(id){
  const sh=bodyShard(id);
  if(!(sh in SHARD_CACHE)){
    SHARD_CACHE[sh]=fetch(BASE+"data/bodies-pack/"+sh+".json").then(r=>r.ok?r.json():{}).catch(()=>({}));
  }
  const pack=await SHARD_CACHE[sh];
  return pack[id]||null;
}
async function openBlog(id){
  const b=pool().find(x=>x.id===id); if(!b) return;
  const body=document.getElementById("dlgBody");
  const dlg=document.getElementById("dlg");
  body.innerHTML=`<div class="${fontCls(b)}">${groupChip(b.group)}<h3>${esc(b.title)}</h3><p>${esc(dateTime(b))} ・ ${esc(b.member)}${b.series&&b.series!==b.member?`（${esc(b.series)}）`:""}</p><p>読み込んでいます…</p></div>`;
  if(!dlg.open) dlg.showModal();
  let html=`${groupChip(b.group)}<h3>${esc(b.title)}</h3><p>${esc(dateTime(b))} ・ ${esc(b.member)}${b.series&&b.series!==b.member?`（${esc(b.series)}）`:""}</p>`;
  let photos=[];
  if(b.body){
    try{
      const d=await loadBody(id);
      if(d){
        photos=(d.blocks||[]).filter(x=>x.type==="image").map(x=>x.src);
        html+=`<div class="blog-body">${(d.blocks||[]).map(x=>{
          if(x.type==="paragraph") return `<p>${esc(x.text||"").replace(/\n/g,"<br>")}</p>`;
          if(x.type==="break") return `<br>`;
          if(x.type==="image"){
            // 簡易版では本文写真もプロキシで幅900pxに縮小して転送量を抑える（拡大表示は原寸）
            const lite=document.documentElement.dataset.lite==="1";
            return `<img class="bimg" loading="lazy" src="${esc(lite?bodyImgSrc(x.src):x.src)}" alt="" data-photo="${photos.indexOf(x.src)}"${lite?` data-orig="${esc(x.src)}"`:''}>`;
          }
          return "";
        }).join("")}</div>${d.source==="official"?`<p style="color:var(--muted);font-size:12px">本文は公式ブログから取り込んだものです。</p>`:""}`;
      }
    }catch(e){}
  }
  if(!photos.length){
    await ensureImgs(b.date.slice(0,4));
    photos=(IMGS[b.date.slice(0,4)]||{})[id]||[];
    if(photos.length){
      html+=`<div class="photo-grid">${photos.map((u,i)=>`<img loading="lazy" src="${esc(thumbSrc(u))}" alt="" data-photo="${i}">`).join("")}</div><p style="color:var(--muted);font-size:12px">公式ブログの写真を表示しています（タップで拡大）。</p>`;
    } else if(b.thumb){
      html+=`<div class="bthumb" style="aspect-ratio:auto"><img src="${esc(b.thumb)}" alt=""></div>`;
    } else {
      html+=`<p style="color:var(--muted)">この記事の写真は保存されていません。</p>`;
    }
  }
  if(b.url&&!b.urldead) html+=`<p><a class="btn" href="${esc(b.url)}" target="_blank" rel="noopener">公式記事を見る</a></p>`;
  body.innerHTML=`<div class="${fontCls(b)}">${html}</div>`;
  // 本文中の小さな画像（スタンプ・絵文字）は写真として扱わず、文字サイズ程度に表示して拡大対象から外す
  const STAMP_MAX=128;
  // 元の記事ではスタンプは文章の行の中にインラインで置かれているが、取り込み時に
  // [テキスト][画像][テキスト] とブロック分割されたため単独行になってしまう。
  // スタンプが段落の直後にある場合は、その段落の末尾へインラインで移し、直後に
  // 段落が続く場合は同じ段落に連結して元の段落を復元する。改行ブロックを挟んで
  // 次の段落の頭に来る形（[段落][改行][スタンプ][段落]）も元の記事では段落頭の
  // インライン配置なので、次の段落の先頭へ移す。判定は非同期に確定するため、
  // 分類のたびに本文全体を走査し直す（復元済みのスタンプは段落内にあるので
  // 走査対象にならない）。写真ブロックに隣接する場合や前後とも段落でない場合は、
  // 従来どおり小さいブロック表示のままにする。
  const restoreInlineStamps=()=>{
    const bb=body.querySelector(".blog-body"); if(!bb) return;
    [...bb.children].forEach(st=>{
      if(st.tagName!=="IMG"||!st.classList.contains("bstamp")) return;
      const prev=st.previousElementSibling;
      if(prev&&prev.tagName==="P"){
        prev.appendChild(st);
        st.classList.add("inl");
        let nxt=prev.nextElementSibling;
        while(nxt&&nxt.tagName==="P"){
          while(nxt.firstChild) prev.appendChild(nxt.firstChild);
          const rm=nxt; nxt=nxt.nextElementSibling; rm.remove();
        }
        return;
      }
      const nxt=st.nextElementSibling;
      if(nxt&&nxt.tagName==="P"){
        nxt.insertBefore(st, nxt.firstChild);
        st.classList.add("inl");
      }
    });
  };
  const classifyStamp=img=>{
    if(img.naturalWidth&&img.naturalWidth<=STAMP_MAX&&img.naturalHeight&&img.naturalHeight<=STAMP_MAX){
      img.classList.add("bstamp");
      img.removeAttribute("data-photo");
      restoreInlineStamps();
    }
  };
  body.querySelectorAll("img.bimg").forEach(img=>{
    if(img.complete&&img.naturalWidth) classifyStamp(img);
    else img.addEventListener("load",()=>classifyStamp(img),{once:true});
  });
  // 本文の無い記事のフォールバック写真グリッドでも、スタンプは写真として
  // 扱わない。原寸の寸法が確定したものだけをグリッドから取り除く（写真が
  // 1枚も残らなければグリッドと注記ごと外す）。ライトボックスはクリック時に
  // 残っているグリッド画像だけで組み立てるため、自動的に対象から外れる。
  body.querySelectorAll(".photo-grid img").forEach(img=>{
    probeDims(photos[+img.dataset.photo]).then(d=>{
      if(!isStampDims(d)||!img.isConnected) return;
      const grid=img.closest(".photo-grid");
      img.remove();
      if(grid&&!grid.querySelector("img")){
        const note=grid.nextElementSibling;
        grid.remove();
        if(note&&note.tagName==="P"&&!note.querySelector("a")) note.remove();
      }
    });
  });
  body.querySelectorAll("[data-photo]").forEach(img=>img.addEventListener("click",()=>{
    if(img.classList.contains("bstamp")) return;
    if(img.classList.contains("bimg")){
      const bigs=[...body.querySelectorAll("img.bimg:not(.bstamp)")];
      if(bigs.length) openLightbox(bigs.map(x=>x.dataset.orig||x.getAttribute("src")), bigs.indexOf(img));
    } else if(img.closest(".photo-grid")){
      const gimgs=[...body.querySelectorAll(".photo-grid img")];
      if(gimgs.length) openLightbox(gimgs.map(x=>photos[+x.dataset.photo]), gimgs.indexOf(img));
    } else openLightbox(photos, +img.dataset.photo);
  }));
  body.querySelectorAll(".photo-grid img[data-photo]").forEach(img=>thumbFallback(img, photos[+img.dataset.photo]));
  // 簡易版でプロキシ経由にした本文写真は、失敗したら原寸にフォールバックする
  body.querySelectorAll("img.bimg[data-orig]").forEach(img=>thumbFallback(img, img.dataset.orig));
  // 同じメンバーの前後の記事へそのまま移動できるボタン（読み込み済みの年の範囲内）。
  // 一覧の並び（新しい順）で、前の要素が「新しい記事」、後ろの要素が「古い記事」
  const allLoaded = Object.keys(YEARS).sort().reverse().flatMap(y => YEARS[y] || []);
  const mine = allLoaded.filter(x => x.member === b.member);
  const mix = mine.findIndex(x => x.id === id);
  const newer = mix > 0 ? mine[mix - 1] : null;
  const older = mix >= 0 && mix < mine.length - 1 ? mine[mix + 1] : null;
  if (newer || older) {
    const nav = document.createElement("div");
    nav.className = "blog-nav";
    nav.innerHTML = `${newer ? `<button type="button" class="btn" data-nav="${esc(newer.id)}">← 新しい記事</button>` : "<span></span>"}${older ? `<button type="button" class="btn" data-nav="${esc(older.id)}">古い記事 →</button>` : "<span></span>"}`;
    nav.querySelectorAll("[data-nav]").forEach(btn => btn.addEventListener("click", () => {
      openBlog(btn.dataset.nav);
      const d = document.getElementById("dlg"); if (d) d.scrollTop = 0;
    }));
    body.appendChild(nav);
  }
}
init();
