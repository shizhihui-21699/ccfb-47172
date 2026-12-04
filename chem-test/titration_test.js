'use strict';
require('./chem.js');
const E = globalThis.ChemEngine;
let pass = 0, fail = 0;
function check(name, got, want, tol) {
  const ok = Math.abs(got - want) <= tol;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${got.toFixed(3)} 期望≈${want} (±${tol})`);
  ok ? pass++ : fail++;
}
function ok(name, cond, info) {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${info ? ' — ' + info : ''}`);
  cond ? pass++ : fail++;
}
const sub = id => E.SUB_MAP[id];
function tit(a, Ca, t, Ct, V0 = 20) {
  return E.makeTitration({ analyte: sub(a), Ca, titrant: sub(t), Ct, V0 });
}

// 1. 0.1M HCl ← 0.1M NaOH：Ve=20mL，±0.1% 突跃 4.30→9.70
{
  const T = tit('hcl', 0.1, 'naoh', 0.1);
  check('强酸强碱 Ve', T.eqVolumes[0], 20, 0.01);
  const j = T.jumps[0];
  check('强酸强碱 突跃下限', j.jumpLo, 4.30, 0.1);
  check('强酸强碱 突跃上限', j.jumpHi, 9.70, 0.1);
  check('强酸强碱 计量点 pH=7', T.stateAt(20).pH, 7.0, 0.02);
  ok('强酸强碱 突跃明显', j.distinct, `一滴ΔpH=${j.oneDrop.toFixed(2)}`);
}

// 2. 0.1M HAc ← 0.1M NaOH：突跃 7.74→9.70，起点 pH=2.87
{
  const T = tit('hac', 0.1, 'naoh', 0.1);
  check('HAc 初始 pH', T.stateAt(0).pH, 2.87, 0.05);
  const j = T.jumps[0];
  check('HAc 突跃下限', j.jumpLo, 7.74, 0.12);
  check('HAc 突跃上限', j.jumpHi, 9.70, 0.12);
  check('HAc 计量点 pH', T.stateAt(20).pH, 8.72, 0.05);
  ok('酚酞应合适', E.judgeIndicator(E.INDICATORS.find(i => i.id === 'pp'), T.jumps)[0].suitable);
  ok('甲基橙不合适', !E.judgeIndicator(E.INDICATORS.find(i => i.id === 'mo'), T.jumps)[0].suitable);
}

// 3. 0.1M NH3 ← 0.1M HCl：突跃 4.30→6.26，起点 11.1
{
  const T = tit('nh3', 0.1, 'hcl', 0.1);
  check('NH3 初始 pH', T.stateAt(0).pH, 11.12, 0.08);
  const j = T.jumps[0];
  check('NH3 突跃下限', j.jumpLo, 4.30, 0.12);
  check('NH3 突跃上限', j.jumpHi, 6.26, 0.15);
  ok('甲基红应合适', E.judgeIndicator(E.INDICATORS.find(i => i.id === 'mr'), T.jumps)[0].suitable);
  ok('酚酞不合适', !E.judgeIndicator(E.INDICATORS.find(i => i.id === 'pp'), T.jumps)[0].suitable);
}

// 4. H3PO4 ← NaOH：三个计量点，前两个突跃明显，第三个不明显
{
  const T = tit('h3po4', 0.1, 'naoh', 0.1);
  check('磷酸 Ve1', T.eqVolumes[0], 20, 0.01);
  check('磷酸 Ve2', T.eqVolumes[1], 40, 0.01);
  check('磷酸 Ve3', T.eqVolumes[2], 60, 0.01);
  ok('第一突跃明显', T.jumps[0].distinct, `±3滴ΔpH=${T.jumps[0].drop3.toFixed(2)}`);
  ok('第二突跃明显', T.jumps[1].distinct, `±3滴ΔpH=${T.jumps[1].drop3.toFixed(2)}`);
  ok('第三突跃不明显', !T.jumps[2].distinct, `±3滴ΔpH=${T.jumps[2].drop3.toFixed(2)}`);
  check('Ve1 pH≈4.7', T.stateAt(20).pH, 4.7, 0.1);
  check('Ve2 pH≈9.7', T.stateAt(40).pH, 9.7, 0.2);
}

