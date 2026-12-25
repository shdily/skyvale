import { ABLATION_EXAMPLES, CANYON_INITIAL_WEIGHT, canyonWeight } from './lessonExamples';

/**
 * Canvas 2D diagrams for the 21 station lessons.
 *
 * Transforms every abstract ML concept into a vivid, manipulable visual process:
 * - Animated data particles, gradient waves, moving probes, sliding 3x3 CNN kernels,
 *   self-attention beams, YOLO BBox NMS, causal time walls, orthogonal tree splits,
 *   4-optimizer ravine Grand Prix, augmentation prism, Focal Loss spotlights,
 *   early-stopping checkpoint camera, frozen layers, LoRA low-rank conduits,
 *   CLIP contrastive alignment, EWC memory springs, live training debugger & ablation!
 */

export interface ChapterSimulationState {
  chapterId: string;
  stageIdx: number; // 0..3
  paramA: number;
  paramB: number;
  toggleOn: boolean;
}

const C_BG = '#070c18';
const C_GRID = 'rgba(56, 226, 240, 0.08)';
const C_CYAN = '#38e2f0';
const C_AMBER = '#f2a63b';
const C_GREEN = '#34d399';
const C_RED = '#ff4d6d';
const C_VIOLET = '#a78bfa';
const C_BLUE = '#5b8cff';
const C_TEXT = '#e6f0ff';
const C_MUTED = '#7d92b0';

function drawGrid(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.fillStyle = C_BG;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = C_GRID;
  ctx.lineWidth = 1;
  for (let x = 0; x < w; x += 36) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 0; y < h; y += 36) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string,
  stroke?: string,
): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}

function glowCircle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, col: string, alpha = 1): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.shadowColor = col;
  ctx.shadowBlur = r * 2.2;
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

export const SIM_WIDTH = 760;
export const SIM_HEIGHT = 310;
export const COMPACT_SIM_WIDTH = 480;
export const COMPACT_SIM_HEIGHT = 400;

export function hasCompactDiagram(chapterId: string): boolean {
  return chapterId === '1.1' || chapterId === '1.3' || chapterId === '1.4';
}

export function drawChapterSimulation(
  ctx: CanvasRenderingContext2D,
  time: number,
  { chapterId, stageIdx, paramA, paramB, toggleOn }: ChapterSimulationState,
  compact = false,
  animate = true,
): void {
  const width = compact ? COMPACT_SIM_WIDTH : SIM_WIDTH;
  const height = compact ? COMPACT_SIM_HEIGHT : SIM_HEIGHT;
  ctx.setTransform(ctx.canvas.width / width, 0, 0, ctx.canvas.height / height, 0, 0);
  drawGrid(ctx, width, height);
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  drawChapterSim(ctx, width, height, time, chapterId, stageIdx, paramA, paramB, toggleOn, animate);
}
/* ============================================ 21 Chapter Simulation Renderers */

function drawChapterSim(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  t: number,
  ch: string,
  stage: number,
  pA: number,
  pB: number,
  tog: boolean,
  animate: boolean,
): void {
  switch (ch) {
    case '1.1':
      return sim11Loop(ctx, W, H, t, stage, pA, pB);
    case '1.2':
      return sim12Loss(ctx, W, H, t, pA, tog);
    case '1.3':
      return sim13Lr(ctx, W, H, t, pA, tog, animate);
    case '1.4':
      return sim14Split(ctx, W, H, t, pA, tog);
    case '1.5':
      return sim15Overfit(ctx, W, H, t, pA, pB);
    case '2.1':
      return sim21Backprop(ctx, W, H, t, stage, pA, tog);
    case '2.2':
      return sim22Cnn(ctx, W, H, t, pA, pB);
    case '2.3':
      return sim23Attention(ctx, W, H, t, pA, tog);
    case '2.4':
      return sim24Yolo(ctx, W, H, t, pA, tog);
    case '2.5':
      return sim25TimeSeries(ctx, W, H, t, pA, tog);
    case '2.6':
      return sim26Tree(ctx, W, H, t, pA, tog);
    case '2.7':
      return sim27Optimizers(ctx, W, H, t, pA, pB);
    case '3.1':
      return sim31Aug(ctx, W, H, t, pA, tog);
    case '3.2':
      return sim32Focal(ctx, W, H, t, pA, tog);
    case '3.3':
      return sim33EarlyStop(ctx, W, H, t, pA, tog);
    case '3.4':
      return sim34Freeze(ctx, W, H, t, pA, pB);
    case '3.5':
      return sim35Lora(ctx, W, H, t, pA, tog);
    case '3.6':
      return sim36Clip(ctx, W, H, t, pA, tog);
    case '3.7':
      return sim37Continual(ctx, W, H, t, pA, tog);
    case '3.8':
      return sim38Debug(ctx, W, H, t, pA, tog);
    case '3.9':
      return sim39Ablation(ctx, W, H, t, pA, tog);
    default:
      return sim11Loop(ctx, W, H, t, stage, pA, pB);
  }
}

/* 1.1: Data, inference, loss and gradients, then the parameter update. */
function sim11Loop(ctx: CanvasRenderingContext2D, W: number, _H: number, t: number, stage: number, speed: number, batch: number): void {
  const compact = W === COMPACT_SIM_WIDTH;
  const [left, middle, right] = compact ? [81, 240, 399] : [96, 245, 398];
  const upper = compact ? 66 : 120;
  const lower = compact ? 180 : 235;
  const nodes = [
    { x: left, y: upper, label: '① 数据批', sub: `B=${batch}`, col: C_BLUE },
    { x: middle, y: upper, label: '② 模型前向', sub: 'ŷ = fθ(x)', col: C_CYAN },
    { x: right, y: upper, label: '③ 算损失', sub: 'L(ŷ, y)', col: C_AMBER },
    { x: right, y: lower, label: '④ 反向梯度', sub: '∇θ L', col: C_RED },
    { x: middle, y: lower, label: '⑤ 优化更新', sub: 'θ ← θ−η∇', col: C_GREEN },
  ];
  const phase = (t * speed * 0.72) % 1;
  const activeEdges = [[4], [0, 1], [2, 3], [3, 4]][stage];
  const stageColors = [C_BLUE, C_AMBER, C_RED, C_GREEN];

  // Draw connecting conduits
  ctx.lineWidth = 3;
  for (let i = 0; i < nodes.length; i += 1) {
    const a = nodes[i];
    const b = nodes[(i + 1) % nodes.length];
    const active = activeEdges.includes(i);
    ctx.strokeStyle = active ? stageColors[stage] : 'rgba(56,226,240,0.26)';
    ctx.lineWidth = stage === 3 && active ? 3 + 2 * phase : 3;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }

  nodes.forEach((n, i) => {
    const hot = i === (stage === 3 ? 4 : stage) || (stage === 2 && i === 3);
    ctx.lineWidth = 1.5;
    drawPill(ctx, n.x - 58, n.y - 28, 116, 56, 12, hot ? 'rgba(20, 38, 62, 0.96)' : 'rgba(13, 21, 36, 0.9)', hot ? n.col : 'rgba(255,255,255,0.16)');
    ctx.fillStyle = n.col;
    ctx.textAlign = 'center';
    ctx.font = compact ? '700 18px system-ui' : '700 16px system-ui';
    ctx.fillText(n.label, n.x, n.y - 7);
    ctx.fillStyle = C_TEXT;
    ctx.font = compact ? '500 17px monospace' : '500 11px monospace';
    ctx.fillText(n.sub, n.x, n.y + 12);
  });

  const packetCount = stage === 0 ? Math.max(1, Math.round(batch / 8)) : 2;
  for (let i = 0; i < packetCount; i += 1) {
    const travel = (phase + i / packetCount) % 1 * activeEdges.length;
    const edge = activeEdges[Math.floor(travel)];
    const a = nodes[edge];
    const b = nodes[(edge + 1) % nodes.length];
    const frac = travel % 1;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const vertical = Math.abs(dx) < Math.abs(dy);
    const clearance = vertical ? 0.26 : 0.40;
    const progress = clearance + frac * (1 - 2 * clearance);
    glowCircle(ctx, a.x + dx * progress, a.y + dy * progress, 3.1, stageColors[stage]);
  }

  const [gx, gy, gw, gh] = compact ? [18, 228, 444, 154] : [510, 48, 224, 214];
  drawPill(ctx, gx, gy, gw, gh, 12, 'rgba(10,18,32,0.9)', 'rgba(56,226,240,0.35)');
  ctx.fillStyle = C_CYAN;
  ctx.textAlign = 'left';
  ctx.font = compact ? '700 18px system-ui' : '700 12px system-ui';
  ctx.fillText('训练损失 · 示意', gx + 14, gy + 22);

  const steps = stage === 3 ? Math.floor(phase * 46) + 6 : 6;
  const calcLoss = (step: number) => (0.08 + 0.92 * Math.exp(-(step / 52) * 3.6))
    * (1 + Math.sin(step * 1.9) * (0.045 * (32 / batch)));
  ctx.strokeStyle = stage === 3 ? C_GREEN : C_MUTED;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  for (let i = 0; i <= 52; i += 1) {
    const u = i / 52;
    const loss = calcLoss(i);
    const cx = gx + 18 + u * (gw - 36);
    const cy = gy + gh - 26 - Math.min(1, loss) * (gh - 68);
    if (i === 0) ctx.moveTo(cx, cy);
    else ctx.lineTo(cx, cy);
    if (i === steps) {
      ctx.stroke();
      ctx.strokeStyle = '#365366';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
    }
  }
  ctx.stroke();

  const curLoss = calcLoss(steps);
  const activeX = gx + 18 + steps / 52 * (gw - 36);
  const activeY = gy + gh - 26 - Math.min(1, curLoss) * (gh - 68);
  glowCircle(ctx, activeX, activeY, 3.7, stage === 3 ? C_GREEN : C_AMBER);
  ctx.fillStyle = C_AMBER;
  ctx.font = compact ? '700 18px monospace' : '700 13px monospace';
  ctx.fillText(`Step ${steps} · Loss ${curLoss.toFixed(3)}`, gx + 14, gy + gh - (compact ? 15 : 12));
}

