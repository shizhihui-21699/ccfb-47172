// 用 vm 模块在同一上下文依次执行两个 <script>，精确模拟浏览器多脚本共享全局的语义
const fs = require("fs");
const vm = require("vm");
const html = fs.readFileSync("/Users/shizhihui/ccfb/runs/47172/workspace/titration.html", "utf8");
const blocks = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);

function makeEl(id) {
  // 模拟浏览器中 select 的默认选中值（与 HTML 中 selected 或首项一致）
  const defaults = { substSel: "HAc", c0Sel: "0.1", ctSel: "0.1" };
  return {
    id, innerHTML: "", textContent: "", value: defaults[id] || "", checked: false, dataset: {},
    style: { setProperty() {} }, className: "", onclick: null, onchange: null,
    classList: { toggle() {}, add() {}, remove() {} },
    appendChild() {}, remove() {}, addEventListener() {}, setPointerCapture() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 128, height: 300 }),
    querySelector: () => makeEl("tbody-" + id),
    querySelectorAll: () => []
  };
}
const els = {};
const ctx = {
  console,
  Math, JSON, Object, Array, Number, String, Boolean, isNaN, isFinite, parseFloat, parseInt,
  document: {
    readyState: "complete",
    getElementById: id => (els[id] ||= makeEl(id)),
    createElement: () => makeEl("dyn"),
    querySelectorAll: () => [],
    addEventListener() {},
    documentElement: { dataset: {} },
    body: { appendChild() {} }
  },
  window: { devicePixelRatio: 1, addEventListener() {}, matchMedia: () => ({ matches: false }) },
  getComputedStyle: () => ({ getPropertyValue: () => "#888" }),
  requestAnimationFrame: () => 0,
  performance: { now: () => Date.now() },
  setTimeout: () => 0, clearTimeout: () => 0
};
els.chart = makeEl("chart");
els.chart.clientWidth = 900;
els.chart.getContext = () => new Proxy({}, {
  get: (t, p) => (p === "measureText" ? () => ({ width: 10 }) : () => {}),
  set: () => true
});
vm.createContext(ctx);
for (const b of blocks) vm.runInContext(b, ctx);

// 通过暴露在全局的 state / 函数验证（顶层 const 在 vm 全局词法环境中可被后续 runInContext 访问）
const probe = () => vm.runInContext(`({
  ph: state.lastPH, vt: state.vt, subst: state.subst.id,
  trail: state.trail.length,
  selHTML: document.getElementById('substSel').innerHTML.length,
  indHTML: document.getElementById('indPick').innerHTML.includes('酚酞'),
  epCards: (document.getElementById('epCards').innerHTML.match(/ep-card/g) || []).length,
  tableRows: document.getElementById('dataTable').querySelector('x') ? 1 : 0
})`, ctx);
// 下拉/按钮通过 appendChild 填充（stub 不记录子节点，改用 state 与内置数据验证行为）
const r = probe();
console.log("初始体系:", r.subst, " 初始 pH:", r.ph.toFixed(3), "(应 2.881)");
console.log("累计体积:", r.vt, " 轨迹点数:", r.trail);
console.log("可选物质数:", vm.runInContext("SUBSTANCES.length", ctx), "(应 15)");
console.log("指示剂数:", vm.runInContext("INDICATORS.length", ctx), "(应 6)，默认:",
  vm.runInContext("state.indicator.name", ctx));
console.log("EP 卡片数:", r.epCards, "(一元酸应 1)");

// 模拟滴加
vm.runInContext("document.getElementById('dropBtn').onclick()", ctx);
const r2 = vm.runInContext("({ph: state.lastPH, vt: state.vt, rows: state.trail.length})", ctx);
console.log("一滴后: 体积", r2.vt, "mL  pH", r2.ph.toFixed(3), " 轨迹", r2.rows, "点");

// 切到 H3PO4
vm.runInContext(`(function(){
  const sel = document.getElementById('substSel');
  sel.value = 'H3PO4';
  sel.onchange();
})()`, ctx);
const r3 = vm.runInContext(`({
  ph: state.lastPH,
  cards: (document.getElementById('epCards').innerHTML.match(/ep-card/g) || []).length,
  ve1: equivalenceVolume(state,1), ve2: equivalenceVolume(state,2), ve3: equivalenceVolume(state,3)
})`, ctx);
console.log("H3PO4: 初始 pH", r3.ph.toFixed(3), "(应 1.621)  EP 卡片", r3.cards, "张  Ve=",
  r3.ve1.toFixed(1), r3.ve2.toFixed(1), r3.ve3.toFixed(1), "(应 25/50/75)");

// 切到弱碱 NH3
vm.runInContext(`(function(){
  const sel = document.getElementById('substSel');
  sel.value = 'NH3';
  sel.onchange();
})()`, ctx);
const r4 = vm.runInContext("state.lastPH", ctx);
console.log("NH3 初始 pH:", r4.toFixed(3), "(应 11.120)");

// 指示剂切换
vm.runInContext(`
  const btns = document.getElementById('indPick');
  state.indicator = INDICATORS[0];
  renderAll();
`, ctx);
console.log("切甲基橙后渲染无异常: OK");

const nSubst = vm.runInContext("SUBSTANCES.length", ctx);
const nInd = vm.runInContext("INDICATORS.length", ctx);
const ok = Math.abs(r.ph - 2.881) < 0.01 && r3.cards === 3 && Math.abs(r3.ph - 1.621) < 0.02
  && Math.abs(r4 - 11.12) < 0.02 && nSubst === 15 && nInd === 6;
console.log(ok ? "\nUI 冒烟测试全部通过 ✔" : "\nUI 冒烟测试存在失败 ✘");
process.exit(ok ? 0 : 1);
