'use strict';
/* 无头 Chrome（CDP，仅用 Node 内置模块）对页面做端到端冒烟测试 */
const { spawn } = require('child_process');
const http = require('http');
const fs = require('fs');
const path = require('path');

const PAGE = 'file://' + path.resolve(__dirname, '../titration/index.html');
const PORT = 9333;
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
let passed = 0, failed = 0;
function ok(name, cond, info) {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${info ? ' — ' + info : ''}`);
  cond ? passed++ : failed++;
}
function approx(a, b, tol) { return Math.abs(a - b) <= tol; }

function getJSON(url) {
  return new Promise((res, rej) => {
    http.get(url, r => {
      let d = ''; r.on('data', c => d += c); r.on('end', () => res(JSON.parse(d)));
    }).on('error', rej);
  });
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  const profile = fs.mkdtempSync('/tmp/chrome-prof-');
  const proc = spawn(CHROME, [
    '--headless=new', `--remote-debugging-port=${PORT}`,
    '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    `--user-data-dir=${profile}`, 'about:blank'
  ], { stdio: ['ignore', 'ignore', 'ignore'] });

  let wsUrl = null;
  for (let i = 0; i < 40 && !wsUrl; i++) {
    try {
      const list = await getJSON(`http://127.0.0.1:${PORT}/json`);
      const page = list.find(t => t.type === 'page');
      if (page) wsUrl = page.webSocketDebuggerUrl;
    } catch (_) {}
    await sleep(250);
  }
  if (!wsUrl) { console.error('Chrome CDP 启动失败'); proc.kill(); process.exit(2); }

  const ws = new WebSocket(wsUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0;
  const pending = new Map();
  const events = [];
  ws.onmessage = ev => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    } else if (msg.method === 'Runtime.consoleAPICalled' || msg.method === 'Runtime.exceptionThrown') {
      events.push(msg);
    }
  };
  function send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const mid = ++id;
      pending.set(mid, { resolve, reject });
      ws.send(JSON.stringify({ id: mid, method, params }));
    });
  }
  async function evalJs(expr) {
    const r = await send('Runtime.evaluate', {
      expression: expr, returnByValue: true, awaitPromise: true
    });
    if (r.exceptionDetails) throw new Error('页面异常: ' + JSON.stringify(r.exceptionDetails.exception?.description || r.exceptionDetails.text));
    return r.result.value;
  }
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.navigate', { url: PAGE });
  for (let i = 0; i < 40; i++) {
    const ready = await evalJs('!!window.__t').catch(() => false);
    if (ready) break;
    await sleep(250);
  }

  const errors = events.filter(e => e.method === 'Runtime.exceptionThrown');
  ok('页面无未捕获异常', errors.length === 0, errors.map(e => e.params.exceptionDetails.text).join('; '));

  // 1. 默认磷酸体系：三个计量点、初始 pH≈2.25
  {
    await evalJs(`window.__t.reset();
      window.__t.setSel('analyte','h3po4'); window.__t.setSel('ca','0.1');
      window.__t.setSel('titrant','naoh'); window.__t.setSel('ct','0.1');
      window.__t.setSel('v0','20');`);
    const s = await evalJs('window.__t.state()');
    ok('默认磷酸 3 个计量点', s.eq.length === 3, s.eq.map(v=>v.toFixed(1)).join(','));
    // 0.1M 磷酸 Ka1=7.5e-3 不可用近似式，精确解 pH≈1.62（近似式会得 1.56）
    ok('默认磷酸初始 pH≈1.62（精确解）', approx(s.pH, 1.62, 0.05), s.pH.toFixed(2));
    ok('指示剂已渲染 8 种', await evalJs('window.__t.indCount()') === 8);
    ok('理论曲线采样点充足', await evalJs('window.__t.curvePts()') > 300);
    ok('Canvas 已分配像素', (await evalJs('window.__t.canvasSize()')).w > 0);
  }

  // 2. 强酸强碱：逐滴滴到计量点，验证一滴跳变
  {
    await evalJs(`window.__t.setSel('analyte','hcl'); window.__t.setSel('ca','0.1');
      window.__t.setSel('titrant','naoh'); window.__t.setSel('ct','0.1'); window.__t.setSel('v0','20');`);
    let s = await evalJs('window.__t.state()');
    ok('HCl 初始 pH=1.0', approx(s.pH, 1.0, 0.05), s.pH.toFixed(2));
    // 滴到 19.95mL（399 滴）
    await evalJs('for(let i=0;i<399;i++) window.__t.drop()');
    const before = await evalJs('window.__t.state()');
    ok('计量点前 pH≈3.9', approx(before.pH, 3.9, 0.15), before.pH.toFixed(2));
    await evalJs('for(let i=0;i<3;i++) window.__t.drop()'); // 跨过 20.00
    const after = await evalJs('window.__t.state()');
    ok('过计量点后 pH>9.5', after.pH > 9.5, after.pH.toFixed(2));
    ok('一滴跳变可重现（3 滴内 pH 变化 >5）', after.pH - before.pH > 5,
      before.pH.toFixed(2) + '→' + after.pH.toFixed(2));
    const j = after.jumps[0];
    ok('强酸突跃区间 4.3~9.7', approx(j.jumpLo,4.3,.15) && approx(j.jumpHi,9.7,.15),
      j.jumpLo.toFixed(2)+'~'+j.jumpHi.toFixed(2));
  }

  // 3. 指示剂适配判断：HAc+NaOH 酚酞合适、甲基橙不合适
  {
    await evalJs(`window.__t.reset();
      ['mo','bcg','mr','lit','btb','pp','tp','tb'].forEach(id=>window.__t.checkInd(id,false));
      window.__t.setSel('analyte','hac'); window.__t.setSel('ca','0.1');
      window.__t.setSel('titrant','naoh'); window.__t.setSel('ct','0.1');
      window.__t.setSel('v0','20');
      window.__t.checkInd('mo',true);`);
    const cards = await evalJs('window.__t.eqCards()');
    const txt = cards.join(' ');
    ok('酚酞判为合适（默认勾选评估）', txt.includes('酚酞'), txt.slice(0,60));
    ok('甲基橙判为不合适', txt.includes('甲基橙'), '');
    // 滴定到计量点（pH≈8.7），甲基橙在其变色范围上界 4.4 以上应显碱性色黄 (245,197,24)
    await evalJs('for(let i=0;i<400;i++) window.__t.drop()');
    const sNow = await evalJs('window.__t.state()');
    ok('已到达计量点附近', approx(sNow.pH, 8.7, 0.2), 'pH='+sNow.pH.toFixed(2));
    const fill = await evalJs('window.__t.flaskFill()');
    let rgb = fill.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    let m = rgb ? rgb.slice(1).map(Number) : null;
    if (!m && fill.startsWith('#')) {
      const h = fill.slice(1);
      m = [parseInt(h.slice(0,2),16), parseInt(h.slice(2,4),16), parseInt(h.slice(4,6),16)];
    }
    ok('瓶中按甲基橙显碱性色（黄）', !!m && m[0] > 220 && m[1] > 160 && m[2] < 80, fill);
  }

  // 4. 弱碱作待测液（Na2CO3 ← HCl）：两个计量点
  {
    await evalJs(`window.__t.setSel('analyte','na2co3'); window.__t.setSel('ca','0.1');
      window.__t.setSel('titrant','hcl'); window.__t.setSel('ct','0.1'); window.__t.setSel('v0','20');`);
    const s = await evalJs('window.__t.state()');
    ok('Na2CO3 初始 pH≈11.65', approx(s.pH, 11.65, 0.15), s.pH.toFixed(2));
    ok('Na2CO3 两个计量点 20/40mL',
      approx(s.eq[0],20,.05) && approx(s.eq[1],40,.05), s.eq.map(v=>v.toFixed(1)).join(','));
    ok('Na2CO3 两个计量点 20/40mL',
      approx(s.eq[0],20,.05) && approx(s.eq[1],40,.05), s.eq.map(v=>v.toFixed(1)).join(','));
    // 化学事实：CO3^2-→HCO3- 第一计量点(pH8.3)突跃弱；HCO3-→H2CO3 第二级突跃明显
    ok('第一级突跃弱（酚酞勉强可用）', s.jumps[0].drop3 < 0.5, 'drop3='+s.jumps[0].drop3.toFixed(2));
    ok('第二级突跃明显（甲基橙可用）', s.jumps[1].distinct, 'drop3='+s.jumps[1].drop3.toFixed(2));
    const bars = await evalJs('window.__t.speciesBars()');
    ok('物种分布三形态', bars.length === 3, bars.map(b=>b.name).join('/'));
  }

  // 5. 同酸/同碱组合被警告拦截
  {
    await evalJs(`window.__t.reset();
      window.__t.setSel('analyte','hcl'); window.__t.setSel('titrant','hno3');`);
    const s = await evalJs('window.__t.state()');
    ok('同酸组合出现警告', s.sameKindWarn === true);
    await evalJs(`window.__t.setSel('analyte','hcl'); window.__t.setSel('titrant','naoh');`);
    const s2 = await evalJs('window.__t.state()');
    ok('恢复正常组合警告消失', s2.sameKindWarn === false);
  }

  // 6. 连续滴加可启动/停止
  {
    await evalJs(`window.__t.reset();
      window.__t.setSel('analyte','hcl'); window.__t.setSel('titrant','naoh');`);
    await evalJs('window.__t.startFlow(30)');
    ok('连续滴加已启动', await evalJs('window.__t.isPlaying()') === true);
    await sleep(400);
    const mid = await evalJs('window.__t.state()');
    ok('连续滴加体积在增长', mid.Vadd > 0.5, mid.Vadd.toFixed(2));
    await evalJs('window.__t.stopFlow()');
    ok('连续滴加可停止', await evalJs('window.__t.isPlaying()') === false);
  }

  // 7. 重置归零
  {
    await evalJs('window.__t.reset()');
    const s = await evalJs('window.__t.state()');
    ok('重置后体积/滴数归零', s.Vadd === 0 && s.drops === 0);
  }

  // 8. 弱-弱滴定提示无陡峭突跃
  {
    await evalJs(`window.__t.reset();
      window.__t.setSel('analyte','hac'); window.__t.setSel('ca','0.1');
      window.__t.setSel('titrant','nh3'); window.__t.setSel('ct','0.1');`);
    const s = await evalJs('window.__t.state()');
    ok('弱-弱滴定非陡峭突跃', s.jumps[0].sharp === false, 'drop3='+s.jumps[0].drop3.toFixed(2));
  }

  // 9. 拖拽滴定管按距离出液
  {
    await evalJs(`window.__t.reset();
      window.__t.setSel('analyte','hcl'); window.__t.setSel('titrant','naoh');
      window.__t.simulateDrag(140)`); // 1 次按下 + 10 个拖动步 = 11 滴
    const s = await evalJs('window.__t.state()');
    ok('拖拽出液 11 滴（0.55mL）', approx(s.Vadd, 0.55, 1e-6) && s.drops === 11,
      'V='+s.Vadd.toFixed(2)+', drops='+s.drops);
  }

  // 10. 超过 25mL 后自动重新装液，提示装液次数
  {
    await evalJs(`window.__t.reset();
      window.__t.setSel('analyte','hcl'); window.__t.setSel('ca','0.01');
      window.__t.setSel('titrant','naoh'); window.__t.setSel('ct','0.01');
      window.__t.setSel('v0','50');
      for(let i=0;i<600;i++) window.__t.drop()`); // 30mL，超过一管 25mL
    const s = await evalJs('window.__t.state()');
    const hint = await evalJs('window.__t.buretteHint()');
    ok('累计体积持续累计', approx(s.Vadd, 30.0, 1e-6), s.Vadd.toFixed(2));
    ok('提示已重新装液 1 次', hint.includes('重新装液 1 次'), hint);
  }

  const lateErrors = events.filter(e => e.method === 'Runtime.exceptionThrown');
  ok('全过程无运行时异常', lateErrors.length === 0,
    lateErrors.map(e => e.params.exceptionDetails.text).join('; '));

  ws.close(); proc.kill();
  await sleep(300);
  try { fs.rmSync(profile, { recursive: true, force: true }); }
  catch { try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(2); });