/* 1.2: Interactive Error Springs + Live Loss Bowl */
function sim12Loss(ctx: CanvasRenderingContext2D, _W: number, _H: number, t: number, wManual: number, autoDesc: boolean): void {
  const pts: [number, number][] = [
    [-1.4, -1.6], [-0.9, -0.8], [-0.4, -0.6], [0.2, 0.35], [0.7, 0.95], [1.1, 1.35], [1.5, 1.7],
  ];
  const optW = 1.15;
  const w = autoDesc ? optW + (wManual - optW) * Math.exp(-((t * 0.9) % 5) * 0.95) : wManual;

  const mse = (slope: number) => pts.reduce((acc, [x, y]) => acc + Math.pow(slope * x - y, 2), 0) / pts.length;

  // Left: Data scatter + draggable prediction line + crimson residual error springs!
  drawPill(ctx, 18, 22, 344, 266, 12, 'rgba(10,18,32,0.88)', 'rgba(56,226,240,0.3)');
  ctx.fillStyle = C_TEXT;
  ctx.textAlign = 'left';
  ctx.font = '700 12px system-ui';
  ctx.fillText(`预测直线 ŷ = ${w.toFixed(2)}·x （红线 = 残差弹簧）`, 32, 42);

  const mapX = (x: number) => 190 + x * 92;
  const mapY = (y: number) => 168 - y * 48;

  // Prediction line
  ctx.strokeStyle = C_CYAN;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(mapX(-1.6), mapY(w * -1.6));
  ctx.lineTo(mapX(1.6), mapY(w * 1.6));
  ctx.stroke();

  // Error springs & points
  for (const [x, y] of pts) {
    const px = mapX(x);
    const py = mapY(y);
    const predY = mapY(w * x);
    ctx.strokeStyle = C_RED;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px, predY);
    ctx.stroke();
    glowCircle(ctx, px, py, 5, C_AMBER);
  }

  // Right: Synchronized Smooth Loss Bowl L(w)
  drawPill(ctx, 382, 22, 360, 266, 12, 'rgba(10,18,32,0.88)', 'rgba(242,166,59,0.35)');
  ctx.fillStyle = C_AMBER;
  ctx.fillText(`实时 MSE 损失碗 · 当前 Loss = ${mse(w).toFixed(3)}`, 398, 42);

  const bMapX = (slope: number) => 416 + ((slope + 1.2) / 4.0) * 296;
  const bMapY = (loss: number) => 256 - Math.min(loss, 5.2) * 34;

  ctx.strokeStyle = C_CYAN;
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  for (let s = -1.2; s <= 2.8; s += 0.05) {
    const cx = bMapX(s);
    const cy = bMapY(mse(s));
    if (s <= -1.19) ctx.moveTo(cx, cy);
    else ctx.lineTo(cx, cy);
  }
  ctx.stroke();

  // Optimal valley marker
  glowCircle(ctx, bMapX(optW), bMapY(mse(optW)), 5, C_GREEN);
  // Current probe + tangent slope arrow
  const curLoss = mse(w);
  const cx = bMapX(w);
  const cy = bMapY(curLoss);
  glowCircle(ctx, cx, cy, 8, C_AMBER);
  const grad = (mse(w + 0.02) - mse(w - 0.02)) / 0.04;
  ctx.strokeStyle = C_RED;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx - Math.sign(grad) * Math.min(48, Math.abs(grad) * 14), cy);
  ctx.stroke();
  ctx.fillStyle = C_MUTED;
  ctx.font = '600 11px monospace';
  ctx.fillText(`坡度 ∇L = ${grad.toFixed(2)} → 往${grad > 0 ? '左' : '右'}下坡`, 398, 274);
}

/* 1.3: Interactive Learning Rate Canyon Probe */
function sim13Lr(ctx: CanvasRenderingContext2D, W: number, _H: number, t: number, lr: number, showGhost: boolean, animate: boolean): void {
  const compact = W === COMPACT_SIM_WIDTH;
  const lastStep = 15;
  const phase = Math.min(lastStep, (t * 1.65) % (lastStep + 1.5));
  const step = Math.floor(phase);
  const transition = animate ? phase - step : 0;
  const diverging = lr > 1;
  const initial = CANYON_INITIAL_WEIGHT;
  const weight = (i: number) => canyonWeight(lr, i);
  const bound = Math.max(2.65, Math.abs(weight(lastStep)) * 1.13);
  const scaleLoss = (loss: number) => diverging ? Math.log1p(loss) : loss;
  const lossBound = scaleLoss(bound ** 2);

  const [gx, gy, gw, gh] = compact ? [14, 14, 452, 218] : [18, 20, 442, 270];
  drawPill(ctx, gx, gy, gw, gh, 12, 'rgba(10,18,32,0.9)', diverging ? C_RED : 'rgba(56,226,240,0.35)');
  const mapX = (x: number) => gx + gw / 2 + x / bound * (gw / 2 - 26);
  const mapY = (loss: number) => gy + gh - 27 - scaleLoss(loss) / lossBound * (gh - 64);

  ctx.fillStyle = C_TEXT;
  ctx.textAlign = 'left';
  ctx.font = compact ? '700 18px system-ui' : '700 13px system-ui';
  ctx.fillText(`L(x) = x²${diverging ? ' · 对数刻度' : ''}`, gx + 16, gy + 22);
  ctx.strokeStyle = C_CYAN;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  for (let i = 0; i <= 72; i++) {
    const x = bound * (i / 36 - 1);
    if (i === 0) ctx.moveTo(mapX(x), mapY(x * x));
    else ctx.lineTo(mapX(x), mapY(x * x));
  }
  ctx.stroke();
  glowCircle(ctx, mapX(0), mapY(0), 5, C_GREEN);

  if (showGhost) {
    const ghost = initial * 0.94 ** (step + transition);
    glowCircle(ctx, mapX(ghost), mapY(ghost * ghost), 6, C_VIOLET);
  }

  const color = diverging ? C_RED : C_AMBER;
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.moveTo(mapX(initial), mapY(initial ** 2));
  for (let i = 1; i <= step; i++) {
    const x = weight(i);
    ctx.lineTo(mapX(x), mapY(x * x));
  }

  const cur = weight(step);
  const next = weight(Math.min(lastStep, step + 1));
  const px = mapX(cur + (next - cur) * transition);
  const py = mapY(cur * cur) + (mapY(next * next) - mapY(cur * cur)) * transition;
  ctx.lineTo(px, py);
  ctx.stroke();
  glowCircle(ctx, px, py, 7.5, color);

  const [lx, ly, lw, lh] = compact ? [14, 246, 452, 140] : [476, 20, 266, 270];
  drawPill(ctx, lx, ly, lw, lh, 12, 'rgba(10,18,32,0.9)', 'rgba(255,255,255,0.14)');
  const status = diverging ? '发散 · 损失增大'
    : lr === 1 ? '持续振荡'
    : lr > 0.5 ? '交替越过谷底'
    : lr < 0.06 ? '缓慢收敛'
    : '收敛';
  ctx.fillStyle = diverging ? C_RED : lr <= 0.5 && lr >= 0.06 ? C_GREEN : C_AMBER;
  ctx.font = compact ? '700 19px system-ui' : '700 15px system-ui';
  ctx.fillText(status, lx + 16, ly + 24);

  const lossX = (i: number) => lx + 18 + i / lastStep * (lw - 36);
  const lossY = (x: number) => ly + lh - 32 - scaleLoss(x * x) / lossBound * (lh - 71);
  ctx.strokeStyle = diverging ? C_RED : C_GREEN;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(lossX(0), lossY(initial));
  for (let i = 1; i <= step; i++) ctx.lineTo(lossX(i), lossY(weight(i)));
  ctx.stroke();
  glowCircle(ctx, lossX(step), lossY(cur), 4, color);
  ctx.fillStyle = C_TEXT;
  ctx.font = compact ? '700 18px monospace' : '600 13px monospace';
  ctx.fillText(`Step ${step} · Loss ${(cur * cur).toFixed(3)}`, lx + 17, ly + lh - 16);
}

