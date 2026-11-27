// 物理规律验证测试：node --import tsx --test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DiaboloPhysics, CatchResult } from './engine';
import { DIABOLOS, getDiabolo } from './specs';
import { v3, qFromAxisAngle, qMultiply } from './vec';

/** 闭包内可写的结果容器，规避 TS 对 null 联合的 never 窄化 */
interface Holder {
  value: CatchResult | null;
}
const holder = (): Holder => ({ value: null });

function make(id = 'double-bamboo') {
  return new DiaboloPhysics(getDiabolo(id));
}

function run(ph: DiaboloPhysics, seconds: number, dt = 1 / 120) {
  const steps = Math.round(seconds / dt);
  for (let i = 0; i < steps; i++) ph.step(dt);
}

/** 让右手沿自转带动方向往复抽拉（左手固定），模拟真实抖空竹的一手发力 */
function pump(ph: DiaboloPhysics, seconds: number, amp = 0.22, period = 0.45) {
  const dt = 1 / 120;
  const steps = Math.round(seconds / dt);
  const l0 = { ...ph.left.pos };
  const r0 = { ...ph.right.pos };
  for (let i = 0; i < steps; i++) {
    const t = i * dt;
    // 初始自转轴朝 -z，向 -x 抽绳为带动冲程（单向轴承在该向传递加速力矩）
    const s = -Math.sin((t / period) * Math.PI * 2) * amp;
    ph.setWands(
      { ...l0 },
      { ...r0, x: r0.x + s },
      dt,
    );
    ph.tension = 0.95;
    ph.step(dt);
  }
}

/** 把自转轴绕世界 x 轴扳歪给定角度（制造倾斜以产生重力矩） */
function tiltAxis(ph: DiaboloPhysics, rad: number) {
  const dq = qFromAxisAngle(v3(1, 0, 0), rad);
  const q = ph.state.quat;
  ph.state.quat = qMultiply(dq, q);
}

test('高转速下进动更慢：Ω ≈ |τ|/|L|，与转速成反比', () => {
  const slow = make('single-carbon'); // 单头有偏心，水平时也有重力矩
  slow.reset(30);
  tiltAxis(slow, 0.35);
  const fast = make('single-carbon');
  fast.reset(120);
  tiltAxis(fast, 0.35);
  const precessSlow = slow.precessionRate();
  const precessFast = fast.precessionRate();
  assert.ok(precessSlow > 0, '倾斜时空竹应有非零进动率');
  // 同样重力矩、4 倍转速 => 进动率约为 1/4
  assert.ok(precessFast < precessSlow / 3, `fast=${precessFast} slow=${precessSlow}`);
});

test('倾斜的空竹会沿重力矩方向持续进动（转轴方位角发生变化）', () => {
  const ph = make('single-carbon');
  ph.reset(90);
  tiltAxis(ph, 0.4);
  const axis0 = ph.spinAxis();
  run(ph, 1.2);
  const axis1 = ph.spinAxis();
  // 方向应该发生了可见变化（进动），但没有完全失控
  const drift = 1 - axis0.x * axis1.x - axis0.y * axis1.y - axis0.z * axis1.z;
  assert.ok(drift > 1e-5, '转轴应在进动中改变方向');
  assert.ok(ph.state.onString, '高转速单头空竹 1.2s 内不应掉绳');
});

test('拉线泵动会加速：摩擦系数越高，同样泵动自转涨得越多', () => {
  const bamboo = make('double-bamboo'); // μ=0.32
  const rubber = make('double-rubber'); // μ=0.46
  bamboo.reset(60);
  rubber.reset(60);
  pump(bamboo, 3);
  pump(rubber, 3);
  assert.ok(rubber.state.spin > bamboo.state.spin,
    `rubber=${rubber.state.spin} bamboo=${bamboo.state.spin}`);
  assert.ok(rubber.state.spin > 60, '泵动后转速应上升');
});

test('松线不加速：张力很低时泵动几乎不增加转速', () => {
  const ph = make('double-rubber');
  ph.reset(60);
  const dt = 1 / 120;
  const l0 = { ...ph.left.pos };
  const r0 = { ...ph.right.pos };
  const steps = Math.round(3 / dt);
  for (let i = 0; i < steps; i++) {
    const t = i * dt;
    const s = -Math.sin((t / 0.45) * Math.PI * 2) * 0.22;
    ph.setWands({ ...l0 }, { ...r0, x: r0.x + s }, dt);
    ph.tension = 0.08;
    ph.step(dt);
  }
  // 松线摩擦小，且轴承有损耗：转速不应高于初始值
  assert.ok(ph.state.spin <= 61, `松线不应加速，实际 ${ph.state.spin}`);
});

test('抛起后按抛物线飞行：水平匀速、竖直匀加速', () => {
  const ph = make();
  ph.reset(80);
  ph.toss(5);
  assert.equal(ph.state.onString, false);
  const y0 = ph.state.pos.y;
  run(ph, 0.3);
  const dy = ph.state.pos.y - y0;
  // 0.3s 内位移 ≈ 5*0.3 - 0.5*9.81*0.09 = 1.059
  assert.ok(Math.abs(dy - 1.059) < 0.05, `dy=${dy}`);
});

