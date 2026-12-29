// 训练页：热身、热身组、逐组打勾、改次数重量、换动作、组间计时、上次成绩、自动加重（龙门架和器械直接填实际重量）
import { PLAN, START, SWITCH, EXTRA, DAY, BY_DAY, PICK, OLD_DAY, OLD_PICK, RETIRED } from "./plan.js";
import { docs, saveDoc, setDerived } from "./db.js";

const pad = n => String(n).padStart(2,"0");
const dkey = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const WEEK = "日一二三四五六";
const CHECK = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M2.5 7.5 5.6 10.4 11.5 3.8" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const round = (v, step) => step ? Math.round(v/step)*step : v;
const num = w => String(Math.round(w*100)/100);
const fmtW = w => w === 0 ? "自重" : `${num(w)} kg`;
const rep = (ex, r) => `${r}${ex.u ? " " + ex.u : ""}${ex.each ? " 每侧" : ""}`;
const mmss = s => `${Math.floor(s/60)}:${pad(Math.floor(s%60))}`;
const clone = o => JSON.parse(JSON.stringify(o));

/* ---------- 周期 ---------- */
const utc = s => { const [y,m,dd] = s.split("-").map(Number); return Date.UTC(y, m-1, dd); };
function weekInfo(d){
  const a = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const days = Math.floor((a-utc(START))/864e5);
  if (days < 0) return { before:true, wk:0, deload:false };
  // 插进来的周：这周按指定的周练、不减量；它之后的周往后顺
  let n = Math.floor(days/7);
  for (const [mon, wk] of Object.entries(EXTRA || {})){
    const x = Math.floor((a-utc(mon))/864e5);
    if (x >= 0 && x < 7){ const v = typeof wk === "object" ? wk : { wk }; return { wk:v.wk, deload:!!v.deload, extra:true, label:v.label || "" }; }
    if (x >= 7) n--;
  }
  const wk = n % 4 + 1;
  return { wk, deload: wk === 4 };
}
// 新计划开始前还按旧的排；[单周, 双周] 按周数挑一个
const isNew = d => dkey(d) >= SWITCH;
const dayMap = d => isNew(d) ? BY_DAY : OLD_DAY;
const sidOf = d => DAY[dkey(d)] || dayMap(d)[d.getDay()];   // 这天临时换了练法就按换的
const pickList = d => { const L = isNew(d) ? PICK : OLD_PICK, o = DAY[dkey(d)]; return o ? [o, ...L] : L; };
const even = wi => !wi.before && wi.wk % 2 === 0;
const resolve = (P, wi) => P.ex?.map(e => Array.isArray(e) ? e[even(wi) ? 1 : 0] : e);

/* ---------- Claude 每周写的：下周重量（weeks）和总结（reviews），见 coach.json ---------- */
const COACH_KEY = "suri:coach";
let coach = { weeks:{}, reviews:[] };
try { coach = JSON.parse(localStorage.getItem(COACH_KEY)) || coach; } catch(e) {}
async function loadCoach(){
  try {
    const r = await fetch(new URL("coach.json", import.meta.url).href.split("?")[0] + "?t=" + Date.now(), { cache:"no-store" });
    const j = await r.json(), t = JSON.stringify(j);
    if (t === JSON.stringify(coach)) return;
    coach = j; try { localStorage.setItem(COACH_KEY, t); } catch(e) {}
    if (onPage && !typing()) draw();
  } catch(e) {}
}
const mondayOf = d => { const m = new Date(d.getFullYear(), d.getMonth(), d.getDate()); m.setDate(m.getDate() - (m.getDay()+6)%7); return m; };
const typing = () => { const a = document.activeElement; return !!(a && a.matches?.("input") && root?.contains(a)); };