/* 1.4: 3-Way Data Vault & Leakage Comparator */
function sim14Split(ctx: CanvasRenderingContext2D, W: number, _H: number, t: number, trainPct: number, leak: boolean): void {
  const valPct = Math.round((100 - trainPct) * 0.5);
  const testPct = 100 - trainPct - valPct;
  const paper = leak ? 98 : 89;
  const real = leak ? 63 : 88;
  if (W === COMPACT_SIM_WIDTH) {
    const trays = [
      { label: '训练', pct: trainPct, color: C_BLUE },
      { label: '验证', pct: valPct, color: C_GREEN },
      { label: '测试', pct: testPct, color: leak ? C_RED : C_AMBER },
    ];
    ctx.textAlign = 'center';
    for (const [index, tray] of trays.entries()) {
      const x = 16 + index * 152;
      drawPill(ctx, x, 20, 140, 191, 12, C_BG, tray.color);
      ctx.fillStyle = C_TEXT;
      ctx.font = '650 25px system-ui';
      ctx.fillText(tray.label, x + 70, 49);
      ctx.font = '700 28px system-ui';
      ctx.fillStyle = tray.color;
      ctx.fillText(`${tray.pct}%`, x + 70, 83);
      for (let i = 0; i < Math.round(tray.pct * 0.36); i += 1) {
        const dotX = x + 18 + (i % 6) * 20;
        const dotY = 111 + Math.floor(i / 6) * 17 + Math.sin(t * 2.5 + i) * 2;
        glowCircle(ctx, dotX, dotY, 4.3, tray.color, 0.85);
      }
    }

    ctx.strokeStyle = leak ? C_RED : C_AMBER;
    ctx.setLineDash(leak ? [5, 9] : []);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(314, 26);
    ctx.lineTo(314, 207);
    ctx.stroke();
    ctx.setLineDash([]);
    if (leak) {
      const progress = (t * 0.7) % 1;
      const x = 366 - progress * 280;
      const y = 169 + Math.sin(progress * Math.PI) * 37;
      glowCircle(ctx, x, y, 8, C_RED);
    }

    drawPill(ctx, 16, 229, 444, 151, 12, C_BG, 'rgba(241,187,111,0.38)');
    const scores = [
      { label: '报告分', value: paper, color: C_AMBER },
      { label: '真实表现', value: real, color: leak ? C_RED : C_GREEN },
    ];
    ctx.font = '650 22px system-ui';
    for (const [index, score] of scores.entries()) {
      const y = 263 + index * 65;
      ctx.fillStyle = C_TEXT;
      ctx.textAlign = 'left';
      ctx.fillText(score.label, 36, y);
      ctx.textAlign = 'right';
      ctx.fillText(`${score.value}%`, 440, y);
      drawPill(ctx, 36, y + 16, 404, 9, 4, 'rgba(231,238,249,0.12)');
      drawPill(ctx, 36, y + 16, 404 * score.value / 100, 9, 4, score.color);
    }
    return;
  }

  const zones = [
    { x: 26, w: 205, title: `训练集 ${trainPct}%`, sub: '反向更新权重', col: C_BLUE, count: Math.round(trainPct * 0.36) },
    { x: 248, w: 145, title: `验证集 ${valPct}%`, sub: '挑超参 / 早停', col: C_GREEN, count: Math.round(valPct * 0.36) },
    { x: 410, w: 145, title: `测试锁仓 ${testPct}%`, sub: leak ? '⚠ 已被偷看泄漏！' : '🔒 严密隔离', col: leak ? C_RED : C_AMBER, count: Math.round(testPct * 0.36) },
  ];

  zones.forEach((z) => {
    drawPill(ctx, z.x, 30, z.w, 250, 12, 'rgba(10,18,32,0.9)', z.col);
    ctx.fillStyle = z.col;
    ctx.font = '700 13px system-ui';
    ctx.textAlign = 'left';
    ctx.fillText(z.title, z.x + 12, 54);
    ctx.fillStyle = C_MUTED;
    ctx.font = '500 11px system-ui';
    ctx.fillText(z.sub, z.x + 12, 74);

    // Animated data orbs inside each vault
    const cols = Math.max(3, Math.floor((z.w - 24) / 24));
    for (let i = 0; i < z.count; i += 1) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const ox = z.x + 22 + col * 24;
      const oy = 104 + row * 24 + Math.sin(t * 2.5 + i) * 2.5;
      glowCircle(ctx, ox, oy, 6, z.col, 0.9);
    }
  });

  // Red Laser Barrier Wall between Val & Test (broken when leak = true!)
  ctx.strokeStyle = leak ? 'rgba(255,77,109,0.28)' : C_RED;
  ctx.setLineDash(leak ? [6, 8] : []);
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(401, 24);
  ctx.lineTo(401, 286);
  ctx.stroke();
  ctx.setLineDash([]);

  if (leak) {
    // Leaking particles sneaking back from Test -> Train!
    const u = (t * 0.7) % 1;
    const lx = 460 - u * 310;
    const ly = 160 - Math.sin(u * Math.PI) * 75;
    glowCircle(ctx, lx, ly, 8, C_RED);
  }

  // Right: Paper Score vs Real Production Score comparison!
  drawPill(ctx, 572, 30, 170, 250, 12, 'rgba(10,18,32,0.9)', 'rgba(255,255,255,0.16)');
  ctx.fillStyle = C_TEXT;
  ctx.font = '700 12px system-ui';
  ctx.fillText('最终成绩单对比', 586, 54);

  const drawBar = (bx: number, pct: number, label: string, col: string) => {
    const bh = pct * 1.5;
    drawPill(ctx, bx, 232 - bh, 46, bh, 6, col);
    ctx.fillStyle = C_TEXT;
    ctx.textAlign = 'center';
    ctx.font = '700 13px monospace';
    ctx.fillText(`${pct}%`, bx + 23, 220 - bh);
    ctx.fillStyle = C_MUTED;
    ctx.font = '600 11px system-ui';
    ctx.fillText(label, bx + 23, 252);
  };
  drawBar(596, paper, '报告分', C_AMBER);
  drawBar(670, real, '真实上线', leak ? C_RED : C_GREEN);
}

