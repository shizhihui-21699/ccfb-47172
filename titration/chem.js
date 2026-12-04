/* ============================================================
 * chem.js — 酸碱平衡精确求解引擎 + 物质/指示剂数据库（原生 JS，无依赖）
 *
 * 核心方法：不使用任何近似公式，对任意弱酸/弱碱/多元酸混合体系，
 * 写出严格电荷平衡方程，在 [H+] 对数空间二分求根。
 *
 * 多元体系 H_mL（最质子化形态电荷 n0，各级 Ka[0..m-1]）：
 *   形态 H_{m-k}L^(n0-k) 的分布分数 alpha_k
 *     = H^(m-k)·ΠKa[0..k-1] / Σ_j H^(m-j)·ΠKa[0..j-1]
 * 电荷平衡：[H+] - [OH-] + Σ体系 C·Σ alpha_k·(n0-k) + 旁观离子净电荷 = 0
 * ============================================================ */
(function (global) {
  'use strict';

  const KW = 1.0e-14; // 25°C 水的离子积

  /**
   * 求混合体系平衡 [H+]
   * @param {Array} systems  [{ n0, Ka:[...], C:分析浓度(mol/L) }]
   * @param {number} spectators 旁观离子净正电荷浓度（Na+ 为正、Cl- 为负）
   * @returns {number} [H+] mol/L
   */
  function solveH(systems, spectators) {
    function systemCharge(s, H) {
      const Ka = s.Ka, m = Ka.length;
      let den = 0, prod = 1;
      const terms = [];
      for (let k = 0; k <= m; k++) {
        const t = Math.pow(H, m - k) * prod; // 分母第 k 项（未归一化）
        terms.push(t);
        den += t;
        if (k < m) prod *= Ka[k];
      }
      let num = 0;
      for (let k = 0; k <= m; k++) num += (s.n0 - k) * terms[k];
      return s.C * num / den;
    }
    // 残差 f(H) = 0；f 随 H 单调递增
    function f(H) {
      let c = H - KW / H + spectators;
      for (const s of systems) c += systemCharge(s, H);
      return c;
    }
    let lo = 1e-15, hi = 10; // pH 15 ~ -1，覆盖中学全部情形
    let flo = f(lo);
    for (let i = 0; i < 200; i++) {
      const mid = Math.sqrt(lo * hi); // 对数空间二分
      const fm = f(mid);
      if (flo * fm <= 0) { hi = mid; }
      else { lo = mid; flo = fm; }
    }
    return Math.sqrt(lo * hi);
  }

  function solvePH(systems, spectators) {
    return -Math.log10(solveH(systems, spectators) || 1e-15);
  }

  /* ---------------- 物质数据库（16 种，25°C 常数） ---------------- */
  // weak 体系用 sysId 归并同一共轭体系（如 H2CO3 / Na2CO3）
  const SYSTEMS = {
    acetate:    { n0: 0, Ka: [1.8e-5], species: ['CH3COOH', 'CH3COO-'] },
    oxalate:    { n0: 0, Ka: [5.9e-2, 6.4e-5], species: ['H2C2O4', 'HC2O4-', 'C2O4^2-'] },
    phosphate:  { n0: 0, Ka: [7.5e-3, 6.2e-8, 4.8e-13], species: ['H3PO4', 'H2PO4-', 'HPO4^2-', 'PO4^3-'] },
    carbonic:   { n0: 0, Ka: [4.3e-7, 4.7e-11], species: ['H2CO3', 'HCO3-', 'CO3^2-'] },
    borate:     { n0: 0, Ka: [5.8e-10], species: ['H3BO3', 'H2BO3-'] },
    citrate:    { n0: 0, Ka: [7.4e-4, 1.7e-5, 4.0e-7], species: ['H3Cit', 'H2Cit-', 'HCit^2-', 'Cit^3-'] },
    ammonium:   { n0: 1, Ka: [5.6e-10], species: ['NH4+', 'NH3'] },
    anilinium:  { n0: 1, Ka: [2.3e-5], species: ['C6H5NH3+', 'C6H5NH2'] },
    pyridinium: { n0: 1, Ka: [5.9e-6], species: ['C5H5NH+', 'C5H5N'] },
    hmtaminium: { n0: 1, Ka: [1.3e-5], species: ['(CH2)6N4H+', '(CH2)6N4'] },
    sulfate:    { n0: 0, Ka: [1e3, 1.2e-2], species: ['H2SO4', 'HSO4-', 'SO4^2-'] }
  };

  // kind: acid/base；strong: 强酸/碱（按完全电离处理）
  // steps: 可滴定的质子数(酸)或可接受质子数(碱)；cap: 每化学式的当量数
  // sysId + k0: 弱酸/碱所属体系及初始形态序号；n0-k0 即初始形态电荷
  const SUBSTANCES = [
    // —— 9 种酸 ——
    { id: 'hcl',   name: '盐酸', formula: 'HCl', kind: 'acid', strong: true,  steps: 1, cap: 1 },
    { id: 'hno3',  name: '硝酸', formula: 'HNO3', kind: 'acid', strong: true, steps: 1, cap: 1 },
    { id: 'h2so4', name: '硫酸', formula: 'H2SO4', kind: 'acid', strong: false, steps: 2, cap: 2, sysId: 'sulfate', k0: 0 },
    { id: 'hac',   name: '醋酸', formula: 'CH3COOH', kind: 'acid', strong: false, steps: 1, cap: 1, sysId: 'acetate', k0: 0 },
    { id: 'h2ox',  name: '草酸', formula: 'H2C2O4', kind: 'acid', strong: false, steps: 2, cap: 2, sysId: 'oxalate', k0: 0 },
    { id: 'h3po4', name: '磷酸', formula: 'H3PO4', kind: 'acid', strong: false, steps: 3, cap: 3, sysId: 'phosphate', k0: 0 },
    { id: 'h2co3', name: '碳酸', formula: 'H2CO3', kind: 'acid', strong: false, steps: 2, cap: 2, sysId: 'carbonic', k0: 0 },
    { id: 'h3bo3', name: '硼酸', formula: 'H3BO3', kind: 'acid', strong: false, steps: 1, cap: 1, sysId: 'borate', k0: 0 },
    { id: 'h3cit', name: '柠檬酸', formula: 'H3Cit', kind: 'acid', strong: false, steps: 3, cap: 3, sysId: 'citrate', k0: 0 },
    // —— 7 种碱 ——
    { id: 'naoh', name: '氢氧化钠', formula: 'NaOH', kind: 'base', strong: true, steps: 1, cap: 1 },
    { id: 'koh',  name: '氢氧化钾', formula: 'KOH', kind: 'base', strong: true, steps: 1, cap: 1 },
    { id: 'nh3',  name: '氨水', formula: 'NH3·H2O', kind: 'base', strong: false, steps: 1, cap: 1, sysId: 'ammonium', k0: 1 },
    { id: 'na2co3', name: '碳酸钠', formula: 'Na2CO3', kind: 'base', strong: false, steps: 2, cap: 2, sysId: 'carbonic', k0: 2 },
    { id: 'na3po4', name: '磷酸钠', formula: 'Na3PO4', kind: 'base', strong: false, steps: 3, cap: 3, sysId: 'phosphate', k0: 3 },
    { id: 'aniline', name: '苯胺', formula: 'C6H5NH2', kind: 'base', strong: false, steps: 1, cap: 1, sysId: 'anilinium', k0: 1 },
    { id: 'pyridine', name: '吡啶', formula: 'C5H5N', kind: 'base', strong: false, steps: 1, cap: 1, sysId: 'pyridinium', k0: 1 }
  ];

  const SUB_MAP = Object.fromEntries(SUBSTANCES.map(s => [s.id, s]));

  /* ---------------- 指示剂数据库（变色范围 + 酸/碱色） ---------------- */
  const INDICATORS = [
    { id: 'mo',  name: '甲基橙',     ranges: [[3.1, 4.4]],  acid: '#e23b3b', base: '#f5c518', note: '' },
    { id: 'bcg', name: '溴甲酚绿',   ranges: [[3.8, 5.4]],  acid: '#f7d54a', base: '#2e86de', note: '' },
    { id: 'mr',  name: '甲基红',     ranges: [[4.4, 6.2]],  acid: '#d63031', base: '#f9ca24', note: '' },
    { id: 'lit', name: '石蕊',       ranges: [[5.0, 8.0]],  acid: '#d64545', base: '#3d6ef5', note: '变色范围过宽，滴定一般不选' },
    { id: 'btb', name: '溴百里酚蓝', ranges: [[6.0, 7.6]],  acid: '#f4d03f', base: '#0984e3', note: '' },
    { id: 'pp',  name: '酚酞',       ranges: [[8.2, 10.0]], acid: 'rgba(255,255,255,0)', base: '#e84393', note: '' },
    { id: 'tp',  name: '百里酚酞',   ranges: [[9.4, 10.6]], acid: 'rgba(255,255,255,0)', base: '#2d9cdb', note: '' },
    { id: 'tb',  name: '百里酚蓝',   ranges: [[1.2, 2.8], [8.0, 9.6]], acid: '#e74c3c', base: '#2980b9', note: '二元指示剂，有两个变色区间' }
  ];

  const DROP_ML = 0.05; // 每滴体积（20 滴/mL）

  /**
   * 滴定体系：给定加入滴定剂体积，返回精确平衡 pH 与各体系形态分布
   * 浓度单位 mol/L、体积 mL 时，C·V 的数值恰为 mmol
   */
  function makeTitration(cfg) {
    const { analyte, Ca, titrant, Ct, V0 } = cfg;
    const nA = Ca * V0; // mmol
    // 理论计量点体积（按分析物的每一级质子逐个给出）
    const eqVolumes = [];
    for (let k = 1; k <= analyte.steps; k++) {
      eqVolumes.push(k * nA / (Ct * titrant.cap));
    }
    const Vmax = eqVolumes[eqVolumes.length - 1] * 1.25;

    function stateAt(Vadd) {
      const V = V0 + Vadd; // mL
      const nT = Ct * Vadd;
      const sysMap = new Map();
      let spec = 0;
      add(analyte, nA, V);
      add(titrant, nT, V);

      function add(sub, n, Vtot) {
        const c = n / Vtot;
        if (sub.strong) {
          // 强酸：H+ 进入电荷平衡的 [H+] 项，阴离子作旁观；强碱同理
          spec += (sub.kind === 'acid' ? -c : c);
          return;
        }
        const sys = SYSTEMS[sub.sysId];
        // 初始形态电荷 z=n0-k0， counterion 电荷 -z，即每化学式贡献 (k0-n0)
        spec += (sub.k0 - sys.n0) * c;
        if (sysMap.has(sub.sysId)) {
          sysMap.get(sub.sysId).C += c; // 同一共轭体系合并
        } else {
          sysMap.set(sub.sysId, { n0: sys.n0, Ka: sys.Ka.slice(), C: c, sysId: sub.sysId });
        }
      }

      const systems = [...sysMap.values()];
      const H = solveH(systems, spec);
      const pH = -Math.log10(H || 1e-15);

      // 各形态分布分数（用于物种面板）
      const dist = [];
      for (const s of systems) {
        const sys = SYSTEMS[s.sysId];
        const m = s.Ka.length;
        let den = 0, prod = 1; const terms = [];
        for (let k = 0; k <= m; k++) {
          const t = Math.pow(H, m - k) * prod;
          terms.push(t); den += t;
          if (k < m) prod *= s.Ka[k];
        }
        dist.push({
          sysId: s.sysId,
          species: sys.species,
          alpha: terms.map(t => t / den),
          C: s.C
        });
      }
      return { Vadd, V, pH, H, systems, spec, dist };
    }

    // 计量点突跃区间（课本定义：计量点前后 ±0.1% 相对误差，用于指示剂判断）
    // 明显程度用教学尺度：计量点前后各 3 滴（0.15mL）的实际 pH 跳变量
    const jumps = eqVolumes.map((Ve, i) => {
      const vLo = Math.max(0, Ve * 0.999);
      const vHi = Ve * 1.001;
      const pLo = stateAt(vLo).pH;
      const pHi = stateAt(vHi).pH;
      const vD3lo = Math.max(0, Ve - 0.15);
      const vD3hi = Math.min(Vmax, Ve + 0.15);
      const drop3 = Math.abs(stateAt(vD3hi).pH - stateAt(vD3lo).pH);
      const oneDrop = Math.abs(stateAt(Math.min(Vmax, Ve + DROP_ML)).pH -
                                stateAt(Math.max(0, Ve - DROP_ML)).pH);
      return {
        index: i,
        Ve,
        jumpLo: Math.min(pLo, pHi),
        jumpHi: Math.max(pLo, pHi),
        oneDrop,
        drop3,
        // ±3滴 ΔpH≥0.5：可辨认突跃；≥1 陡峭（强酸型），0.5~1 缓和（弱酸/多元酸中间级）
        distinct: drop3 >= 0.5,
        sharp: drop3 >= 1.0,
        weak: drop3 >= 0.5 && drop3 < 1.0
      };
    });

    return { cfg, eqVolumes, jumps, Vmax, stateAt, nA };
  }

  /** 判断指示剂对每个计量点是否合适：变色区间与突跃区间有交集 */
  function judgeIndicator(indicator, jumps) {
    return jumps.map(j => {
      const hitRanges = indicator.ranges.filter(([a, b]) =>
        b >= j.jumpLo && a <= j.jumpHi);
      return {
        jump: j,
        suitable: hitRanges.length > 0,
        hitRanges
      };
    });
  }

  /** 当前 pH 下指示剂呈现的颜色（区间内线性插值） */
  function indicatorColor(ind, pH) {
    function mix(c1, c2, t) {
      const a = parseColor(c1), b = parseColor(c2);
      const r = Math.round(a[0] + (b[0] - a[0]) * t);
      const g = Math.round(a[1] + (b[1] - a[1]) * t);
      const bl = Math.round(a[2] + (b[2] - a[2]) * t);
      return `rgb(${r},${g},${bl})`;
    }
    // 百里酚蓝这类双区间：取最先命中的区间
    for (const [lo, hi] of ind.ranges) {
      if (pH <= lo) return ind.acid;
      if (pH < hi) return mix(ind.acid, ind.base, (pH - lo) / (hi - lo));
    }
    return ind.base;
  }

  function parseColor(str) {
    if (str.startsWith('#')) {
      const h = str.slice(1);
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    }
    const m = str.match(/rgba?\(([^)]+)\)/);
    if (m) return m[1].split(',').slice(0, 3).map(x => parseFloat(x));
    return [255, 255, 255];
  }

  /** 自适应采样理论曲线：均匀点 + 每个计量点附近按"滴"加密，保证突跃画得锐利 */
  function sampleCurve(tit, nUniform = 260) {
    const pts = [];
    const seen = new Set();
    function push(V) {
      const key = V.toExponential(5);
      if (seen.has(key) || V < 0 || V > tit.Vmax) return;
      seen.add(key);
      pts.push({ V, pH: tit.stateAt(V).pH });
    }
    for (let i = 0; i <= nUniform; i++) push(tit.Vmax * i / nUniform);
    for (const Ve of tit.eqVolumes) {
      // 远场对数加密（半中和点、缓冲区间）
      for (let j = 1; j <= 6; j++) {
        const d = Math.pow(10, -j);
        push(Ve * (1 - d));
        push(Ve * (1 + d));
      }
      // 计量点 ±0.5mL 内每 0.01mL 一个点（比一滴还细，突跃线垂直锐利）
      for (let d = -0.5; d <= 0.5 + 1e-9; d += 0.01) push(Ve + d);
      push(Ve);
    }
    pts.sort((a, b) => a.V - b.V);
    return pts;
  }

  global.ChemEngine = {
    KW, DROP_ML, SYSTEMS, SUBSTANCES, SUB_MAP, INDICATORS,
    solveH, solvePH, makeTitration, judgeIndicator,
    indicatorColor, sampleCurve
  };
})(typeof window !== 'undefined' ? window : globalThis);