test('空中自转逐渐衰减，且比线上衰减更快（空气 τ 更小）', () => {
  const ph = make('double-bamboo');
  ph.reset(100);
  ph.toss(2);
  run(ph, 2);
  assert.ok(ph.state.spin < 100, `空中转速应衰减，实际 ${ph.state.spin}`);
  const airSpin = ph.state.spin;

  const ph2 = make('double-bamboo');
  ph2.reset(100);
  run(ph2, 2); // 全程线上
  assert.ok(ph2.state.spin > airSpin, `线上 ${ph2.state.spin} 应高于空中 ${airSpin}`);
});

test('落线相对速度过大判弹飞，低速且对正能接住', () => {
  // 高速砸向绳子：从接触球外下落，法向相对速度超阈值
  const ph = make();
  ph.reset(90);
  ph.state.onString = false;
  ph.state.pos = v3(0, 1.35, 0.28);
  ph.state.vel = v3(0, -7, 0);
  (ph as unknown as { catchCooldown: number }).catchCooldown = 0;
  const h1 = holder();
  ph.onCatchResult = (r) => { h1.value = r; };
  run(ph, 0.6);
  assert.ok(h1.value, '应产生接绳判定事件');
  assert.equal(h1.value.success, false);
  assert.equal(ph.state.onString, false);

  // 低速对正落线：从接触球外自由落下，接住
  const ph2 = make();
  ph2.reset(90);
  ph2.state.onString = false;
  ph2.state.pos = v3(0, 1.25, 0.28);
  ph2.state.vel = v3(0, -0.4, 0);
  (ph2 as unknown as { catchCooldown: number }).catchCooldown = 0;
  const h2 = holder();
  ph2.onCatchResult = (x) => { h2.value = x; };
  run(ph2, 0.6);
  assert.ok(h2.value?.success, '低速对正应接住');
  assert.equal(ph2.state.onString, true);
  assert.equal(ph2.state.catches, 1);
});

test('转速太低接不住', () => {
  const ph = make();
  ph.reset(10); // 低于 CATCH_MIN_SPIN
  ph.state.onString = false;
  ph.state.pos = v3(0, 1.25, 0.28);
  ph.state.vel = v3(0, -0.4, 0);
  (ph as unknown as { catchCooldown: number }).catchCooldown = 0;
  const h3 = holder();
  ph.onCatchResult = (x) => { h3.value = x; };
  run(ph, 0.6);
  assert.equal(h3.value?.success, false);
});

test('单头空竹惯量小：同样摩擦冲量下转速涨得比双头快', () => {
  // 短冲程测初始角加速度，避免长时间泵动的饱和与几何耦合掩盖惯量差异
  const burst = (id: string) => {
    const ph = make(id);
    ph.reset(60);
    const dt = 1 / 120;
    const l0 = { ...ph.left.pos };
    const r0 = { ...ph.right.pos };
    // 单方向匀速带动冲程（仅 0.25s），方向顺着初始自转
    for (let i = 0; i < 30; i++) {
      ph.setWands({ ...l0 }, { ...r0, x: r0.x - 1.2 * (i / 30) }, dt);
      ph.tension = 1;
      ph.step(dt);
    }
    return ph.state.spin;
  };
  const single = burst('single-lumbar');
  const double = burst('double-bamboo');
  assert.ok(single > double, `single=${single} double=${double}`);
});

test('单头空竹低转速更容易歪：低速单头倾斜增长快于双头', () => {
  const single = make('single-carbon');
  const dbl = make('double-bamboo');
  single.reset(18);
  dbl.reset(18);
  // 同样的初始小扰动
  single.state.axisOmega.z += 6;
  dbl.state.axisOmega.z += 6;

  // 用一段时间内的平均/最大倾斜度量“更容易歪”，避免单点振荡造成的偶然性
  const measure = (ph: DiaboloPhysics) => {
    const dt = 1 / 120;
    const lp = { ...ph.left.pos };
    const rp = { ...ph.right.pos };
    let sum = 0;
    let max = 0;
    const n = 180;
    for (let i = 0; i < n; i++) {
      ph.setWands(lp, rp, dt);
      ph.step(dt);
      const tilt = ph.tiltAngle();
      sum += tilt;
      max = Math.max(max, tilt);
    }
    return { avg: sum / n, max };
  };
  const s = measure(single);
  const d = measure(dbl);
  assert.ok(s.avg > d.avg, `单头平均倾斜 ${s.avg} 应大于双头 ${d.avg}`);
  assert.ok(s.max >= d.max * 0.9, `单头最大倾斜 ${s.max} 不应明显小于双头 ${d.max}`);
});

test('所有空竹规格物理参数自洽', () => {
  for (const d of DIABOLOS) {
    assert.ok(d.mass > 0);
    assert.ok(d.Ispin > 0 && d.Itrans > 0);
    assert.ok(d.friction > 0 && d.friction < 1);
    if (d.kind === 'double') assert.equal(d.cgOffset, 0);
    if (d.kind === 'single') assert.ok(d.cgOffset > 0);
  }
});