/* 1.5: Overfitting vs Underfitting Curve Lab */
function sim15Overfit(ctx: CanvasRenderingContext2D, _W: number, _H: number, t: number, degree: number, reg: number): void {
  const effDeg = Math.max(1, degree - reg * 5.5);
  const pts: [number, number][] = [
    [-2.8, -0.45], [-2.1, -0.92], [-1.4, -0.68], [-0.7, -0.22], [0.0, 0.18], [0.7, 0.85], [1.4, 0.72], [2.1, 0.25], [2.8, -0.58],
  ];

  drawPill(ctx, 18, 20, 444, 270, 12, 'rgba(10,18,32,0.9)', 'rgba(56,226,240,0.32)');
  const mx = (x: number) => 240 + x * 66;
  const my = (y: number) => 160 - y * 82;

  // True smooth sine curve (dashed emerald)
  ctx.strokeStyle = 'rgba(52,211,153,0.45)';
  ctx.setLineDash([5, 5]);
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = -3; x <= 3; x += 0.1) {
    const y = Math.sin(x * 0.95) * 0.8;
    if (x <= -2.99) ctx.moveTo(mx(x), my(y));
    else ctx.lineTo(mx(x), my(y));
  }
  ctx.stroke();
  ctx.setLineDash([]);

  // Fitted model curve responding live to Degree & Regularization!
  const isOver = effDeg > 5.8;
  const isUnder = effDeg < 2.1;
  ctx.strokeStyle = isOver ? C_RED : isUnder ? C_AMBER : C_CYAN;
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let x = -3; x <= 3; x += 0.05) {
    let y: number;
    if (isUnder) {
      y = x * 0.16;
    } else {
      const wiggle = Math.max(0, effDeg - 4) * 0.085 * Math.sin(x * (effDeg * 1.45) + Math.sin(t) * 0.2);
      y = Math.sin(x * 0.95) * 0.8 + wiggle;
    }
    const px = mx(x);
    const py = Math.max(34, Math.min(278, my(y)));
    if (x <= -2.99) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  for (const [x, y] of pts) glowCircle(ctx, mx(x), my(y), 5.5, C_AMBER);

  // Right: Train vs Val U-Shaped Scissors Curve
  drawPill(ctx, 478, 20, 264, 270, 12, 'rgba(10,18,32,0.9)', 'rgba(255,255,255,0.16)');
  ctx.fillStyle = C_TEXT;
  ctx.textAlign = 'left';
  ctx.font = '700 12px system-ui';
  ctx.fillText(isOver ? '⚠ 过拟合：开始死背噪声！' : isUnder ? '⚠ 欠拟合：表达力太弱' : '✅ 最佳泛化甜蜜点！', 494, 46);

  const cx = (d: number) => 500 + ((d - 1) / 10) * 220;
  const trainL = (d: number) => 0.88 * Math.exp(-d * 0.34) + 0.04;
  const valL = (d: number) => 0.85 * Math.exp(-d * 0.42) + 0.14 + Math.max(0, d - 4.2) * Math.max(0, d - 4.2) * 0.016;

  ctx.strokeStyle = C_BLUE;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  for (let d = 1; d <= 11; d += 0.3) {
    const px = cx(d);
    const py = 250 - trainL(d) * 160;
    if (d <= 1.01) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  ctx.strokeStyle = C_RED;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  for (let d = 1; d <= 11; d += 0.3) {
    const px = cx(d);
    const py = 250 - Math.min(1.05, valL(d)) * 160;
    if (d <= 1.01) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.stroke();

  const curX = cx(Math.max(1, Math.min(11, effDeg)));
  glowCircle(ctx, curX, 250 - trainL(effDeg) * 160, 6, C_BLUE);
  glowCircle(ctx, curX, 250 - Math.min(1.05, valL(effDeg)) * 160, 7, C_RED);
  ctx.fillStyle = C_MUTED;
  ctx.font = '600 11px monospace';
  ctx.fillText('蓝=训练Loss  红=验证Loss', 494, 274);
}

/* 2.1: Multi-Layer Forward & Chain-Rule Backprop */
function sim21Backprop(ctx: CanvasRenderingContext2D, W: number, H: number, t: number, stage: number, depth: number, sigmoid: boolean): void {
  const layers = [2, ...[4, 4, 3].slice(0, depth), 1];
  const coords: { x: number; y: number }[][] = layers.map((n, li) =>
    Array.from({ length: n }, (_, ni) => ({
      x: 95 + li * (W - 190) / (layers.length - 1),
      y: H / 2 + (ni - (n - 1) / 2) * 56,
    })),
  );

  const isBack = stage >= 2;
  const u = (t * 0.85) % 1;

  // Draw edges
  for (let li = 0; li < layers.length - 1; li += 1) {
    const decay = sigmoid ? Math.pow(0.25, layers.length - 2 - li) : 0.92;
    for (const a of coords[li]) {
      for (const b of coords[li + 1]) {
        ctx.strokeStyle = isBack
          ? `rgba(255, 77, 109, ${Math.max(0.08, decay * 0.65)})`
          : 'rgba(242, 166, 59, 0.28)';
        ctx.lineWidth = isBack ? 1 + decay * 2.2 : 1.5;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
  }

  // Animated wave pulses sweeping forward (gold) or backward (crimson with sigmoid decay!)
  const activeSeg = Math.min(layers.length - 2, Math.floor(u * (layers.length - 1)));
  const segFrac = u * (layers.length - 1) - activeSeg;
  const li = isBack ? layers.length - 2 - activeSeg : activeSeg;
  const gradStrength = sigmoid ? Math.pow(0.25, activeSeg) : 0.95;

  for (let i = 0; i < coords[li].length; i += 1) {
    const a = coords[li][i];
    const b = coords[li + 1][i % coords[li + 1].length];
    const px = isBack ? b.x + (a.x - b.x) * segFrac : a.x + (b.x - a.x) * segFrac;
    const py = isBack ? b.y + (a.y - b.y) * segFrac : a.y + (b.y - a.y) * segFrac;
    glowCircle(ctx, px, py, isBack ? Math.max(2.5, 8 * gradStrength) : 6.5, isBack ? C_RED : C_AMBER);
  }

  // Draw neuron nodes
  coords.forEach((col, li2) => {
    col.forEach((pt) => {
      glowCircle(ctx, pt.x, pt.y, 12, li2 === 0 ? C_BLUE : li2 === layers.length - 1 ? C_GREEN : C_CYAN, 0.9);
    });
  });

  ctx.fillStyle = isBack ? C_RED : C_AMBER;
  ctx.textAlign = 'center';
  ctx.font = '700 13px system-ui';
  ctx.fillText(
    isBack
      ? sigmoid
        ? 'Sigmoid 梯度衰减 · 导数上限 0.25'
        : '链式法则 · 梯度回传'
      : stage === 0 ? '前向 · 加权求和' : '前向 · 非线性激活',
    W / 2,
    286,
  );
}

/* 2.2: Live 3x3 CNN Sliding Kernel & Feature Map */
function sim22Cnn(ctx: CanvasRenderingContext2D, _W: number, _H: number, t: number, mode: number, speed: number): void {
  // 7x7 binary image (vertical + horizontal cross shape)
  const img = [
    [0, 0, 1, 1, 0, 0, 0],
    [0, 0, 1, 1, 0, 0, 0],
    [0, 0, 1, 1, 1, 1, 1],
    [0, 0, 1, 1, 1, 1, 1],
    [0, 0, 1, 1, 0, 0, 0],
    [0, 0, 1, 1, 0, 0, 0],
    [0, 0, 1, 1, 0, 0, 0],
  ];
  const kernels: number[][][] = [
    [[-1, 0, 1], [-1, 0, 1], [-1, 0, 1]], // Vertical edge
    [[-1, -1, -1], [0, 0, 0], [1, 1, 1]], // Horizontal edge
    [[0, -1, 0], [-1, 5, -1], [0, -1, 0]], // Sharpen
  ];
  const k = kernels[(Math.round(mode) - 1) % 3];
  const scanIdx = Math.floor((t * speed * 4.5) % 25);
  const kr = Math.floor(scanIdx / 5);
  const kc = scanIdx % 5;

  const cell = 30;
  const ox = 40;
  const oy = 52;
  ctx.fillStyle = C_TEXT;
  ctx.textAlign = 'left';
  ctx.fillText('7×7 输入像素图', ox, 30);

  for (let r = 0; r < 7; r += 1) {
    for (let c = 0; c < 7; c += 1) {
      drawPill(ctx, ox + c * cell, oy + r * cell, cell - 3, cell - 3, 4, img[r][c] ? '#3a668a' : '#101a2c', 'rgba(255,255,255,0.12)');
    }
  }
  // Glowing 3x3 sliding window
  ctx.strokeStyle = C_CYAN;
  ctx.lineWidth = 3;
  ctx.strokeRect(ox + kc * cell - 2, oy + kr * cell - 2, cell * 3 + 1, cell * 3 + 1);

  // Center 3x3 Kernel Matrix display
  const kx = 294;
  const ky = 98;
  ctx.fillStyle = C_AMBER;
  ctx.fillText('共享 3×3 卷积核', kx, 76);
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 3; c += 1) {
      drawPill(ctx, kx + c * 34, ky + r * 34, 31, 31, 5, 'rgba(242,166,59,0.18)', C_AMBER);
      ctx.fillStyle = C_TEXT;
      ctx.textAlign = 'center';
      ctx.font = '700 12px monospace';
      ctx.fillText(String(k[r][c]), kx + c * 34 + 15, ky + r * 34 + 16);
    }
  }

  // Right 5x5 Feature Map + Live projection beam
  const fx = 456;
  const fy = 66;
  const fCell = 36;
  ctx.textAlign = 'left';
  ctx.fillStyle = C_GREEN;
  ctx.fillText('5×5 卷积特征图 (ReLU)', fx, 44);
  for (let r = 0; r < 5; r += 1) {
    for (let c = 0; c < 5; c += 1) {
      let sum = 0;
      for (let i = 0; i < 3; i += 1) for (let j = 0; j < 3; j += 1) sum += img[r + i][c + j] * k[i][j];
      const act = Math.max(0, sum) / 3;
      const done = r * 5 + c <= scanIdx;
      const fill = done ? `rgba(52, 211, 153, ${0.12 + Math.min(0.85, act * 0.85)})` : '#0d1526';
      drawPill(ctx, fx + c * fCell, fy + r * fCell, fCell - 4, fCell - 4, 5, fill, r === kr && c === kc ? C_CYAN : 'rgba(255,255,255,0.14)');
      if (done) {
        ctx.fillStyle = C_TEXT;
        ctx.textAlign = 'center';
        ctx.font = '600 11px monospace';
        ctx.fillText(Math.max(0, sum).toFixed(0), fx + c * fCell + 16, fy + r * fCell + 16);
      }
    }
  }

  // Glowing ray connecting active 3x3 window -> active feature pixel
  ctx.strokeStyle = 'rgba(56,226,240,0.65)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(ox + (kc + 3) * cell, oy + (kr + 1.5) * cell);
  ctx.lineTo(fx + kc * fCell + 16, fy + kr * fCell + 16);
  ctx.stroke();
}

/* 2.3: Transformer Self-Attention Beams */
function sim23Attention(ctx: CanvasRenderingContext2D, _W: number, _H: number, t: number, qIdxRaw: number, noScale: boolean): void {
  const words = ['小猫', '它', '追', '球', '因为', '饿'];
  const qIdx = Math.max(0, Math.min(5, Math.round(qIdxRaw)));
  const rawMatrix = [
    [2.6, 1.8, 1.4, 0.4, 0.2, 1.5],
    [3.4, 1.1, 1.5, 0.3, 0.6, 1.8],
    [2.2, 1.4, 1.2, 2.9, 0.3, 0.4],
    [0.5, 0.3, 2.7, 1.8, 0.2, 0.2],
    [0.4, 0.9, 1.6, 0.4, 1.2, 3.1],
    [2.8, 2.3, 0.8, 0.2, 1.9, 1.4],
  ];
  const scale = noScale ? 2.6 : 1.0;
  const logits = rawMatrix[qIdx].map((v) => v * scale);
  const maxL = Math.max(...logits);
  const exps = logits.map((v) => Math.exp(v - maxL));
  const sumE = exps.reduce((a, b) => a + b, 0);
  const weights = exps.map((e) => e / sumE);

  const tx = (i: number) => 85 + i * 116;
  const ty = 198;

  // Draw glowing arcs above tokens
  weights.forEach((w, j) => {
    const x1 = tx(qIdx);
    const x2 = tx(j);
    const mid = (x1 + x2) / 2;
    const h = 36 + w * 135;
    ctx.strokeStyle = j === qIdx ? C_CYAN : `rgba(242, 166, 59, ${0.15 + w * 0.85})`;
    ctx.lineWidth = 1.5 + w * 6.5;
    ctx.beginPath();
    ctx.moveTo(x1, ty - 22);
    ctx.quadraticCurveTo(mid, ty - 22 - h * 1.4, x2, ty - 22);
    ctx.stroke();

    // Flowing photon pulse along strongest attention arcs!
    if (w > 0.14) {
      const u = (t * 0.75 + j * 0.2) % 1;
      const bx = (1 - u) * (1 - u) * x1 + 2 * (1 - u) * u * mid + u * u * x2;
      const by = (1 - u) * (1 - u) * (ty - 22) + 2 * (1 - u) * u * (ty - 22 - h * 1.4) + u * u * (ty - 22);
      glowCircle(ctx, bx, by, 5, C_AMBER);
    }
  });

  // Draw tokens + live Softmax probability bars underneath
  words.forEach((word, i) => {
    const x = tx(i);
    const isQ = i === qIdx;
    drawPill(ctx, x - 38, ty - 20, 76, 40, 10, isQ ? 'rgba(56,226,240,0.22)' : 'rgba(15,24,42,0.92)', isQ ? C_CYAN : 'rgba(255,255,255,0.2)');
    ctx.fillStyle = isQ ? C_CYAN : C_TEXT;
    ctx.textAlign = 'center';
    ctx.font = '700 15px system-ui';
    ctx.fillText(word, x, ty);

    // Probability bar
    const bw = 68;
    drawPill(ctx, x - bw / 2, ty + 32, bw, 10, 5, 'rgba(255,255,255,0.08)');
    drawPill(ctx, x - bw / 2, ty + 32, Math.max(4, bw * weights[i]), 10, 5, C_AMBER);
    ctx.fillStyle = C_AMBER;
    ctx.font = '700 12px monospace';
    ctx.fillText(`${Math.round(weights[i] * 100)}%`, x, ty + 56);
  });

  ctx.fillStyle = noScale ? C_RED : C_CYAN;
  ctx.textAlign = 'left';
  ctx.font = '700 12px system-ui';
  ctx.fillText(
    noScale ? `未除以 √d_k · 本次最大权重 ${(Math.max(...weights) * 100).toFixed(1)}%`
      : `Query = 「${words[qIdx]}」 · softmax(Q·Kᵀ / √d_k) 实时分布`,
    28,
    28,
  );
}

/* 2.4: YOLO Radar Detection & NMS */
function sim24Yolo(ctx: CanvasRenderingContext2D, W: number, H: number, t: number, nmsThresh: number, showGt: boolean): void {
  const targets = [
    { x: 185 + Math.sin(t * 0.9) * 32, y: 145 + Math.cos(t * 0.7) * 24, w: 96, h: 74, label: '护卫舰', col: C_CYAN },
    { x: 430 + Math.cos(t * 0.8) * 38, y: 118 + Math.sin(t * 1.1) * 20, w: 84, h: 84, label: '无人机', col: C_AMBER },
    { x: 600 + Math.sin(t * 0.6) * 26, y: 196 + Math.cos(t * 0.9) * 22, w: 108, h: 68, label: '货船', col: C_GREEN },
  ];

  // Sweeping radar beam
  const ang = t * 1.1;
  ctx.strokeStyle = 'rgba(56,226,240,0.22)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(W / 2, H / 2);
  ctx.lineTo(W / 2 + Math.cos(ang) * 420, H / 2 + Math.sin(ang) * 420);
  ctx.stroke();

  let keptCount = 0;
  targets.forEach((tg) => {
    // Target core sprite
    glowCircle(ctx, tg.x, tg.y, 12, tg.col);
    if (showGt) {
      ctx.strokeStyle = '#ffffff';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 2;
      ctx.strokeRect(tg.x - tg.w / 2, tg.y - tg.h / 2, tg.w, tg.h);
      ctx.setLineDash([]);
    }
    // 4 candidate boxes with decreasing confidence & simulated IoU overlap
    const cands = [
      { dx: 3, dy: -2, conf: 0.94, iou: 0.0 },
      { dx: -14, dy: 9, conf: 0.81, iou: 0.76 },
      { dx: 18, dy: 11, conf: 0.72, iou: 0.61 },
      { dx: -9, dy: -16, conf: 0.64, iou: 0.42 },
    ];
    cands.forEach((c, idx) => {
      const suppressed = idx > 0 && c.iou > nmsThresh;
      if (suppressed) return;
      keptCount += 1;
      ctx.strokeStyle = idx === 0 ? tg.col : 'rgba(255,255,255,0.38)';
      ctx.lineWidth = idx === 0 ? 2.6 : 1.3;
      ctx.strokeRect(tg.x - tg.w / 2 + c.dx, tg.y - tg.h / 2 + c.dy, tg.w, tg.h);
      if (idx === 0) {
        drawPill(ctx, tg.x - tg.w / 2 + c.dx, tg.y - tg.h / 2 + c.dy - 20, 88, 18, 4, tg.col);
        ctx.fillStyle = '#06101d';
        ctx.textAlign = 'left';
        ctx.font = '700 11px monospace';
        ctx.fillText(`${tg.label} ${Math.round(c.conf * 100)}%`, tg.x - tg.w / 2 + c.dx + 6, tg.y - tg.h / 2 + c.dy - 11);
      }
    });
  });

  ctx.fillStyle = keptCount === 3 ? C_GREEN : C_AMBER;
  ctx.textAlign = 'left';
  ctx.font = '700 13px system-ui';
  ctx.fillText(`当前保留框数：${keptCount} / 12 （目标 3 个 · 拖动 NMS 阈值观察去重）`, 24, 26);
}

/* 2.5: Causal Time-Series Sliding Window */
function sim25TimeSeries(ctx: CanvasRenderingContext2D, W: number, _H: number, t: number, winLen: number, shuffleLeak: boolean): void {
  const N = 36;
  const val = (i: number) => Math.sin(i * 0.36) * 58 + Math.cos(i * 0.16) * 28 + (i - 18) * 1.4;
  const px = (i: number) => 36 + (i / (N - 1)) * (W - 72);
  const py = (v: number) => 165 - v;

  // Waveform
  ctx.strokeStyle = C_BLUE;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  for (let i = 0; i < N; i += 1) {
    const x = px(i);
    const y = py(val(i));
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  const splitIdx = 24;
  const splitX = px(splitIdx);
  // Red Causal Wall
  ctx.strokeStyle = C_RED;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(splitX, 34);
  ctx.lineTo(splitX, 276);
  ctx.stroke();

  ctx.fillStyle = C_CYAN;
  ctx.textAlign = 'left';
  ctx.fillText('← 历史训练集（过去）', 40, 44);
  ctx.fillStyle = C_RED;
  ctx.fillText('未来验证禁区 →', splitX + 12, 44);

  // Sliding Causal Window
  const head = Math.floor(winLen + ((t * 3.5) % Math.max(2, splitIdx - winLen)));
  const start = head - winLen;
  drawPill(ctx, px(start), 64, px(head) - px(start), 196, 8, 'rgba(56,226,240,0.14)', C_CYAN);
  glowCircle(ctx, px(head + 1), py(val(head + 1)), 8, C_AMBER);

  if (shuffleLeak) {
    // Show forbidden red arcs pulling future points backward across the wall!
    ctx.strokeStyle = C_RED;
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 4]);
    for (const fIdx of [27, 30, 33]) {
      ctx.beginPath();
      ctx.moveTo(px(fIdx), py(val(fIdx)));
      ctx.quadraticCurveTo(splitX, 55, px(fIdx - 18), py(val(fIdx - 18)));
      ctx.stroke();
      glowCircle(ctx, px(fIdx), py(val(fIdx)), 6, C_RED);
    }
    ctx.setLineDash([]);
    ctx.fillStyle = C_RED;
    ctx.font = '700 13px system-ui';
    ctx.fillText('⚠ 随机洗牌导致未来数据穿透时间墙泄密进训练集！', 40, 286);
  } else {
    ctx.fillStyle = C_GREEN;
    ctx.font = '700 13px system-ui';
    ctx.fillText(`✅ 严格因果滑窗：仅用前 ${winLen} 步预测橙色下一时刻`, 40, 286);
  }
}

/* 2.6: Decision Tree Space Partitioner + Binary Tree */
function sim26Tree(ctx: CanvasRenderingContext2D, _W: number, _H: number, t: number, depth: number, gbdt: boolean): void {
  const bx = 26;
  const by = 36;
  const bw = 340;
  const bh = 248;
  drawPill(ctx, bx, by, bw, bh, 10, 'rgba(10,18,32,0.92)', 'rgba(56,226,240,0.35)');

  // Draw orthogonal split regions according to depth!
  const xSplit = bx + bw * 0.52;
  const ySplitL = by + bh * 0.46;
  const ySplitR = by + bh * 0.62;
  ctx.fillStyle = 'rgba(56,226,240,0.12)';
  ctx.fillRect(bx + 2, by + 2, xSplit - bx - 2, bh - 4);
  ctx.fillStyle = 'rgba(242,166,59,0.12)';
  ctx.fillRect(xSplit, by + 2, bx + bw - xSplit - 2, bh - 4);

  ctx.strokeStyle = C_CYAN;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(xSplit, by);
  ctx.lineTo(xSplit, by + bh);
  ctx.stroke();

  if (depth >= 2) {
    ctx.strokeStyle = C_GREEN;
    ctx.beginPath();
    ctx.moveTo(bx, ySplitL);
    ctx.lineTo(xSplit, ySplitL);
    ctx.moveTo(xSplit, ySplitR);
    ctx.lineTo(bx + bw, ySplitR);
    ctx.stroke();
  }
  if (depth >= 3) {
    ctx.strokeStyle = C_AMBER;
    ctx.lineWidth = 1.8;
    const x2 = bx + bw * 0.25;
    const x3 = bx + bw * 0.76;
    ctx.beginPath();
    ctx.moveTo(x2, by);
    ctx.lineTo(x2, ySplitL);
    ctx.moveTo(x3, by);
    ctx.lineTo(x3, ySplitR);
    ctx.stroke();
  }
  if (depth >= 4) {
    ctx.strokeStyle = C_VIOLET;
    ctx.setLineDash([4, 3]);
    ctx.strokeRect(bx + 22, by + bh * 0.6, 82, 54);
    ctx.strokeRect(bx + bw * 0.62, by + 26, 76, 56);
    ctx.setLineDash([]);
  }

  // Sample points
  for (let i = 0; i < 28; i += 1) {
    const u = ((i * 37) % 100) / 100;
    const v = ((i * 61 + 17) % 100) / 100;
    const cls = u + v * 0.45 > 0.74;
    glowCircle(ctx, bx + 16 + u * (bw - 32), by + 16 + v * (bh - 32), 5, cls ? C_AMBER : C_CYAN);
  }

  // Right: Synchronized Binary Tree Visualization
  drawPill(ctx, 388, 36, 350, 248, 10, 'rgba(10,18,32,0.92)', 'rgba(52,211,153,0.35)');
  ctx.fillStyle = C_GREEN;
  ctx.textAlign = 'left';
  ctx.fillText(gbdt ? `GBDT 接力：3 棵浅树逐轮修补残差` : `二叉树深度 = ${depth}（节点数 ${Math.pow(2, depth) - 1}）`, 404, 58);

  const drawNode = (nx: number, ny: number, lvl: number, spread: number) => {
    glowCircle(ctx, nx, ny, Math.max(4, 10 - lvl), lvl === depth - 1 ? C_AMBER : C_GREEN);
    if (lvl + 1 >= Math.min(depth, 4)) return;
    const childY = ny + 48;
    for (const dir of [-1, 1]) {
      const cx = nx + dir * spread;
      ctx.strokeStyle = 'rgba(52,211,153,0.5)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(nx, ny);
      ctx.lineTo(cx, childY);
      ctx.stroke();
      drawNode(cx, childY, lvl + 1, spread * 0.52);
    }
  };
  drawNode(563, 94, 0, 76);

  // Flowing sorting spark down the tree
  const pulseY = 94 + ((t * 55) % 140);
  glowCircle(ctx, 563 + Math.sin(t * 3) * 45, pulseY, 5, C_CYAN);
}

/* 2.7: 4-Optimizer Ravine Grand Prix */
function sim27Optimizers(ctx: CanvasRenderingContext2D, _W: number, _H: number, t: number, beta: number, wd: number): void {
  const cx = 390;
  const cy = 158;
  // Elliptical ravine contour lines (very steep vertically, gentle horizontally!)
  for (let r = 1; r <= 7; r += 1) {
    ctx.strokeStyle = `rgba(56,226,240,${0.08 + r * 0.03})`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(cx, cy, r * 48, r * 14, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  glowCircle(ctx, cx, cy, 8, C_GREEN);

  const loop = (t * 0.35) % 1;
  const racers = [
    { name: 'SGD (锯齿折返)', col: C_RED, x: 100 + loop * 140, y: cy + Math.sin(loop * 38) * 72 * (1 - loop * 0.4) },
    { name: 'Momentum (动量加速)', col: C_AMBER, x: 100 + Math.min(1, loop * 1.15) * 285, y: cy + Math.sin(loop * 14) * 48 * (1 - loop) * beta },
    { name: 'RMSProp (自适应步长)', col: C_CYAN, x: 100 + Math.min(1, loop * 1.1) * 275, y: cy + Math.sin(loop * 8) * 22 * (1 - loop) },
    { name: 'AdamW (三合一夺冠)', col: C_GREEN, x: 100 + Math.min(1, loop * 1.38) * 290, y: cy + Math.sin(loop * 6) * 14 * (1 - Math.min(1, loop * 1.2)) * (1 - wd * 0.5) },
  ];

  racers.forEach((r, i) => {
    glowCircle(ctx, r.x, r.y, 7.5, r.col);
    ctx.fillStyle = r.col;
    ctx.textAlign = 'left';
    ctx.font = '700 12px system-ui';
    ctx.fillText(`● ${r.name}`, 24, 34 + i * 24);
  });
}

/* 3.1: Data Augmentation Prism */
function sim31Aug(ctx: CanvasRenderingContext2D, _W: number, _H: number, t: number, strength: number, badFlip: boolean): void {
  const drawDigit6 = (x: number, y: number, rot: number, flipY: boolean, scale: number, cutout: boolean, col: string) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.scale(scale, flipY ? -scale : scale);
    ctx.strokeStyle = col;
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, 10, 14, 0, Math.PI * 2);
    ctx.moveTo(-14, 10);
    ctx.quadraticCurveTo(-14, -22, 12, -22);
    ctx.stroke();
    if (cutout) {
      ctx.fillStyle = '#070c18';
      ctx.fillRect(-6, -2, 16, 16);
      ctx.strokeStyle = C_RED;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-6, -2, 16, 16);
    }
    ctx.restore();
  };

  // Original sample on left
  drawPill(ctx, 26, 98, 126, 118, 12, 'rgba(10,18,32,0.95)', C_CYAN);
  drawDigit6(89, 158, 0, false, 1.0, false, C_CYAN);
  ctx.fillStyle = C_CYAN;
  ctx.textAlign = 'center';
  ctx.fillText('原图 (标签: 6)', 89, 232);

  // Center Prism
  ctx.save();
  ctx.translate(252, 156);
  ctx.rotate(t * 0.5);
  ctx.strokeStyle = C_VIOLET;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(0, -38);
  ctx.lineTo(34, 24);
  ctx.lineTo(-34, 24);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();

  // 6 Augmented Variants on right
  const variants = [
    { label: '轻度旋转', rot: 0.38 * strength * Math.sin(t), flipY: false, sc: 1, cut: false, col: C_GREEN },
    { label: '随机缩放', rot: 0, flipY: false, sc: 0.85 + 0.3 * strength, cut: false, col: C_CYAN },
    { label: '反向微倾', rot: -0.4 * strength, flipY: false, sc: 0.96, cut: false, col: C_BLUE },
    { label: 'Cutout 遮挡', rot: 0.1 * strength, flipY: false, sc: 1, cut: true, col: C_AMBER },
    { label: '亮度抖动', rot: -0.15 * strength, flipY: false, sc: 1.05, cut: false, col: '#fef08a' },
    { label: badFlip ? '⚠ 垂直翻转=9!' : '平移裁剪', rot: badFlip ? 0 : 0.12, flipY: badFlip, sc: 0.92, cut: false, col: badFlip ? C_RED : C_VIOLET },
  ];
  variants.forEach((v, i) => {
    const col = i % 3;
    const row = Math.floor(i / 3);
    const vx = 358 + col * 130;
    const vy = 42 + row * 124;
    drawPill(ctx, vx, vy, 116, 108, 10, 'rgba(10,18,32,0.9)', v.col);
    drawDigit6(vx + 58, vy + 48, v.rot, v.flipY, v.sc * 0.85, v.cut, v.col);
    ctx.fillStyle = v.col;
    ctx.font = '600 11px system-ui';
    ctx.fillText(v.label, vx + 58, vy + 94);
  });
}