/* ---------- 历史和目标 ---------- */
function perf(x){
  const done = x.sets.filter(s => s.done);
  // 这次算哪个重量：至少一半的组做到的最高重量（第一组轻一点、后面加上去的，不按最轻那组算）
  let w = x.t.w;
  if (done.length){ const ws = done.map(s => s.w).sort((a,b) => b-a); w = ws[Math.ceil(ws.length/2)-1]; }
  return { w, done:done.length, reps:done.map(s => s.r), full: done.length >= x.t.s && done.every(s => s.w >= w && s.r >= x.t.r), miss: done.length < x.t.s || done.some(s => s.r < x.t.r) };
}
function hist(exId, today, withDeload, from){
  return Object.values(docs.train.log)
    .filter(e => e.date < today && (!from || e.date >= from) && e.ex?.[exId] && !e.ex[exId].swap && (withDeload || !e.ex[exId].t.deload) && perf(e.ex[exId]).done > 0)
    .sort((a,b) => a.date < b.date ? 1 : -1)
    .map(e => ({ date:e.date, x:e.ex[exId] }));
}
function target(ex, today, wi){
  const h = hist(ex.id, today, false, ex.from);
  let w = ex.w, r = ex.r, s = ex.s;
  const est = !ex.bw && !ex.main && h.length === 0;
  if (h.length){
    // 连续两次同重量（自重看次数）都做满才加；连续两次同重量都没做满退一档
    const a = perf(h[0].x), b = h[1] ? perf(h[1].x) : null;
    if (ex.bw) r = h[0].x.t.r;
    const twice = b && b.full && (ex.bw ? h[1].x.t.r === r : b.w === a.w);
    if (ex.bw){ w = 0; if (a.full && twice) r = Math.min(r + (ex.inc || 1), ex.max || 12); }
    else if (ex.stack){ w = a.w; }   // 片重不规则：接着上次实际填的，加减看 plateHint 的提示
    else if (a.full){ w = twice ? a.w + ex.step : a.w; }
    else {
      w = a.w;
      if (a.miss && b && b.miss && b.w === a.w) w = Math.max(ex.step, a.w - ex.drop);
    }
  }
  if (!ex.bw && !ex.stack) w = round(w, ex.step);
  if (wi.deload){ if (!ex.bw) w = round(w*0.9, ex.stack ? 0.5 : ex.step); s = s - 1; }
  // 这周 Claude 定好了具体重量的，按定的来
  const c = coach.weeks?.[dkey(mondayOf(dayNow()))]?.[ex.id];
  if (c){ w = c.w ?? w; r = c.r ?? r; s = c.s ?? s; }
  return { w, r, s, est: est && !(c && !c.est), deload:wi.deload };
}
function lastLine(ex, today){
  const h = hist(ex.id, today, true, ex.from);
  if (!h.length) return "";
  const x = h[0].x, a = perf(x);
  return a.full ? `上次 ${fmtW(a.w)} × ${rep(ex, x.t.r)} × ${a.done}，全做满` : `上次 ${fmtW(a.w)}：${a.reps.join("、")}`;
}
// 龙门架、器械：不自动改重量，只提示该加一片还是退一片
function plateHint(ex, today, wi){
  if (!ex.stack) return "";
  if (wi.deload) return "减量周选接近的一片";
  const h = hist(ex.id, today, false, ex.from);
  if (h.length < 2) return "";
  const a = perf(h[0].x), b = perf(h[1].x);
  if (a.w !== b.w) return "";
  return a.full && b.full ? "该加一片了" : a.miss && b.miss ? "连着两次没做满，退一片" : "";
}
const virt = t => ({ t:{ w:t.w, r:t.r, s:t.s, deload:t.deload }, sets:Array.from({length:t.s}, () => ({ w:t.w, r:t.r, done:false })), wd:{} });

/* ---------- 组间计时 ---------- */
const PAIR_REST = 30;   // 轮着做的一对，从 A 换到 B 歇多少秒
let timerEl = null, tEnd = 0, tDur = 0, tRaf = 0, tLabel = "", tRunning = false, ac = null, wl = null, onPage = false;
function ensureTimer(){
  if (timerEl) return;
  timerEl = document.createElement("div");
  timerEl.className = "timer"; timerEl.hidden = true;
  timerEl.innerHTML = `<svg viewBox="0 0 44 44" aria-hidden="true"><circle class="bg" cx="22" cy="22" r="19"/><circle class="fg" cx="22" cy="22" r="19"/></svg><div class="tt"><b>0:00</b><small></small></div><button type="button">跳过</button>`;
  document.querySelector(".app").insertBefore(timerEl, document.getElementById("bar"));
  timerEl.querySelector("button").onclick = stopTimer;
  const C = 2*Math.PI*19; timerEl.querySelector(".fg").style.strokeDasharray = C;
}
function primeAudio(){
  try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === "suspended") ac.resume(); } catch(e) {}
}
function beep(){
  if (!ac) return;
  try {
    const t0 = ac.currentTime;
    for (const d of [0, .28]){
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = 880; o.type = "sine";
      g.gain.setValueAtTime(.0001, t0+d); g.gain.exponentialRampToValueAtTime(.18, t0+d+.02); g.gain.exponentialRampToValueAtTime(.0001, t0+d+.2);
      o.connect(g).connect(ac.destination); o.start(t0+d); o.stop(t0+d+.22);
    }
  } catch(e) {}
}
async function wake(){
  try { if (!wl && navigator.wakeLock) { wl = await navigator.wakeLock.request("screen"); wl.addEventListener("release", () => { wl = null; }); } } catch(e) {}
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && onPage && tRunning) wake(); });

