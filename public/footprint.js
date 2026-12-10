// 建筑外轮廓提取：public/footprint.js
//
// 目的：从户型截图里自动读出「房子的外形」——方正还是缺角、缺哪一角、是不是长条。
// 这些信息不在四个判定点里，却决定了总评该说什么。
//
// 做法刻意避开精确分房间（那一步在真实截图上不可靠）：
//   1. 取图边条带的中位色当"纸面背景"，与背景差异大的算"建筑像素"；
//   2. 取面积最大的连通域当房子本体（页眉文字、水印、指北针都被自动滤掉）；
//   3. 在它的外接框上切 3×3，外圈八格填充率过低即判缺角。
//
// 提取失败时返回 { ok: false }，调用方应当"跳过不谈"，而不是硬给结论。

const CORNER_CELLS = [
  ["NW", 0, 0], ["N", 1, 0], ["NE", 2, 0],
  ["W", 0, 1], ["E", 2, 1],
  ["SW", 0, 2], ["S", 1, 2], ["SE", 2, 2]
];

const DELTA_LUMA = 26; // 与背景的亮度差超过此值算建筑
const MIN_FILL = 0.15; // 3×3 外圈格填充率低于此值算缺角

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
}

/** 取图边条带的中位色（当作"纸"）。 */
function backgroundSample(data, w, h, step) {
  const band = Math.max(2, Math.floor(Math.min(w, h) * 0.04));
  const rs = [];
  const gs = [];
  const bs = [];
  const push = (x, y) => {
    const o = (y * w + x) * 4;
    rs.push(data[o]);
    gs.push(data[o + 1]);
    bs.push(data[o + 2]);
  };
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < band; x += step) push(x, y);
    for (let x = w - band; x < w; x += step) push(x, y);
  }
  for (let x = 0; x < w; x += step) {
    for (let y = 0; y < band; y += step) push(x, y);
    for (let y = h - band; y < h; y += step) push(x, y);
  }
  return { r: median(rs), g: median(gs), b: median(bs) };
}

/** 最大连通域（8 邻域）外接框与填充率。 */
export function analyzeFootprint(image, options = {}) {
  const { data, width: w, height: h } = image;
  if (!data || !w || !h) return { ok: false, reason: "没有图像" };

  const step = Math.max(1, Math.floor(Math.max(w, h) / (options.target || 220)));
  const gw = Math.max(4, Math.floor(w / step));
  const gh = Math.max(4, Math.floor(h / step));
  const bg = backgroundSample(data, w, h, step);

  // 二值：建筑像素 = 与背景亮度差超过阈值
  const mask = new Uint8Array(gw * gh);
  for (let y = 0; y < gh; y += 1) {
    for (let x = 0; x < gw; x += 1) {
      const o = ((y * step) * w + (x * step)) * 4;
      const luma = 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
      const bgLuma = 0.299 * bg.r + 0.587 * bg.g + 0.114 * bg.b;
      if (Math.abs(luma - bgLuma) > DELTA_LUMA) mask[y * gw + x] = 1;
    }
  }

  // 最大连通域
  const labels = new Int32Array(gw * gh);
  const stack = new Int32Array(gw * gh);
  let bestId = 0;
  let bestSize = 0;
  let next = 0;
  const bounds = [];
  for (let start = 0; start < gw * gh; start += 1) {
    if (!mask[start] || labels[start]) continue;
    next += 1;
    let top = 0;
    stack[top++] = start;
    labels[start] = next;
    let size = 0;
    let minX = gw;
    let minY = gh;
    let maxX = 0;
    let maxY = 0;
    while (top > 0) {
      const idx = stack[--top];
      size += 1;
      const px = idx % gw;
      const py = (idx - px) / gw;
      if (px < minX) minX = px;
      if (py < minY) minY = py;
      if (px > maxX) maxX = px;
      if (py > maxY) maxY = py;
      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = py + dy;
        if (ny < 0 || ny >= gh) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = px + dx;
          if (nx < 0 || nx >= gw) continue;
          const nIdx = ny * gw + nx;
          if (!mask[nIdx] || labels[nIdx]) continue;
          labels[nIdx] = next;
          stack[top++] = nIdx;
        }
      }
    }
    bounds.push({ minX, minY, maxX, maxY });
    if (size > bestSize) {
      bestSize = size;
      bestId = next;
    }
  }

  if (bestId === 0) return { ok: false, reason: "未找到建筑主体" };
  const box = bounds[bestId - 1];
  const boxW = box.maxX - box.minX + 1;
  const boxH = box.maxY - box.minY + 1;
  const boxArea = boxW * boxH;

  // 质量门：主体要占图幅一定比例，也不能糊满全图
  const coverage = bestSize / (gw * gh);
  if (boxArea < (gw * gh) * 0.12) return { ok: false, reason: "建筑主体过小" };
  if (coverage > 0.95 || coverage < 0.05) return { ok: false, reason: "轮廓不清晰" };

  // 3×3 填充率
  const cellW = boxW / 3;
  const cellH = boxH / 3;
  const fills = [];
  const missingCorners = [];
  for (const [key, gx, gy] of CORNER_CELLS) {
    const x0 = box.minX + gx * cellW;
    const y0 = box.minY + gy * cellH;
    const x1 = x0 + cellW;
    const y1 = y0 + cellH;
    let hit = 0;
    let total = 0;
    for (let y = Math.floor(y0); y < Math.min(gh, Math.ceil(y1)); y += 1) {
      for (let x = Math.floor(x0); x < Math.min(gw, Math.ceil(x1)); x += 1) {
        total += 1;
        if (labels[y * gw + x] === bestId) hit += 1;
      }
    }
    const fill = total > 0 ? hit / total : 0;
    fills.push({ key, fill });
    if (fill < MIN_FILL) missingCorners.push(key);
  }

  const aspect = boxW / boxH;
  let shape = "square";
  if (aspect > 1.9 || aspect < 1 / 1.9) shape = "long";
  else if (missingCorners.length > 0) shape = "notched";

  return {
    ok: true,
    // 供方位换算使用：把网格坐标还原到原图坐标
    center: {
      x: ((box.minX + box.maxX + 1) / 2) * step,
      y: ((box.minY + box.maxY + 1) / 2) * step
    },
    bbox: {
      x: box.minX * step,
      y: box.minY * step,
      w: boxW * step,
      h: boxH * step
    },
    aspect: Math.round(aspect * 100) / 100,
    shape,
    fills,
    missingCorners
  };
}