/* 3.2: Hard Negatives & Focal Loss */
function sim32Focal(ctx: CanvasRenderingContext2D, _W: number, _H: number, t: number, gamma: number, poison: boolean): void {
  // 42 easy majority blue dots on left/top
  for (let i = 0; i < 42; i += 1) {
    const x = 60 + ((i * 53) % 380);
    const y = 44 + ((i * 31) % 210);
    const halo = Math.max(0.08, Math.pow(0.25, gamma));
    glowCircle(ctx, x, y, 4 + halo * 5, C_BLUE, 0.45 + halo * 0.55);
  }
  // 6 rare hard-negative crimson defects on right
  const hards = [[500, 110], [545, 165], [515, 220], [590, 145], [635, 198], [568, 92]];
  hards.forEach(([x, y], i) => {
    const boost = 1 + gamma * 0.45 + Math.sin(t * 4 + i) * 0.15;
    glowCircle(ctx, x, y, 6.5 * boost, C_RED);
  });
  if (poison) {
    glowCircle(ctx, 210, 140, 11, C_AMBER);
    glowCircle(ctx, 270, 210, 11, C_AMBER);
  }

  // Decision Boundary shifts from ignoring rare defects (gamma=0) to cleanly separating them (gamma>=2)!
  const bx = 560 - Math.min(1, gamma / 2.5) * 105 - (poison ? 75 : 0);
  ctx.strokeStyle = C_GREEN;
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(bx, 24);
  ctx.lineTo(bx - (poison ? 55 : 14), 286);
  ctx.stroke();

  ctx.fillStyle = C_TEXT;
  ctx.textAlign = 'left';
  ctx.font = '700 13px system-ui';
  ctx.fillText(
    poison
      ? '⚠ 混入 2 个错标黄点：Focal 过度放大脏标签梯度导致边界被拉歪！'
      : `Focal Loss γ = ${gamma.toFixed(1)} · 易分蓝点权重衰减至 ${(Math.pow(0.25, gamma) * 100).toFixed(1)}%，红点难样本夺回主导权！`,
    24,
    290,
  );
}