function startTimer(sec, label){
  ensureTimer(); cancelAnimationFrame(tRaf);
  tDur = sec; tEnd = performance.now() + sec*1000; tLabel = label; tRunning = true;
  timerEl.hidden = !onPage; timerEl.classList.remove("end");
  const C = 2*Math.PI*19, fg = timerEl.querySelector(".fg"), b = timerEl.querySelector("b"), sm = timerEl.querySelector("small");
  sm.textContent = `下一个：${label}`;
  const step = () => {
    const left = Math.max(0, (tEnd - performance.now())/1000);
    b.textContent = mmss(Math.ceil(left)); fg.style.strokeDashoffset = C*(1 - left/tDur);
    if (left > 0) tRaf = requestAnimationFrame(step);
    else { tRunning = false; b.textContent = "好了"; sm.textContent = tLabel; timerEl.classList.add("end"); beep(); }
  };
  step();
}
function stopTimer(){ cancelAnimationFrame(tRaf); tRunning = false; if (timerEl) timerEl.hidden = true; }

/* ---------- 复制记录（粘贴给 Claude 看） ---------- */
function exMeta(){
  const m = {};
  for (const P of Object.values(PLAN)) for (const e of (P.ex || [])) for (const x of [].concat(e)) if (!m[x.id]) m[x.id] = x;
  for (const [id, n] of Object.entries(RETIRED)) if (!m[id]) m[id] = { id, n };
  return m;
}
const LVL = ["轻松", "正好", "很累"];
// 单个动作的感受：按次数的记「最后一组还能再做几个」，稳定动作和计时计米的记 轻松 / 正好 / 吃力
const EASE = ["轻松", "正好", "吃力"];
const byRep = ex => !ex.act && !ex.u;
const moveText = f => !f ? "" : [f.rir != null ? `还能再做 ${f.rir >= 3 ? "3 个以上" : f.rir + " 个"}` : "", f.ease != null ? EASE[f.ease] : "", f.note || ""].filter(Boolean).join("，");
const feelText = f => !f ? "" : [f.rir != null ? `主项最后一组还能再做 ${f.rir >= 3 ? "3 个以上" : f.rir + " 个"}` : "", f.lvl != null ? `整体${LVL[f.lvl]}` : "", f.note || ""].filter(Boolean).join("；");
export function weekText(days = 7){
  const now = dayNow(), to = dkey(now), f = new Date(now); f.setDate(f.getDate() - days + 1);
  const from = dkey(f), M = exMeta(), wfmt = w => w === 0 ? "自重" : num(w);
  const out = [`素日训练记录　${from} 到 ${to}`];
  const es = Object.values(docs.train.log).filter(e => e.date >= from && e.date <= to).sort((a,b) => a.date < b.date ? -1 : 1);
  for (const e of es){
    const [y,m,d] = e.date.split("-").map(Number), dt = new Date(y, m-1, d), P = PLAN[e.sid] || { name:e.sid };
    const wi = weekInfo(dt), head = `${m}.${d} 周${WEEK[dt.getDay()]}　${P.name}${wi.before ? "" : wi.extra ? `（${(wi.label || "正常周").split("　")[0]}）` : `（第 ${wi.wk} 周${wi.deload ? "，减量" : ""}）`}`;
    if (P.cardio){ if (e.cardio) out.push("", `${head}：做了`, ...(e.feel?.note ? [`感受：${e.feel.note}`] : [])); continue; }
    const order = (P.ex || []).flatMap(x => [].concat(x).map(z => z.id));
    const ids = Object.keys(e.ex || {}).sort((a,b) => order.indexOf(a) - order.indexOf(b));
    const rows = [];
    for (const id of ids){
      const x = e.ex[id], done = x.sets.filter(s => s.done);
      if (!done.length) continue;
      const meta = M[id] || { n:id }, t = x.swap || x.t, nm = x.swap ? `${x.swap.n}（换的）` : meta.n;
      rows.push(`${nm}：${done.map(s => `${wfmt(s.w)}×${s.r}`).join("、")}　目标 ${fmtW(t.w)} × ${rep(meta, t.r)} × ${t.s}${x.t.deload ? "，减量" : ""}${moveText(x.feel) ? `　感受：${moveText(x.feel)}` : ""}`);
    }
    if (rows.length) out.push("", head, ...rows, ...(feelText(e.feel) ? [`感受：${feelText(e.feel)}`] : []));
  }
  const ws = Object.entries(docs.body?.weights || {}).filter(([d]) => d >= from && d <= to).sort();
  if (ws.length) out.push("", "体重：" + ws.map(([d, v]) => `${+d.slice(5,7)}.${+d.slice(8)} ${num(v)}`).join("、"));
  if (out.length === 1) out.push("", `这 ${days} 天还没有记录`);
  return out.join("\n");
}
function copyWeek(){
  const txt = weekText();
  const ok = () => toastFn("复制好了，粘贴给 Claude 就行");
  const fallback = () => {
    const ta = document.createElement("textarea"); ta.value = txt; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, txt.length);
    let r = false; try { r = document.execCommand("copy"); } catch(e) {}
    ta.remove(); r ? ok() : toastFn("没复制成功，再点一次试试");
  };
  try { navigator.clipboard.writeText(txt).then(ok, fallback); } catch(e) { fallback(); }
}

