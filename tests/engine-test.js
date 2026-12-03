// 从 titration.html 抽取第一段 <script>（纯化学引擎），在同一 eval 作用域内做数值验证
const fs = require("fs");
const html = fs.readFileSync("/Users/shizhihui/ccfb/runs/47172/workspace/titration.html", "utf8");
const m = html.match(/<script>\s*"use strict";([\s\S]*?)<\/script>/);
if (!m) { console.error("engine script not found"); process.exit(1); }

const harness = `
let pass = 0, fail = 0;
function check(name, got, expected, tol) {
  const ok = Math.abs(got - expected) <= tol;
  console.log((ok ? "PASS" : "FAIL") + "  " + name + ": 计算=" + got.toFixed(4) + " 期望≈" + expected + " (±" + tol + ")");
  ok ? pass++ : fail++;
}
const byId = id => SUBSTANCES.find(s => s.id === id);
function st(id, c0, ct, vt) { return { subst: byId(id), c0, ct, vt }; }

console.log("---- 初始 pH（未滴加）----");
check("0.1M HCl 强酸",        pHAt(st("HCl",0.1,0.1,0)),      1.00, 0.02);
check("0.01M HCl",            pHAt(st("HCl",0.01,0.1,0)),     2.00, 0.02);
check("0.1M NaOH 强碱",       pHAt(st("NaOH",0.1,0.1,0)),    13.00, 0.02);
check("0.1M KOH",             pHAt(st("KOH",0.1,0.1,0)),     13.00, 0.02);
check("0.1M HAc 弱酸",        pHAt(st("HAc",0.1,0.1,0)),      2.88, 0.03);
check("0.01M HAc(浓度更稀)",  pHAt(st("HAc",0.01,0.1,0)),     3.38, 0.04);
check("0.1M HF",              pHAt(st("HF",0.1,0.1,0)),       2.12, 0.04);
check("0.1M HCN 极弱酸",      pHAt(st("HCN",0.1,0.1,0)),      5.10, 0.05);
check("0.1M NH3 弱碱",        pHAt(st("NH3",0.1,0.1,0)),     11.11, 0.04);
check("0.1M 甲胺",            pHAt(st("MeNH2",0.1,0.1,0)),   11.82, 0.05);
check("0.1M 苯胺 极弱碱",     pHAt(st("aniline",0.1,0.1,0)),  8.80, 0.06);
check("0.1M H3PO4 多元酸",    pHAt(st("H3PO4",0.1,0.1,0)),    1.62, 0.05);
check("0.1M H2SO4",           pHAt(st("H2SO4",0.1,0.1,0)),    0.97, 0.06);
check("0.1M H2CO3",           pHAt(st("H2CO3",0.1,0.1,0)),    3.68, 0.05);
check("0.1M 草酸",            pHAt(st("H2C2O4",0.1,0.1,0)),   1.28, 0.06);

console.log("---- 滴定过程特征点 ----");
check("HAc 半中和 pH=pKa",    pHAt(st("HAc",0.1,0.1,12.5)),   4.76, 0.03);
check("HAc 计量点(醋酸根水解)",pHAt(st("HAc",0.1,0.1,25.0)),  8.73, 0.05);
check("HAc 过量10%碱",        pHAt(st("HAc",0.1,0.1,27.5)),  11.70, 0.15);
check("HCl 计量点 pH=7",      pHAt(st("HCl",0.1,0.1,25.0)),   7.00, 0.02);
check("HCl 计量点前0.1% pH≈4.30", pHAt(st("HCl",0.1,0.1,24.975)), 4.30, 0.10);
check("HCl 计量点后0.1% pH≈9.70", pHAt(st("HCl",0.1,0.1,25.025)), 9.70, 0.10);
check("NH3 半中和 pH=9.25",   pHAt(st("NH3",0.1,0.1,12.5)),   9.25, 0.04);
check("NH3 计量点(NH4+水解)",  pHAt(st("NH3",0.1,0.1,25.0)),   5.28, 0.05);
check("H3PO4 第一计量点(两性)", pHAt(st("H3PO4",0.1,0.1,25.0)), 4.66, 0.08);
check("H3PO4 第二计量点(两性)", pHAt(st("H3PO4",0.1,0.1,50.0)), 9.55, 0.15);

console.log("---- 突跃幅度（多元酸用 ±1% 当量窗口，与教材可分辨判据一致）----");
function jump(id, c0, ct, k, frac) {
  const s = st(id, c0, ct, 0);
  const ve = equivalenceVolume(s, k);
  const delta = (frac || 0.001) * equivalenceVolume(s, 1);
  const pBefore = pHAt({ ...s, vt: Math.max(0, ve - delta) });
  const pAfter  = pHAt({ ...s, vt: ve + delta });
  return { ve, pBefore, pAfter, d: Math.abs(pAfter - pBefore) };
}
const j1 = jump("HCl",0.1,0.1,1);
console.log("  HCl/NaOH:  Ve=" + j1.ve.toFixed(2) + "mL  pH " + j1.pBefore.toFixed(2) + "→" + j1.pAfter.toFixed(2) + " Δ=" + j1.d.toFixed(2));
check("HCl 强突跃 ΔpH>5", j1.d, 5.4, 0.6);
const j2 = jump("HAc",0.1,0.1,1);
console.log("  HAc/NaOH:  Ve=" + j2.ve.toFixed(2) + "mL  pH " + j2.pBefore.toFixed(2) + "→" + j2.pAfter.toFixed(2) + " Δ=" + j2.d.toFixed(2));
check("HAc 突跃 ΔpH≈1.95（±0.1%当量严格值）", j2.d, 1.95, 0.15);
const j3 = jump("NH3",0.1,0.1,1);
console.log("  NH3/HCl:   Ve=" + j3.ve.toFixed(2) + "mL  pH " + j3.pBefore.toFixed(2) + "→" + j3.pAfter.toFixed(2) + " Δ=" + j3.d.toFixed(2));
check("NH3 突跃 ΔpH≈1.95", j3.d, 1.95, 0.15);
const p1 = jump("H3PO4",0.1,0.1,1,0.01), p2j = jump("H3PO4",0.1,0.1,2,0.01), p3 = jump("H3PO4",0.1,0.1,3,0.01);
console.log("  H3PO4 EP1(±1%): pH " + p1.pBefore.toFixed(2) + "→" + p1.pAfter.toFixed(2) + " Δ=" + p1.d.toFixed(2));
console.log("  H3PO4 EP2(±1%): pH " + p2j.pBefore.toFixed(2) + "→" + p2j.pAfter.toFixed(2) + " Δ=" + p2j.d.toFixed(2));
console.log("  H3PO4 EP3(±1%): pH " + p3.pBefore.toFixed(2) + "→" + p3.pAfter.toFixed(2) + " Δ=" + p3.d.toFixed(2) + " (Ka3 太弱，应几乎无突跃)");
check("H3PO4 第一突跃可分辨（ΔpH≈1.1）", p1.d, 1.10, 0.2);
check("H3PO4 第二突跃可分辨（ΔpH≈1.0）", p2j.d, 1.00, 0.2);
check("H3PO4 第三突跃不可分辨 <0.2", p3.d, 0.03, 0.15);

console.log("---- 电荷平衡残差（全体系体积扫描）----");
let worst = 0;
for (const id of ["HCl","H2SO4","H3PO4","H2CO3","HAc","HCN","NaOH","NH3","aniline","N2H4"]) {
  const s0 = st(id, 0.1, 0.1, 0);
  const veMax = equivalenceVolume(s0, s0.subst.n);
  for (let i = 0; i <= 50; i++) {
    const s = { ...s0, vt: (veMax * 1.15) * i / 50 };
    const built = buildSystems(s);
    const h = solveH(built.systems, built.strongNet);
    worst = Math.max(worst, Math.abs(chargeBalance(h, built.systems, built.strongNet)));
  }
}
console.log("  全体系扫描最大残差 = " + worst.toExponential(2) + " mol/L（要求 < 1e-10）");
if (worst < 1e-10) pass++; else { fail++; console.log("FAIL 残差过大"); }

console.log("---- 单调性：pH 随滴定体积单调（酸→升，碱→降）----");
for (const id of ["HAc","H3PO4","H2SO4","NH3","NaOH"]) {
  const s0 = st(id, 0.1, 0.1, 0);
  const veMax = equivalenceVolume(s0, s0.subst.n);
  let prev = pHAt({ ...s0, vt: 0 }), mono = true;
  for (let i = 1; i <= 200; i++) {
    const cur = pHAt({ ...s0, vt: veMax * 1.12 * i / 200 });
    if (isAcid(s0.subst) ? cur < prev - 1e-9 : cur > prev + 1e-9) mono = false;
    prev = cur;
  }
  console.log("  " + id + ": " + (mono ? "单调 ✔" : "不单调 ✘"));
  mono ? pass++ : fail++;
}

console.log("\\n结果: " + pass + " 通过 / " + fail + " 失败");
result = { pass, fail };
`;

const resultHolder = {};
const runner = new Function("result", m[1].replace('"use strict";', "") + "\n" + harness);
runner(resultHolder);
process.exit(resultHolder.fail ? 1 : 0);