/* 3.3: Early Stopping & Best Checkpoint */
function sim33EarlyStop(ctx: CanvasRenderingContext2D, W: number, _H: number, t: number, patience: number, noisy: boolean): void {
  const total = 44;
  const bestEpoch = 19;
  const stopEpoch = Math.min(total - 1, bestEpoch + patience);
  const cur = Math.min(stopEpoch, Math.floor((t * 6.5) % (stopEpoch + 8)));

  const px = (e: number) => 48 + (e / total) * (W - 96);
  const trainY = (e: number) => 250 - (0.06 + 0.92 * Math.exp(-e * 0.085)) * 185;
  const valY = (e: number) => {
    const jitter = noisy ? Math.sin(e * 2.9) * 0.045 : 0;
    const u = (e - bestEpoch) / 18;
    const base = 0.22 + u * u * 0.45 + jitter;
    return 250 - Math.min(1.02, base) * 185;
  };

  ctx.strokeStyle = C_BLUE;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  for (let e = 0; e <= cur; e += 1) {
    if (e === 0) ctx.moveTo(px(e), trainY(e));
    else ctx.lineTo(px(e), trainY(e));
  }
  ctx.stroke();

  ctx.strokeStyle = C_AMBER;
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  for (let e = 0; e <= cur; e += 1) {
    if (e === 0) ctx.moveTo(px(e), valY(e));
    else ctx.lineTo(px(e), valY(e));
  }
  ctx.stroke();

  // Golden Best Checkpoint Anchor!
  const bestSeen = Math.min(cur, bestEpoch);
  glowCircle(ctx, px(bestSeen), valY(bestSeen), 9, C_GREEN);
  ctx.fillStyle = C_GREEN;
  ctx.textAlign = 'center';
  ctx.font = '700 12px monospace';
  ctx.fillText(`★ BEST CKPT (Ep ${bestSeen})`, px(bestSeen), valY(bestSeen) - 22);

  if (cur >= stopEpoch) {
    ctx.strokeStyle = C_RED;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(px(stopEpoch), 36);
    ctx.lineTo(px(stopEpoch), 266);
    ctx.stroke();
    ctx.fillStyle = C_RED;
    ctx.fillText(`🛑 EARLY STOP! 回滚至 Ep ${bestEpoch}`, px(stopEpoch) - 48, 52);
  }

  const badCount = Math.max(0, cur - bestEpoch);
  ctx.fillStyle = C_TEXT;
  ctx.textAlign = 'left';
  ctx.fillText(`Patience 计数：${badCount} / ${patience}   (蓝=Train  橙=Val)`, 48, 286);
}

