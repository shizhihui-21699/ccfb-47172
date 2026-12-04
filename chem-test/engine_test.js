'use strict';
// 精确酸碱平衡求解器验证脚本（与页面内引擎保持一致的算法）
const KW = 1e-14;

// systems: {n(最质子化形态电荷), Ka:[...], C:分析浓度}
// spectators: 净固定电荷浓度（正电荷离子为正，如 Na+；负电荷离子为负，如 Cl-）
function solveH(systems, spectators) {
  function chargeAt(H) {
    let c = 0;
    for (const s of systems) {
      const Ka = s.Ka;
      const m = Ka.length;
      let den = 0;
      let term = 1; // k=0 项 = 1（分母统一除以 H^m 后的形式）
      let powers = [1]; // powers[k] = ∏_{j<k} Ka[j] / H... 用回原始形式更直观
      // 原始形式：分母 Σ_{k=0..m} H^(m-k) * ∏_{j<k} Ka[j]
      den = 0;
      let prod = 1;
      const terms = [];
      for (let k = 0; k <= m; k++) {
        // term_k = H^(m-k) * prod(Ka[0..k-1])
        let t = Math.pow(H, m - k) * prod;
        terms.push(t);
        den += t;
        if (k < m) prod *= Ka[k];
      }
      let num = 0;
      for (let k = 0; k <= m; k++) {
        num += (s.n - k) * terms[k];
      }
      c += s.C * num / den;
    }
    c += spectators;
    return c;
  }
  function f(H) {
    return H - KW / H + chargeAt(H); // 电荷平衡残差：[H+]-[OH-]+体系净电荷+旁观离子=0
  }
  let lo = 1e-15, hi = 1e2;
  let flo = f(lo);
  for (let i = 0; i < 200; i++) {
    const mid = Math.sqrt(lo * hi);
    const fm = f(mid);
    if (flo * fm <= 0) { hi = mid; }
    else { lo = mid; flo = fm; }
  }
  return Math.sqrt(lo * hi);
}

// 单体系便捷封装
function pHof(systems, spectators = 0) {
  const H = solveH(systems, spectators);
  return -Math.log10(H);
}

function approx(v, t, tol) { return Math.abs(v - t) <= tol; }
let pass = 0, fail = 0;
function check(name, got, want, tol) {
  const ok = approx(got, want, tol);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: pH=${got.toFixed(3)} 期望≈${want} (±${tol})`);
  ok ? pass++ : fail++;
}

// 1. 纯水
check('纯水', pHof([]), 7.0, 0.02);

// 2. 0.1 M HCl
check('0.1M HCl 强酸', pHof([], -0.1), 1.0, 0.02);

// 3. 0.1 M NaOH
check('0.1M NaOH 强碱', pHof([], 0.1), 13.0, 0.02);

// 4. 0.1 M HAc (Ka=1.8e-5)，近似公式 pH≈2.87
check('0.1M 醋酸', pHof([{ n: 0, Ka: [1.8e-5], C: 0.1 }]), 2.87, 0.05);

// 5. 0.1 M NH3 (Kb=1.8e-5)，近似 pH≈11.13
check('0.1M 氨水', pHof([{ n: 1, Ka: [5.6e-10], C: 0.1 }]), 11.13, 0.05);

// 6. 0.01 M H3PO4 初始
check('0.01M 磷酸', pHof([{ n: 0, Ka: [7.5e-3, 6.2e-8, 4.8e-13], C: 0.01 }]), 2.24, 0.1);

// 7. 0.1 M Na2CO3 (CO3^2- 起始；体系最质子化形态 H2CO3 电荷 n=0，初始全在 k=2 形态)
// CO3^2-: Kb1=Kw/Ka2=2.1e-4, Kb2=Kw/Ka1=2.3e-8；近似 pH≈11.6
check('0.1M 碳酸钠', pHof([{ n: 0, Ka: [4.3e-7, 4.7e-11], C: 0.1 }], +0.2), 11.6, 0.15);

// 8. 醋酸-醋酸钠缓冲液 0.1/0.1，pH=pKa=4.74
check('HAc/Ac- 缓冲(等浓度)', pHof([{ n: 0, Ka: [1.8e-5], C: 0.2 }], 0.1), 4.74, 0.05);

// 9. 硼酸 0.1M (Ka=5.8e-10)，极弱酸，近似 pH≈5.12
check('0.1M 硼酸(极弱酸)', pHof([{ n: 0, Ka: [5.8e-10], C: 0.1 }]), 5.12, 0.1);

// 10. 滴定：25mL 0.1M HAc + 25mL 0.1M NaOH（计量点，Ac- 0.05M）
// Ac- Kb=5.6e-10，pH≈8.73
{
  const V = 50; // mL
  const sys = { n: 0, Ka: [1.8e-5], C: 2.5 / V };
  const spec = 2.5 / V; // Na+
  check('HAc 计量点(碱性)', pHof([sys], spec), 8.73, 0.05);
}

// 11. 滴定：25mL 0.1M NH3 + 25mL 0.1M HCl（计量点，NH4+ 0.05M，酸性）
// pH≈5.28
{
  const V = 50;
  const sys = { n: 1, Ka: [5.6e-10], C: 2.5 / V };
  const spec = -2.5 / V; // Cl-
  check('NH3 计量点(酸性)', pHof([sys], spec), 5.28, 0.05);
}

// 12. 磷酸三级计量点 pH（25mL 0.1M H3PO4，用 0.1M NaOH）
// 第一计量点 H2PO4-: pH≈(pKa1+pKa2)/2=4.66
{
  const V = 50;
  const sys = { n: 0, Ka: [7.5e-3, 6.2e-8, 4.8e-13], C: 2.5 / V };
  check('H3PO4 第一计量点', pHof([sys], 2.5 / V), 4.66, 0.1);
}
// 第二计量点 HPO4^2-: 50mL NaOH，pH≈(pKa2+pKa3)/2=9.76
{
  const V = 75;
  const sys = { n: 0, Ka: [7.5e-3, 6.2e-8, 4.8e-13], C: 2.5 / V };
  check('H3PO4 第二计量点', pHof([sys], 5.0 / V), 9.76, 0.15);
}
// 第三计量点 PO4^3- 水解很强，近似 pH≈12.3（0.025M PO4^3-, Kb1=Kw/Ka3≈0.021）
{
  const V = 100;
  const sys = { n: 0, Ka: [7.5e-3, 6.2e-8, 4.8e-13], C: 2.5 / V };
  check('H3PO4 第三计量点', pHof([sys], 7.5 / V), 12.35, 0.25);
}

// 13. 强酸滴定强碱计量点 = 7
{
  check('HCl+NaOH 计量点', pHof([], 0), 7.0, 0.02);
}

// 14. 半中和点：12.5mL NaOH 加入 25mL 0.1M HAc，pH 应≈pKa=4.74
{
  const V = 37.5;
  const sys = { n: 0, Ka: [1.8e-5], C: 2.5 / V };
  check('HAc 半中和点 pH=pKa', pHof([sys], 1.25 / V), 4.74, 0.05);
}

// 15. 硫酸 0.05M（H2SO4: Ka1 完全→用 1e3 表示, Ka2=0.012）
// 期望 [H+]≈0.0586，pH≈1.23
check('0.05M H2SO4', pHof([{ n: 0, Ka: [1e3, 0.012], C: 0.05 }]), 1.23, 0.1);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