/* ---------- 每周总结 ---------- */
const MAIN4 = [["bench","卧推"],["squat","深蹲"],["ohpdb","推肩"],["dead","硬拉"]];
const LIFT = ["upA","lowA","upB","lowB","lowBflat"];
const nDone = x => x ? x.sets.filter(s => s.done).length : 0;
function weekStat(mon){
  const a = dkey(mon), z = new Date(mon); z.setDate(z.getDate()+6); const b = dkey(z), M = exMeta();
  const es = Object.values(docs.train.log).filter(e => e.date >= a && e.date <= b);
  const lifts = es.filter(e => LIFT.includes(e.sid) && Object.values(e.ex || {}).some(x => nDone(x)));
  const FN = new Set(["deadbug","abwheel","copen","slrdl","pallof","chop","birddog","sidepl","farmer","suitcase","goblet"]);
  const main = {};
  for (const [id] of MAIN4){ const e = lifts.find(e => nDone(e.ex?.[id])); if (e){ const x = e.ex[id], p = perf(x), at = x.sets.filter(s => s.done && s.w >= p.w); main[id] = { w:p.w, r:Math.min(...at.map(s => s.r)), full:p.full, de:!!x.t.deload }; } }
  void M;
  return { a, b, n:lifts.length, fn:lifts.filter(e => Object.keys(e.ex).some(id => FN.has(id) && nDone(e.ex[id]))).length, cardio:es.filter(e => e.cardio).length, main };
}
const md = k => `${+k.slice(5,7)}.${+k.slice(8)}`;
const esc = t => String(t).replace(/[&<>"]/g, c => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;" }[c]));
function reviewHtml(){
  const now = dayNow(), mon = mondayOf(now), cur = weekStat(mon), R = coach.reviews || [];
  let h = `<div class="lbl">这周到现在</div><p class="wk-now">力量课 ${cur.n} / 4　功能性 ${cur.fn} / 4　有氧 ${cur.cardio}</p>`;
  const one = r => `<div class="rv-h">${esc(r.title)}</div><ul class="rv">${(r.points || []).map(t => `<li>${esc(t)}</li>`).join("")}</ul>${(r.next || []).length ? `<div class="sub">${esc(r.nextTitle || "接下来这么调")}</div><ul class="rv">${r.next.map(t => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}`;
  if (R[0]) h += `<div class="lbl">${esc(R[0].span)}</div>${one(R[0])}`;
  const rows = [];
  for (let i = 0; i < 10; i++){ const m = new Date(mon); m.setDate(m.getDate() - 7*i); const s = i ? weekStat(m) : cur; if (Object.keys(s.main).length) rows.push(s); }
  if (rows.length) h += `<div class="lbl">主项</div><table class="mt"><thead><tr><th>那周</th>${MAIN4.map(x => `<th>${x[1]}</th>`).join("")}</tr></thead><tbody>${rows.map(s => `<tr><td>${md(s.a)}</td>${MAIN4.map(([id]) => { const v = s.main[id]; return `<td${v?.de ? ' class="de"' : ""}>${v ? `${num(v.w)}×${v.r}` : ""}</td>`; }).join("")}</tr>`).join("")}</tbody></table><p class="hint one">浅色的是减量或回归周</p>`;
  if (R.length > 1) h += `<div class="lbl">以前的</div>` + R.slice(1).map((r, i) => `<div class="old"><button class="exh" data-act="oldrv" data-i="${i+1}"><span class="n one">${esc(r.title)}</span><span class="s">${esc(r.span)}</span></button>${oldRv === i+1 ? one(r) : ""}</div>`).join("");
  return h;
}

/* ---------- 每个动作练得怎么样 ---------- */
let mfOpen = null;   // 正在改哪个动作的感受
const isMain = ex => ex.main || ex.id === "ohpdb";
function moveFeel(ex, x, i, e){
  const f = x.feel || (isMain(ex) && e?.feel?.rir != null ? { rir:e.feel.rir } : {});
  const key = byRep(ex) ? "rir" : "ease", set = f[key] != null;
  if (set && mfOpen !== i) return `<button class="mfd" data-act="mfo" data-i="${i}"><span class="one">${esc(moveText(f))}</span><span>${f.note ? "改" : "写一句"}</span></button>`;
  const opts = byRep(ex) ? ["0","1","2","3+"] : EASE;
  return `<div class="mf"><span>${byRep(ex) ? "最后一组还能再做" : "练着怎么样"}</span><div class="chips">${opts.map((t,k) => `<button data-act="mf" data-i="${i}" data-k="${k}"${f[key] === k ? ' aria-pressed="true"' : ""}>${t}</button>`).join("")}</div></div>${mfOpen === i ? `<input class="mnote" type="text" maxlength="120" autocomplete="off" data-i="${i}" placeholder="没感觉、哪里不舒服，写一句" value="${esc(f.note || "")}" aria-label="${ex.n}的感受">` : ""}`;
}

/* ---------- 页面 ---------- */
let seg = "today", oldRv = null;
let root = null, toastFn = () => {}, sel = null, picking = false, openIdx = null, editing = null, showAlt = {}, popKey = null, viewDay = null;

const dayNow = () => new Date();
function sid(){ const n = dayNow(); return sel || sidOf(n); }
const exs = () => resolve(PLAN[sid()], weekInfo(dayNow()));
function sess(create){
  const today = dkey(dayNow()), k = `${today}|${sid()}`;
  let e = docs.train.log[k];
  if (!e && create) e = docs.train.log[k] = { date:today, sid:sid(), wu:{}, ex:{}, cardio:false };
  return e;
}
function getX(ex, create){
  const now = dayNow(), today = dkey(now), e = sess(create), wi = weekInfo(now);
  if (e?.ex?.[ex.id]){
    // 减量挪过周：今天已经点开、但一组还没做的动作，按新的目标重算
    const old = e.ex[ex.id];
    if (!!old.t.deload !== !!wi.deload && !old.swap && !old.sets.some(s => s.done)) e.ex[ex.id] = virt(target(ex, today, wi));
    return e.ex[ex.id];
  }
  const x = virt(target(ex, today, wi));
  if (create) e.ex[ex.id] = x;
  return x;
}
const dims = x => x.swap || x.t;
// 热身组：跟着第一组正式重量算，改了重量、换了替代动作都跟着变。换成别的器械不从空杆起；哑铃按 2 kg、器械按 5 kg 取整
function rampOf(ex, x){
  if (!ex.ramp) return [];
  if (ex.bw && !x.swap) return [[0, 3]];   // 自重动作先做 3 个找感觉
  const n = x.swap ? x.swap.n : ex.n, w0 = x.sets[0]?.w ?? dims(x).w;
  if (!(w0 > 0)) return [];
  const st = x.swap ? (/哑铃|壶铃/.test(n) ? 2 : /器械|绳索|下拉/.test(n) ? 5 : 2.5) : ex.step === 2 ? 2 : ex.stack ? 5 : 2.5;
  const out = [];
  for (const [p, r] of ex.ramp){
    if (p === 0 && x.swap) continue;
    const w = p === 0 ? 20 : round(w0*p, st);
    if (w > 0 && w < w0 && !out.some(o => o[0] === w)) out.push([w, r]);
  }
  return out;
}

function draw(){
  const now = dayNow(), today = dkey(now), wi = weekInfo(now);
  if (viewDay !== today){ viewDay = today; sel = null; openIdx = null; editing = null; showAlt = {}; mfOpen = null; }
  const id = sid(), P = PLAN[id], L = resolve(P, wi), e = sess(false);
  const wk = wi.before ? "周一开始第 1 周" : wi.label ? wi.label : wi.deload ? "第 4 周　减量周" : `${wi.extra ? "正常周" : `第 ${wi.wk} 周`}　${even(wi) ? "双周" : "单周"}`;
  const head = `<section class="page train">
    <div class="top"><i></i><span>${now.getMonth()+1}.${now.getDate()}　周${WEEK[now.getDay()]}</span><span class="r">${wk}</span></div>
    <div class="seg" role="tablist"><button role="tab" data-act="seg" data-v="today" aria-selected="${seg === "today"}">今天</button><button role="tab" data-act="seg" data-v="week" aria-selected="${seg === "week"}">每周总结</button></div>`;
  if (seg === "week"){
    root.innerHTML = head + reviewHtml() + `<button class="link copy" data-act="copy">复制最近 7 天记录 ›</button></section>`;
    return;
  }
  let h = head + `
    <div class="ttl">${P.name}</div>
    <div class="metarow"><span class="meta">${L ? `约 ${P.mins} 分钟　${L.length} 个动作` : id === "rest" ? "今天不练" : "做完打个勾"}</span><button class="link" data-act="pick">${picking ? "收起" : "练别的 ›"}</button></div>`;
  if (picking) h += `<div class="chips">${pickList(now).map(k => `<button data-act="sel" data-sid="${k}"${k === id ? ' aria-pressed="true"' : ""}>${PLAN[k].name}</button>`).join("")}</div>`;

  if (P.cardio){
    h += `<div class="lbl">今天</div><div class="wus"><button class="warmup${e?.cardio ? " done" : ""}" data-act="cardio" data-key="cardio"><span class="one">${Array.isArray(P.cardio) ? P.cardio[even(wi) ? 1 : 0] : P.cardio}</span><span class="tick">${CHECK}</span></button></div>`;
  } else if (!L){
    const tm = new Date(now); tm.setDate(tm.getDate()+1);
    const tomorrow = PLAN[sidOf(tm)].name;
    h += `<p class="soon">今天休息，吃好睡好。明天${tomorrow}。</p>`;
  } else {
    h += `<div class="lbl">热身</div><div class="wus">${P.warm.map((w,i) => { const [t, c] = Array.isArray(w) ? w : [w];
      return `<button class="warmup${e?.wu?.[i] ? " done" : ""}" data-act="wu" data-i="${i}" data-key="wu${i}"><span class="wt"><span class="one">${t}</span>${c ? `<span class="cue one">${c}</span>` : ""}</span><span class="tick">${CHECK}</span></button>`; }).join("")}</div>`;
    const xs = L.map(ex => getX(ex, false));
    if (openIdx === null){ openIdx = xs.findIndex(x => x.sets.filter(s => s.done).length < dims(x).s); }
    const order = [...L.keys()].filter(i => L[i].act).concat([...L.keys()].filter(i => !L[i].act));
    let mainLbl = false;
    order.forEach(i => {
      const ex = L[i];
      if (!ex.act && !mainLbl){ mainLbl = true; h += `<div class="lbl">动作</div>`; }
      const x = xs[i], d = dims(x), done = x.sets.filter(s => s.done).length, fin = done >= d.s;
      const est = !x.swap && !ex.main && !ex.bw && hist(ex.id, today, true).length === 0;
      const sub = x.swap ? "今天换成了这个，不算进度" : [lastLine(ex, today), plateHint(ex, today, wi)].filter(Boolean).join("　") || ex.cue || "";
      const pair = !x.swap && ex.ss && L[i+1]?.ss === ex.ss ? "和下一个轮着做" : "";
      h += `<div class="ex${fin ? " fin" : ""}">
        <button class="exh" data-act="open" data-i="${i}">
          <span class="n one">${x.swap ? x.swap.n : ex.n}</span>
          <span class="s">${fmtW(d.w)} × ${rep(ex, d.r)} × ${d.s}${est ? '<em class="est">估</em>' : ""}</span>
        </button>${sub || pair ? `<div class="last one">${[pair, sub].filter(Boolean).join("　")}</div>` : ""}`;
      if (openIdx === i){
        h += `<div class="exb">`;
        {
          const ramp = rampOf(ex, x);
          if (ramp.length){
            h += `<div class="sub">热身组</div>` + ramp.map(([w,r],j) => `<div class="set warm${x.wd?.[j] ? " done" : ""}"><span class="w">${fmtW(w)} × ${r}</span><button class="tick" data-act="wset" data-i="${i}" data-j="${j}" data-key="w${i}-${j}" aria-label="完成">${CHECK}</button></div>`).join("");
            h += `<div class="sub">正式组</div>`;
          }
        }
        x.sets.forEach((s, j) => {
          const ed = editing && editing.i === i && editing.j === j;
          h += `<div class="set${s.done ? " done" : ""}"><button class="w" data-act="edit" data-i="${i}" data-j="${j}">${fmtW(s.w)} × ${rep(ex, s.r)}<span class="pen">${ed ? "收起" : "改"}</span></button><button class="tick" data-act="set" data-i="${i}" data-j="${j}" data-key="s${i}-${j}" aria-label="完成">${CHECK}</button></div>`;
          const typed = x.swap ? x.swap.w > 0 : ex.stack;   // 直接填数字
          if (ed) h += `<div class="ed">
            <span>重量</span>${typed
              ? `<input class="win" type="text" inputmode="decimal" autocomplete="off" value="${num(s.w)}" data-i="${i}" data-j="${j}" aria-label="重量（公斤）"><em>kg</em>`
              : `<button data-act="w-" data-i="${i}" data-j="${j}" aria-label="减重量">−</button><b>${fmtW(s.w)}</b><button data-act="w+" data-i="${i}" data-j="${j}" aria-label="加重量">＋</button>`}
            <span>次数</span><button data-act="r-" data-i="${i}" data-j="${j}" aria-label="减次数">−</button><b>${s.r}</b><button data-act="r+" data-i="${i}" data-j="${j}" aria-label="加次数">＋</button></div>`;
        });
        if (showAlt[i]){
          h += `<div class="alt"><span class="h">换成</span>${ex.alt.map((a,k) => `<button data-act="alt" data-i="${i}" data-k="${k}"><span class="one">${a[0]}</span><span>${fmtW(a[1])} × ${a[2]} × ${a[3]}</span></button>`).join("")}${x.swap ? `<button data-act="unswap" data-i="${i}"><span class="one">换回${ex.n}</span><span></span></button>` : ""}</div>`;
        } else h += `<button class="link swapbtn" data-act="showalt" data-i="${i}">换动作 ›</button>`;
        h += `</div>`;
      }
      // 做完了，或者没做完就去练别的了，都可以点
      if (done && (fin || openIdx !== i)) h += moveFeel(ex, x, i, e);
      h += `</div>`;
    });
    const all = xs.every(x => x.sets.filter(s => s.done).length >= dims(x).s);
    if (xs.some(x => nDone(x))){
      const f = e?.feel || {};
      h += `<div class="lbl">今天整体</div><div class="feel">
        <div class="fr"><span>练完感觉</span><div class="chips">${LVL.map((t,k) => `<button data-act="lvl" data-i="${k}"${f.lvl === k ? ' aria-pressed="true"' : ""}>${t}</button>`).join("")}</div></div>
        <input class="note" type="text" maxlength="200" autocomplete="off" placeholder="睡得怎样、累不累，想写就写一句" value="${esc(f.note || "")}" aria-label="训练感受"></div>`;
    }
    if (all) h += `<p class="soon">今天练完了。蛋白粉兑牛奶，别忘了。</p>`;
  }
  h += `<button class="link copy" data-act="copy">复制最近 7 天记录 ›</button>`;
  h += `</section>`;
  root.innerHTML = h;
  if (popKey){ const el = root.querySelector(`[data-key="${popKey}"]`); const t = el?.classList.contains("tick") ? el : el?.querySelector(".tick"); if (t){ t.classList.remove("pop"); void t.offsetWidth; t.classList.add("pop"); } popKey = null; }
}

function onClick(ev){
  const b = ev.target.closest("[data-act]"); if (!b || !root.contains(b)) return;
  const act = b.dataset.act, i = +b.dataset.i, j = +b.dataset.j;
  const L = exs(), ex = L?.[i];
  let save = false;
  switch (act){
    case "seg": seg = b.dataset.v; draw(); root.scrollTop = 0; return;
    case "oldrv": oldRv = oldRv === i ? null : i; break;
    case "mfo": mfOpen = i; draw(); root.querySelector("input.mnote")?.focus(); return;
    case "mf": {
      const x = getX(ex, true), e = sess(true), key = byRep(ex) ? "rir" : "ease", k = +b.dataset.k;
      x.feel = { ...(x.feel || {}), [key]: k }; if (isMain(ex) && e.feel) delete e.feel.rir;
      mfOpen = null; save = true; break;
    }
    case "lvl": { const e = sess(true); e.feel ||= {}; e.feel[act] = e.feel[act] === i ? null : i; save = true; break; }
    case "pick": picking = !picking; break;
    case "sel": sel = b.dataset.sid; picking = false; openIdx = null; editing = null; showAlt = {}; mfOpen = null; break;
    case "cardio": { const e = sess(true); e.cardio = !e.cardio; save = true; popKey = "cardio"; break; }
    case "wu": { const e = sess(true); e.wu[i] = !e.wu[i]; save = true; popKey = "wu"+i; break; }
    case "open": openIdx = openIdx === i ? -1 : i; editing = null; break;
    case "wset": { const x = getX(ex, true); x.wd ||= {}; x.wd[j] = !x.wd[j]; save = true; popKey = `w${i}-${j}`; primeAudio(); wake(); break; }
    case "set": {
      const x = getX(ex, true), s = x.sets[j]; s.done = !s.done; save = true; popKey = `s${i}-${j}`;
      editing = null; primeAudio(); wake();
      if (s.done){
        const d = dims(x), left = x.sets.findIndex(z => !z.done), name = x.swap ? x.swap.n : ex.n;
        // 轮着做的一对：A 做完一组跳到 B，中间计 30 秒（走过去、调重量）；B 做完按 rest 休息
        const undone = k => { const z = getX(L[k], false); return z.sets.findIndex(q => !q.done); };
        const isA = ex.ss && !x.swap && L[i+1]?.ss === ex.ss, isB = ex.ss && !x.swap && L[i-1]?.ss === ex.ss;
        const jump = k => setTimeout(() => { openIdx = k; draw(); }, 450);
        if (isA && undone(i+1) >= 0 && nDone(getX(L[i+1], false)) < nDone(x)){ startTimer(PAIR_REST, `${L[i+1].n}　第 ${undone(i+1)+1} 组`); jump(i+1); }
        else if (isB && undone(i-1) >= 0){ startTimer(ex.rest, `${L[i-1].n}　第 ${undone(i-1)+1} 组`); jump(i-1); }
        else if (left >= 0) startTimer(ex.rest, `${name}　第 ${left+1} 组`);
        else {
          const xs = L.map(e2 => getX(e2, false));
          const nx = xs.findIndex((z, k) => k > i && z.sets.filter(q => q.done).length < dims(z).s);
          if (nx >= 0){ startTimer(ex.rest, (xs[nx].swap ? xs[nx].swap.n : L[nx].n)); setTimeout(() => { openIdx = nx; draw(); }, 450); }
          else stopTimer();
        }
        void d;
      }
      break;
    }
    case "edit": editing = editing && editing.i === i && editing.j === j ? null : { i, j }; break;
    case "w+": case "w-": {
      const x = getX(ex, true), st = (x.swap ? 2.5 : ex.step) || 2.5, s = x.sets[j];
      const nw = Math.max(0, round(s.w + (act === "w+" ? st : -st), st));
      for (let k = j; k < x.sets.length; k++) if (k === j || !x.sets[k].done) x.sets[k].w = nw;
      save = true; break;
    }
    case "r+": case "r-": { const x = getX(ex, true), s = x.sets[j], st = ex.rs || 1; s.r = Math.max(0, s.r + (act === "r+" ? st : -st)); save = true; break; }
    case "copy": copyWeek(); break;
    case "showalt": showAlt[i] = true; break;
    case "alt": {
      const x = getX(ex, true), a = ex.alt[+b.dataset.k];
      x.swap = { n:a[0], w:a[1], r:a[2], s:a[3] };
      x.sets = Array.from({length:a[3]}, () => ({ w:a[1], r:a[2], done:false })); x.wd = {};
      showAlt[i] = false; editing = null; save = true; break;
    }
    case "unswap": {
      const x = getX(ex, true); x.swap = null;
      x.sets = Array.from({length:x.t.s}, () => ({ w:x.t.w, r:x.t.r, done:false })); showAlt[i] = false; save = true; break;
    }
  }
  if (save) saveDoc("train", 800);
  if (act !== "mfo" && act !== "mf") mfOpen = null;
  draw();
}

// 填重量：这一组和后面还没做的组一起改。不整页重画，只改那几行的字，免得输入框失焦时吞掉紧接着的那一下点击
function onChange(ev){
  const el = ev.target;
  if (el.matches?.("input.mnote")){
    const ex = exs()?.[+el.dataset.i]; if (!ex) return;
    const x = getX(ex, true), e = sess(true); x.feel ||= isMain(ex) && e.feel?.rir != null ? { rir:e.feel.rir } : {};
    x.feel.note = el.value.trim().slice(0, 120); saveDoc("train", 400);
    // 等这一下点击走完再收起，免得按钮在手指底下换位置
    setTimeout(() => { if (!typing()){ mfOpen = null; draw(); } }, 300);
    return;
  }
  if (el.matches?.("input.note")){ const e = sess(true); e.feel ||= {}; e.feel.note = el.value.trim().slice(0, 200); saveDoc("train", 400); return; }
  if (!el.matches?.("input.win")) return;
  const i = +el.dataset.i, j = +el.dataset.j, ex = exs()?.[i]; if (!ex) return;
  const x = getX(ex, true), v = parseFloat(String(el.value).replace(",", "."));
  if (!isFinite(v) || v < 0 || v > 500){ el.value = num(x.sets[j].w); return; }
  const nw = Math.round(v*100)/100;
  for (let k = j; k < x.sets.length; k++) if (k === j || !x.sets[k].done){
    x.sets[k].w = nw;
    const t = root.querySelector(`button.w[data-i="${i}"][data-j="${k}"]`)?.firstChild;
    if (t && t.nodeType === 3) t.nodeValue = `${fmtW(nw)} × ${rep(ex, x.sets[k].r)}`;
  }
  el.value = num(nw);
  saveDoc("train", 800);
}
function onFocus(ev){ const el = ev.target; if (el.matches?.("input.win")) setTimeout(() => { try { el.setSelectionRange(0, el.value.length); } catch(e) {} }, 0); }

export function renderTrain(view, opts = {}){
  onPage = true; if (opts.toast) toastFn = opts.toast;
  root = view; root.onclick = onClick; root.onchange = onChange;
  if (!root.__winFocus){ root.__winFocus = true; root.addEventListener("focusin", onFocus); }
  draw(); loadCoach();
  if (timerEl) timerEl.hidden = !(tRunning || timerEl.classList.contains("end"));
}
export function leaveTrain(){
  onPage = false;
  if (root && root.onclick === onClick){ root.onclick = null; root.onchange = null; }
  if (timerEl) timerEl.hidden = true;
  if (wl){ try { wl.release(); } catch(e) {} wl = null; }
}
export function redrawTrain(){ if (onPage && !typing()) draw(); }
document.addEventListener("visibilitychange", () => { if (!document.hidden) loadCoach(); });
loadCoach();
// 每次训练记录同步上去时，顺带存一份最近 35 天的文字版（docs 表 train_report），每周总结读这个
setDerived("train", "train_report", () => ({ text: weekText(35), at: new Date().toISOString() }));