/* 3.4: Transfer Learning Freeze-Unfreeze Tower */
function sim34Freeze(ctx: CanvasRenderingContext2D, _W: number, _H: number, t: number, unfreeze: number, samples: number): void {
  const names = ['L1 边缘纹理', 'L2 局部几何', 'L3 部件轮廓', 'L4 物体部位', 'L5 语义特征', 'L6 分类输出头'];
  for (let i = 0; i < 6; i += 1) {
    const active = i >= 6 - unfreeze;
    const y = 242 - i * 38;
    const col = active ? C_AMBER : C_CYAN;
    drawPill(ctx, 48, y, 280, 30, 8, active ? 'rgba(242,166,59,0.2)' : 'rgba(56,226,240,0.12)', col);
    ctx.fillStyle = col;
    ctx.textAlign = 'left';
    ctx.font = '700 12px system-ui';
    ctx.fillText(`${active ? '🔥 训练更新' : '❄ 冻结锁定'} · ${names[i]}`, 64, y + 15);
    if (active) {
      glowCircle(ctx, 308, y + 15, 5 + Math.sin(t * 5 + i) * 1.5, C_AMBER);
    }
  }

  // Right Live Engineering Tradeoff Meters!
  drawPill(ctx, 368, 38, 360, 234, 12, 'rgba(10,18,32,0.9)', 'rgba(255,255,255,0.16)');
  const vram = Math.round(18 + unfreeze * 13.5);
  const adapt = Math.round(45 + unfreeze * 9);
  const overfitRisk = Math.min(98, Math.round((unfreeze * 18) * (1200 / Math.max(samples, 400))));
  const meters = [
    { label: '显存与计算开销', val: vram, col: C_CYAN },
    { label: '新领域适应上限', val: adapt, col: C_GREEN },
    { label: `小数据过拟合风险 (${samples} 样本)`, val: overfitRisk, col: overfitRisk > 65 ? C_RED : C_AMBER },
  ];
  meters.forEach((m, idx) => {
    const my = 76 + idx * 64;
    ctx.fillStyle = C_TEXT;
    ctx.font = '600 12px system-ui';
    ctx.fillText(`${m.label}: ${m.val}%`, 390, my);
    drawPill(ctx, 390, my + 12, 312, 14, 7, 'rgba(255,255,255,0.08)');
    drawPill(ctx, 390, my + 12, (312 * Math.min(100, m.val)) / 100, 14, 7, m.col);
  });
}

/* 3.5: LoRA Low-Rank Bypass Matrix */
function sim35Lora(ctx: CanvasRenderingContext2D, _W: number, _H: number, t: number, rank: number, merged: boolean): void {
  const d = 1024;
  const fullParams = d * d;
  const loraParams = 2 * d * rank;
  const pct = ((loraParams / fullParams) * 100).toFixed(2);

  // Giant Frozen Main Matrix W
  drawPill(ctx, 64, 58, 190, 190, 14, merged ? 'rgba(52,211,153,0.18)' : 'rgba(56,226,240,0.14)', merged ? C_GREEN : C_CYAN);
  ctx.fillStyle = merged ? C_GREEN : C_CYAN;
  ctx.textAlign = 'center';
  ctx.font = '700 15px monospace';
  ctx.fillText(merged ? 'W_merged = W + B·A' : '❄ 冰封主干 W', 159, 138);
  ctx.font = '600 12px monospace';
  ctx.fillStyle = C_TEXT;
  ctx.fillText(`${d} × ${d} (100% 参数)`, 159, 164);

  // Slender Glowing Bypass A (d x r) -> Bottleneck r -> B (r x d)
  const rWidth = Math.max(18, Math.min(72, 14 + rank * 1.8));
  if (!merged) {
    drawPill(ctx, 344, 58, rWidth, 84, 10, 'rgba(242,166,59,0.24)', C_AMBER);
    drawPill(ctx, 344, 164, rWidth, 84, 10, 'rgba(167,139,250,0.24)', C_VIOLET);
    ctx.fillStyle = C_AMBER;
    ctx.font = '700 12px monospace';
    ctx.fillText(`A`, 344 + rWidth / 2, 100);
    ctx.fillStyle = C_VIOLET;
    ctx.fillText(`B`, 344 + rWidth / 2, 206);

    // Animated signal sparks zipping through the narrow rank bottleneck!
    const u = (t * 0.9) % 1;
    glowCircle(ctx, 344 + rWidth / 2, 58 + u * 190, 6.5, C_AMBER);
  }

  // Right metrics card
  drawPill(ctx, 466, 54, 266, 198, 12, 'rgba(10,18,32,0.9)', 'rgba(167,139,250,0.4)');
  ctx.textAlign = 'left';
  ctx.fillStyle = C_VIOLET;
  ctx.font = '700 14px system-ui';
  ctx.fillText(`低秩旁路秩 r = ${rank}`, 486, 86);
  ctx.fillStyle = C_GREEN;
  ctx.font = '700 22px monospace';
  ctx.fillText(`仅训 ${pct}% 参数!`, 486, 128);
  ctx.fillStyle = C_TEXT;
  ctx.font = '500 12px system-ui';
  ctx.fillText(merged ? '✅ 已合并权重：推理零额外延迟！' : `主干 ${fullParams.toLocaleString()} vs LoRA ${loraParams.toLocaleString()}`, 486, 168);
  ctx.fillStyle = C_MUTED;
  ctx.fillText('显存占用暴降，且零灾难性遗忘', 486, 200);
}

