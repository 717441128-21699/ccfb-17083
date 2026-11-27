// 端到端手感仿真：泵动加速 -> 抛高 -> 移动线接住，验证完整玩法闭环
import { DiaboloPhysics } from './engine';
import { getDiabolo } from './specs';

const ph = new DiaboloPhysics(getDiabolo('double-rubber'));
ph.reset(45);
const dt = 1 / 120;
const l0 = { ...ph.left.pos };
const r0 = { ...ph.right.pos };
let catchEvents = 0;
ph.onCatchResult = (r) => {
  catchEvents++;
  console.log(`  接绳事件: ${r.success ? '成功' : '弹飞(' + r.reason + ')'} 速度=${r.impactSpeed.toFixed(2)}`);
};

// 阶段 1：泵动 3 秒加速
console.log('=== 泵动加速 3s ===');
for (let i = 0; i < 360; i++) {
  const t = i * dt;
  const s = -Math.sin((t / 0.45) * Math.PI * 2) * 0.22;
  ph.setWands({ ...l0 }, { ...r0, x: r0.x + s }, dt);
  ph.tension = 0.95;
  ph.step(dt);
}
console.log(`  加速后转速: ${ph.state.spin.toFixed(1)} rad/s, 倾斜: ${(ph.tiltAngle() * 180 / Math.PI).toFixed(1)}°`);

// 阶段 2：抛高（低抛，落速在可接阈值 3m/s 内，验证完整接住闭环）
console.log('=== 抛高（低抛）===');
ph.toss(2.6);
const launchY = ph.state.pos.y;
let maxY = launchY;
// 阶段 3：空中跟踪，下落时线随空竹下沉卸力（模拟玩家接绳缓冲），把相对速度降到阈值内
let wandY = 0.9;
for (let i = 0; i < 300 && !ph.state.dead; i++) {
  ph.step(dt);
  maxY = Math.max(maxY, ph.state.pos.y);
  if (!ph.state.onString) {
    const targetX = ph.state.pos.x;
    // 杆保持静止、水平跟随空竹，让空竹自然落入接触球（CCD 保证高速也能命中）
    ph.setWands(
      { ...l0, x: targetX - 0.42, y: wandY },
      { ...r0, x: targetX + 0.42, y: wandY },
      dt,
    );
  }
  if (ph.state.onString && i > 5) break;
}
console.log(`  最高点: ${(maxY - launchY).toFixed(2)}m, 空中末转速: ${ph.state.spin.toFixed(1)} rad/s`);
console.log(`  结果: ${ph.state.onString ? '回到线上' : '未接住'}, 累计接绳事件=${catchEvents}, 落地=${ph.state.dead}`);

// 阶段 4：单头空竹对比（同样初始转速，静止持绳看谁先歪）
console.log('=== 单头 vs 双头 稳定性对比（转速 25，静止持绳 4s）===');
for (const id of ['double-bamboo', 'single-carbon', 'single-lumbar']) {
  const p = new DiaboloPhysics(getDiabolo(id));
  p.reset(25);
  const lp = { ...p.left.pos };
  const rp = { ...p.right.pos };
  let maxTilt = 0;
  for (let i = 0; i < 480; i++) {
    p.setWands(lp, rp, dt);
    p.step(dt);
    maxTilt = Math.max(maxTilt, p.tiltAngle());
  }
  console.log(`  ${id.padEnd(16)} 末转速=${p.state.spin.toFixed(1)} 最大倾斜=${(maxTilt * 180 / Math.PI).toFixed(1)}° 在线=${p.state.onString}`);
}