// 5. Na2CO3 ← HCl：两个计量点（HCO3-、H2CO3）
{
  const T = tit('na2co3', 0.1, 'hcl', 0.1);
  check('碳酸钠 Ve1', T.eqVolumes[0], 20, 0.01);
  check('碳酸钠 Ve2', T.eqVolumes[1], 40, 0.01);
  check('碳酸钠初始 pH', T.stateAt(0).pH, 11.65, 0.15);
  check('Ve1 (HCO3-) pH≈8.3', T.stateAt(20).pH, 8.31, 0.15);
  check('Ve2 (H2CO3) pH≈3.9', T.stateAt(40).pH, 3.9, 0.2);
}

// 6. H2SO4 ← NaOH：二元，两步合并为一个大突跃
{
  const T = tit('h2so4', 0.05, 'naoh', 0.1);
  check('硫酸 Ve(总量)', T.eqVolumes[1], 20, 0.01);
  check('硫酸初始 pH', T.stateAt(0).pH, 1.23, 0.1);
  ok('硫酸突跃明显', T.jumps[1].distinct);
}

// 7. 柠檬酸 ← NaOH：三个 Ka 接近（ΔpKa 小），前两步无独立突跃，仅总计量点可滴定
{
  const T = tit('h3cit', 0.1, 'naoh', 0.1);
  ok('柠檬酸前两步无独立突跃', !T.jumps[0].distinct && !T.jumps[1].distinct);
  ok('柠檬酸总计量点可滴定', T.jumps[2].distinct, `±3滴ΔpH=${T.jumps[2].drop3.toFixed(2)}`);
}

// 8. 草酸 ← NaOH：两步（Ka1 强，第一步不明显，第二步明显）
{
  const T = tit('h2ox', 0.1, 'naoh', 0.1);
  ok('草酸第二步突跃明显', T.jumps[1].distinct);
}

// 9. 采样曲线在突跃处足够密，且存在相邻采样点从酸性跨到碱性（突跃被画成陡线）
{
  const T = tit('hcl', 0.1, 'naoh', 0.1);
  const pts = E.sampleCurve(T);
  const near = pts.filter(p => Math.abs(p.V - 20) <= 0.5);
  ok('突跃附近采样点密集', near.length >= 20, `${near.length} 点`);
  let crossed = null;
  for (let i = 1; i < pts.length; i++) {
    const dV = pts[i].V - pts[i - 1].V;
    if (dV <= 0.02 && pts[i - 1].pH <= 7 && pts[i].pH >= 7) {
      crossed = [pts[i - 1], pts[i]]; break;
    }
  }
  ok('存在夹住 pH7 的极近距离点对（突跃画成陡线）', !!crossed,
    crossed ? `${crossed[0].pH.toFixed(2)}@${crossed[0].V.toFixed(4)}mL → ${crossed[1].pH.toFixed(2)}@${crossed[1].V.toFixed(4)}mL（ΔV=${((crossed[1].V-crossed[0].V)*1000).toFixed(2)}μL）` : '');
}

// 10. 弱-弱滴定（HAc ← NH3）：计量点 pH=7 附近无突跃
{
  const T = tit('hac', 0.1, 'nh3', 0.1);
  check('弱-弱计量点 pH≈7', T.stateAt(20).pH, 7.0, 0.05);
  ok('弱-弱滴定仅弱突跃（无陡峭跳变，不能准确直接滴定）', T.jumps[0].weak && !T.jumps[0].sharp,
     `±3滴ΔpH=${T.jumps[0].drop3.toFixed(2)}`);
}

// 11. 极弱碱苯胺 (pKb≈9.4) 与强酸：突跃很弱，提示无法准确滴定
{
  const T = tit('aniline', 0.1, 'hcl', 0.1);
  ok('苯胺滴定突跃不明显', !T.jumps[0].distinct,
     `±3滴ΔpH=${T.jumps[0].drop3.toFixed(2)}`);
}

// 12. 指示剂颜色插值：甲基橙在 3.1 以下红、4.4 以上黄
{
  const mo = E.INDICATORS.find(i => i.id === 'mo');
  ok('甲基橙酸性色', E.indicatorColor(mo, 2) === mo.acid);
  ok('甲基橙碱性色', E.indicatorColor(mo, 6) === mo.base);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