/* 3.6: Multimodal CLIP Dual-Tower Alignment */
function sim36Clip(ctx: CanvasRenderingContext2D, _W: number, _H: number, t: number, prog: number, repel: boolean): void {
  const k = prog / 100;
  const pairs = [
    { img: '🐱图', txt: '小猫', col: C_CYAN, ang: 0.4 },
    { img: '🚀图', txt: '飞船', col: C_AMBER, ang: 1.95 },
    { img: '🌲图', txt: '松林', col: C_GREEN, ang: 3.5 },
    { img: '⚡图', txt: '闪电', col: C_VIOLET, ang: 5.05 },
  ];
  const cx = 195;
  const cy = 158;
  const R = 104;
  ctx.strokeStyle = 'rgba(56,226,240,0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, Math.PI * 2);
  ctx.stroke();

  pairs.forEach((p, i) => {
    const aImg = p.ang + Math.sin(t * 0.5 + i) * 0.05;
    const aTxt = p.ang + (1 - k) * (1.35 + i * 0.45);
    const ix = cx + Math.cos(aImg) * R;
    const iy = cy + Math.sin(aImg) * R;
    const tx = cx + Math.cos(aTxt) * (R * 0.72);
    const ty = cy + Math.sin(aTxt) * (R * 0.72);

    ctx.strokeStyle = p.col;
    ctx.lineWidth = 1.5 + k * 2.5;
    ctx.beginPath();
    ctx.moveTo(ix, iy);
    ctx.lineTo(tx, ty);
    ctx.stroke();

    glowCircle(ctx, ix, iy, 14, p.col, 0.9);
    drawPill(ctx, tx - 20, ty - 11, 40, 22, 6, 'rgba(12,20,36,0.95)', p.col);
    ctx.fillStyle = '#06101c';
    ctx.textAlign = 'center';
    ctx.font = '700 11px system-ui';
    ctx.fillText(p.img, ix, iy);
    ctx.fillStyle = p.col;
    ctx.fillText(p.txt, tx, ty);
  });

  if (repel) {
    ctx.strokeStyle = 'rgba(255,77,109,0.45)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(cx - 60, cy - 60);
    ctx.lineTo(cx + 60, cy + 60);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Right 4x4 Cosine Similarity Matrix!
  const mx = 420;
  const my = 62;
  const cell = 46;
  ctx.fillStyle = C_TEXT;
  ctx.textAlign = 'left';
  ctx.font = '700 12px system-ui';
  ctx.fillText('4×4 图文余弦相似度矩阵（对角线点亮！）', mx, 38);
  for (let r = 0; r < 4; r += 1) {
    for (let c = 0; c < 4; c += 1) {
      const diag = r === c;
      const sim = diag ? 0.15 + k * 0.82 : Math.max(0.02, 0.42 * (1 - k));
      drawPill(ctx, mx + c * cell, my + r * cell, cell - 5, cell - 5, 6, diag ? `rgba(52,211,153,${sim})` : `rgba(255,77,109,${sim * 0.5})`, 'rgba(255,255,255,0.14)');
      ctx.fillStyle = C_TEXT;
      ctx.textAlign = 'center';
      ctx.font = '700 11px monospace';
      ctx.fillText(sim.toFixed(2), mx + c * cell + 20, my + r * cell + 20);
    }
  }
}

/* 3.7: Continual Learning EWC vs Forgetting */
function sim37Continual(ctx: CanvasRenderingContext2D, _W: number, _H: number, _t: number, step: number, protect: boolean): void {
  const k = step / 100;
  // Left: 2D Parameter Space Safe Zones (Blue = Task A, Amber = Task B, Overlap = Sweet Spot!)
  ctx.fillStyle = 'rgba(91,140,255,0.18)';
  ctx.strokeStyle = C_BLUE;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(175, 155, 118, 62, -0.25, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = 'rgba(242,166,59,0.18)';
  ctx.strokeStyle = C_AMBER;
  ctx.beginPath();
  ctx.ellipse(275, 175, 115, 62, 0.35, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  const startX = 128;
  const startY = 148;
  const endX = protect ? 228 : 342;
  const endY = protect ? 168 : 196;
  const wx = startX + (endX - startX) * k;
  const wy = startY + (endY - startY) * k;

  if (protect) {
    ctx.strokeStyle = C_CYAN;
    ctx.lineWidth = 2.5;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.lineTo(wx, wy);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  glowCircle(ctx, wx, wy, 9, protect ? C_GREEN : C_RED);

  // Right: Task A & Task B live accuracy bars!
  drawPill(ctx, 434, 42, 298, 224, 12, 'rgba(10,18,32,0.9)', 'rgba(255,255,255,0.16)');
  const accA = protect ? Math.round(94 - k * 5) : Math.round(94 - k * 66);
  const accB = Math.round(18 + k * 74);

  const bar = (by: number, label: string, val: number, col: string) => {
    ctx.fillStyle = C_TEXT;
    ctx.textAlign = 'left';
    ctx.font = '700 13px system-ui';
    ctx.fillText(`${label}: ${val}%`, 456, by);
    drawPill(ctx, 456, by + 14, 250, 18, 8, 'rgba(255,255,255,0.08)');
    drawPill(ctx, 456, by + 14, (250 * val) / 100, 18, 8, col);
  };
  bar(84, '旧任务 A 保留率', accA, accA < 55 ? C_RED : C_BLUE);
  bar(162, '新任务 B 准确率', accB, C_AMBER);
  ctx.fillStyle = protect ? C_GREEN : C_RED;
  ctx.font = '700 12px system-ui';
  ctx.fillText(protect ? '✅ EWC 弹性锚把权重稳在双任务交集！' : '⚠ 灾难性遗忘：旧技能暴跌至 28%！', 456, 238);
}

/* 3.8: Live Training Debugger & 8-Sample Overfit Probe */
function sim38Debug(ctx: CanvasRenderingContext2D, _W: number, _H: number, t: number, modeRaw: number, probe: boolean): void {
  const mode = Math.round(modeRaw);
  const titles = ['示例 · 稳定下降', '示例 · 数值中断', '示例 · 损失停滞', '示例 · 标签错位'];
  drawPill(ctx, 22, 24, 448, 260, 12, 'rgba(10,18,32,0.92)', mode === 1 ? C_GREEN : C_RED);
  ctx.fillStyle = mode === 1 ? C_GREEN : C_RED;
  ctx.textAlign = 'left';
  ctx.font = '700 13px system-ui';
  ctx.fillText(titles[mode - 1], 38, 48);

  ctx.strokeStyle = mode === 1 ? C_CYAN : mode === 2 ? C_RED : mode === 3 ? C_BLUE : C_AMBER;
  ctx.lineWidth = 3;
  ctx.beginPath();
  for (let i = 0; i < 40; i += 1) {
    const x = 42 + (i / 39) * 404;
    let loss = 0.8;
    if (mode === 1) loss = 0.1 + 0.85 * Math.exp(-i * 0.09);
    if (mode === 2) loss = i < 16 ? 0.65 + Math.pow(i / 14, 3) * 0.7 : 99;
    if (mode === 3) loss = 0.82 - i * 0.001 + Math.sin(i) * 0.01;
    if (mode === 4) loss = 0.72 + Math.sin(i * 1.7 + t * 2) * 0.14;
    if (loss > 5) break;
    const y = 256 - Math.min(1.1, loss) * 165;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Right: 8-Sample Sanity Overfit Probe
  drawPill(ctx, 488, 24, 250, 260, 12, 'rgba(10,18,32,0.92)', probe ? C_CYAN : 'rgba(255,255,255,0.16)');
  ctx.fillStyle = C_CYAN;
  ctx.fillText('固定 8 样本拟合示例', 504, 50);
  if (probe) {
    const pass = mode === 1 || mode === 2;
    const loss8 = pass ? 0.004 : mode === 3 ? 0.79 : 0.68;
    ctx.fillStyle = pass ? C_GREEN : C_RED;
    ctx.font = '700 22px monospace';
    ctx.fillText(`Loss = ${loss8.toFixed(3)}`, 504, 114);
    ctx.font = '600 12px system-ui';
    ctx.fillText(pass ? '这批样本的损失已经降低。' : '这批样本尚未拟合。', 504, 166);
    ctx.fillText(pass ? '继续验证完整训练。' : '核对标签、梯度与学习率。', 504, 190);
  } else {
    ctx.fillStyle = C_MUTED;
    ctx.font = '500 12px system-ui';
    ctx.fillText('运行固定小批拟合示例', 504, 130);
    ctx.fillText('观察更新能否降低训练损失', 504, 154);
  }
}

/* 3.9: Scientific Ablation Study Scoreboard */
function sim39Ablation(ctx: CanvasRenderingContext2D, _W: number, _H: number, _t: number, activeCount: number, showSeeds: boolean): void {
  const colors = ['#64748b', C_BLUE, C_CYAN, C_AMBER, C_GREEN];
  ctx.fillStyle = C_MUTED;
  ctx.font = '500 12px system-ui';
  ctx.textAlign = 'left';
  ctx.fillText(showSeeds ? '验证准确率示例 · 3 个配对种子 · 均值 ± 样本标准差（百分点）' : '验证准确率示例', 26, 25);

  ABLATION_EXAMPLES.forEach((run, i) => {
    const on = i <= activeCount;
    const y = 42 + i * 50;
    ctx.fillStyle = on ? C_TEXT : C_MUTED;
    ctx.textAlign = 'left';
    ctx.font = '600 12.5px system-ui';
    ctx.fillText(`${i}. ${run.name}`, 26, y + 14);

    const maxW = 420;
    const barW = on ? ((run.mean - 65) / 30) * maxW : 0;
    drawPill(ctx, 212, y + 2, maxW, 24, 7, 'rgba(255,255,255,0.06)');
    if (on) {
      drawPill(ctx, 212, y + 2, barW, 24, 7, colors[i]);
      if (showSeeds) {
        const ex = 212 + barW;
        const span = run.standardDeviation * 14;
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(ex - span, y + 14);
        ctx.lineTo(ex + span, y + 14);
        ctx.moveTo(ex - span, y + 8);
        ctx.lineTo(ex - span, y + 20);
        ctx.moveTo(ex + span, y + 8);
        ctx.lineTo(ex + span, y + 20);
        ctx.stroke();
      }
      ctx.fillStyle = C_TEXT;
      ctx.font = '700 13px monospace';
      ctx.fillText(`${run.mean.toFixed(1)}%${showSeeds ? ` ±${run.standardDeviation.toFixed(1)}` : ''}`, 644, y + 14);
    }
  });
}
