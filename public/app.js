// 我看我家 · KnowMyHouse
//
// 极简闭环：上传户型图 → 校准北向 → 手动点判定点 → 填常住者 → 出讲评。
// 全部在本机完成：footprint.js 提取建筑轮廓，bagua.js 做命卦与形煞推算，script.js 生成讲评。
// 没有图像识别、没有联网请求，数据只存本机。

import {
  analyzeFengShui,
  directionLabel,
  favorableDirections,
  lifeGua,
  markerDirection,
  markerMountainInfo,
  mountainFacing,
  degreeToMountain,
  boundaryNote,
  angleBetweenDirections,
  pickTone,
  scoreHouse,
  starMap,
  wealthDirection
} from "./bagua.js";
import { narrate } from "./script.js";
import { analyzeFootprint } from "./footprint.js";

const WORK_MAX_SIDE = 1400;
const STORAGE_KEY = "knowmyhouse-v1";

// 判定点由客户在图上点选；盘心来自建筑外轮廓分析

const DIRECTION_ALL = [
  ["N", "北"], ["NE", "东北"], ["E", "东"], ["SE", "东南"],
  ["S", "南"], ["SW", "西南"], ["W", "西"], ["NW", "西北"]
];

const MOUNTAINS = ["子", "癸", "丑", "艮", "寅", "甲", "卯", "乙", "辰", "巽", "巳", "丙", "午", "丁", "未", "坤", "申", "庚", "酉", "辛", "戌", "乾", "亥", "壬"];

const $ = (id) => document.getElementById(id);
const esc = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (char) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]
  );

const canvas = $("canvas");
const ctx = canvas.getContext("2d");
const stage = $("stage");

const state = {
  image: null,
  workW: 0,
  workH: 0,
  points: [],
  people: [],
  northAngle: 0,
  mirrored: false,
  showCompass: true,
  tone: "measured",
  result: null,
  picks: { stove: null, bath: null, bedRoom: null, mainDoor: null, sink: null, laundry: null, sofa: null, dining: null },
  structural: { bathDoorFacesBed: false, bedroomDoorFacesMainDoor: false, sofaNoBack: false, sharpCornerVisible: false },
  bedroomAssign: { secondary1: "", secondary2: "" },
  bedHead: "",
  footprint: null,
  activeSlot: "",
  pickHistory: [],
  storyEdits: {},
  css: { w: 0, h: 0 }
};

/* ---------------- 持久化（只存人、朝向、口径） ---------------- */

function savePrefs() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        people: state.people,
        northAngle: state.northAngle,
        tone: state.tone,
        showCompass: state.showCompass
      })
    );
  } catch {
    /* 存储满或隐私模式：忽略 */
  }
}

function loadPrefs() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    const saved = JSON.parse(raw);
    if (Array.isArray(saved.people)) state.people = saved.people;
    if (Number.isFinite(saved.northAngle)) state.northAngle = saved.northAngle;
    if (saved.tone === "traditional" || saved.tone === "measured") state.tone = saved.tone;
    if (typeof saved.showCompass === "boolean") state.showCompass = saved.showCompass;
  } catch {
    /* 忽略损坏的存档 */
  }
}

/* ---------------- 图像：读取与降采样 ---------------- */

function boxDownscale(image, maxSide) {
  const scale = Math.min(1, maxSide / Math.max(image.width, image.height));
  const w = Math.max(1, Math.round(image.width * scale));
  const h = Math.max(1, Math.round(image.height * scale));
  const off = document.createElement("canvas");
  off.width = w;
  off.height = h;
  const c = off.getContext("2d");
  c.drawImage(image, 0, 0, w, h);
  return c.getImageData(0, 0, w, h);
}

function loadImageFile(file) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith("image/")) {
      reject(new Error("请选择图片文件"));
      return;
    }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("图片解码失败"));
    };
    img.src = url;
  });
}

/* ---------------- 载入户型图 ---------------- */

function applyImage(image) {
  state.image = image;
  $("dropHint").classList.add("hidden");
  $("status").textContent = `${image.naturalWidth}×${image.naturalHeight}`;

  const work = boxDownscale(image, WORK_MAX_SIDE);
  state.workW = work.width;
  state.workH = work.height;
  state.points = [];
  state.picks = { stove: null, bath: null, bedRoom: null, mainDoor: null, sink: null, laundry: null, sofa: null, dining: null };
  state.structural = { bathDoorFacesBed: false, bedroomDoorFacesMainDoor: false, sofaNoBack: false, sharpCornerVisible: false };
  state.bedroomAssign = { secondary1: "", secondary2: "" };
  state.bedHead = "";
  state.activeSlot = "";

  // 建筑外轮廓：盘心 / 方正 / 缺角（纯 JS，零依赖）
  try {
    state.footprint = analyzeFootprint(work);
  } catch {
    state.footprint = null;
  }

  draw();
  analyzeAndRender();
}

/* ---------------- 方位换算（镜像感知） ---------------- */

function viewX(x) {
  return state.mirrored ? state.workW - x : x;
}

function planCenter() {
  // 优先用建筑外轮廓的中心；轮廓提取失败时退回画布中心
  if (state.footprint && state.footprint.ok) return state.footprint.center;
  return { x: state.workW / 2, y: state.workH / 2 };
}

const SLOT_DEFS = [
  { key: "stove", label: "灶位" },
  { key: "bath", label: "卫生间" },
  { key: "bedRoom", label: "主卧" },
  { key: "mainDoor", label: "入户门" },
  { key: "sink", label: "水盆", optional: true },
  { key: "laundry", label: "洗衣机", optional: true },
  { key: "sofa", label: "沙发", optional: true },
  { key: "dining", label: "餐桌", optional: true }
];

/* ---------------- 绘制 ---------------- */

function fitCanvas() {
  // 画布 CSS 尺寸由 JS 全权决定（宽高都做 contain 收敛，保持位图等比），
  // CSS 侧不能有 max-height/width 覆盖，否则显示盒子与位图比例不一致，点击映射会错位。
  const frameW = Math.max(240, stage.clientWidth - 2);
  const frameH = Math.max(240, window.innerHeight - 232);
  let cssW = Math.min(frameW, 1080);
  let cssH = (cssW * state.workH) / state.workW;
  if (cssH > frameH) {
    cssH = frameH;
    cssW = (cssH * state.workW) / state.workH;
  }
  cssW = Math.round(cssW);
  cssH = Math.round(cssH);
  const dpr = window.devicePixelRatio || 1;
  if (state.css.w !== cssW || state.css.h !== cssH || state.css.dpr !== dpr) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    state.css = { w: cssW, h: cssH, dpr };
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { w: cssW, h: cssH, dpr };
}

function northTextOf(angle) {
  const m = degreeToMountain(angle);
  return angle === 0
    ? `北 = 图纸上方 · ${mountainFacing(m.name)}`
    : `北偏东 ${Math.round(angle)}° · ${mountainFacing(m.name)}`;
}

/** 变更标注前存一步快照，供「撤销」回退。 */
function pushHistory() {
  state.pickHistory.push({
    picks: JSON.parse(JSON.stringify(state.picks)),
    northAngle: state.northAngle
  });
  if (state.pickHistory.length > 30) state.pickHistory.shift();
}

function draw() {
  if (!state.image) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    return;
  }
  const { w: cw, h: ch } = fitCanvas();
  const k = cw / state.workW;

  ctx.clearRect(0, 0, cw, ch);

  // 底图（镜像时整图翻转）
  ctx.save();
  if (state.mirrored) {
    ctx.translate(cw, 0);
    ctx.scale(-1, 1);
  }
  ctx.drawImage(state.image, 0, 0, cw, ch);
  ctx.restore();

  // 判定点图钉：客户点的位置 + 自动算出的方位
  for (const slot of SLOT_DEFS) {
    const pick = state.picks[slot.key];
    if (!pick) continue;
    const x = viewX(pick.x) * k;
    const y = pick.y * k;
    const info = markerMountainInfo({ x: viewX(pick.x), y: pick.y }, planCenter(), state.northAngle);

    ctx.beginPath();
    ctx.arc(x, y, 5, 0, Math.PI * 2);
    ctx.fillStyle = "#c2410c";
    ctx.fill();
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const text = `${slot.label}·${info.mountain.name}`;
    ctx.font = "600 12px 'Microsoft YaHei', sans-serif";
    const textWidth = ctx.measureText(text).width;
    const boxX = x + 9;
    const boxY = y - 18;
    ctx.fillStyle = "rgba(255,255,255,0.94)";
    ctx.fillRect(boxX, boxY, textWidth + 10, 17);
    ctx.strokeStyle = "rgba(194,65,12,0.35)";
    ctx.lineWidth = 1;
    ctx.strokeRect(boxX, boxY, textWidth + 10, 17);
    ctx.fillStyle = "#8a3410";
    ctx.textAlign = "left";
    ctx.fillText(text, boxX + 5, boxY + 12.5);
  }

  // 正在等待点选时给个提示
  if (state.activeSlot) {
    const slot = SLOT_DEFS.find((item) => item.key === state.activeSlot);
    ctx.fillStyle = "rgba(194,65,12,0.92)";
    ctx.fillRect(10, 10, 200, 24);
    ctx.fillStyle = "#fff";
    ctx.font = "12px 'Microsoft YaHei', sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(`点图上「${slot.label}」的位置`, 18, 26);
  }

  if (state.showCompass) drawCompass(k);

  ctx.textAlign = "left";
}

function drawCompass(k) {
  const center = planCenter();
  const cx = center.x * k;
  const cy = center.y * k;
  const radius = Math.min(state.workW, state.workH) * 0.44 * k;
  if (radius < 40) return;
  const rotation = (state.northAngle * Math.PI) / 180;
  const toXY = (deg, r) => {
    const a = (deg * Math.PI) / 180 + rotation - Math.PI / 2;
    return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  };

  // 盘面
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255,255,255,0.18)";
  ctx.fill();
  ctx.strokeStyle = "rgba(15,110,86,0.55)";
  ctx.lineWidth = 1.2;
  ctx.stroke();
  for (const ratio of [0.62, 0.76]) {
    ctx.beginPath();
    ctx.arc(cx, cy, radius * ratio, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(15,110,86,0.28)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // 二十四山
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let i = 0; i < 24; i += 1) {
    const angle = i * 15;
    const major = i % 3 === 0;
    const [ix, iy] = toXY(angle, radius * 0.76);
    const [ox, oy] = toXY(angle, radius * (major ? 1 : 0.94));
    ctx.beginPath();
    ctx.moveTo(ix, iy);
    ctx.lineTo(ox, oy);
    ctx.strokeStyle = major ? "rgba(15,110,86,0.6)" : "rgba(15,110,86,0.25)";
    ctx.lineWidth = major ? 1.2 : 0.8;
    ctx.stroke();

    const [lx, ly] = toXY(angle, radius * 0.86);
    ctx.font = major ? "600 11px 'Microsoft YaHei', sans-serif" : "10px 'Microsoft YaHei', sans-serif";
    ctx.fillStyle = major ? "rgba(8,80,65,0.92)" : "rgba(80,96,92,0.6)";
    ctx.fillText(MOUNTAINS[i], lx, ly);
  }

  // 北向
  const [nx, ny] = toXY(0, radius * 1.04);
  const [tx, ty] = toXY(0, radius * 1.13);
  ctx.beginPath();
  ctx.moveTo(nx, ny);
  ctx.lineTo(tx, ty);
  ctx.strokeStyle = "#b4004e";
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.font = "600 12px Inter, sans-serif";
  ctx.fillStyle = "#b4004e";
  ctx.fillText("N", tx, ty - 10);

  // 盘心
  ctx.beginPath();
  ctx.arc(cx, cy, 3, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(15,110,86,0.85)";
  ctx.fill();

  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
}

/* ---------------- 分析 ---------------- */

function buildFacts() {
  // 缺角优先用建筑轮廓；轮廓提取失败就跳过，不评价户型形状
  const facts = {
    missingCorners: state.footprint && state.footprint.ok ? state.footprint.missingCorners : []
  };
  const points = [];
  const picks = {};

  for (const slot of SLOT_DEFS) {
    const pick = state.picks[slot.key];
    if (!pick) continue;
    const info = markerMountainInfo(
      { x: viewX(pick.x), y: pick.y },
      planCenter(),
      state.northAngle
    );
    const direction = info.mountain.direction;
    facts[slot.key] = direction;
    if (slot.key === "stove") facts.kitchen = direction;
    picks[slot.key] = { ...pick, direction };
    points.push({
      type: slot.key,
      label: slot.label,
      direction,
      mountain: info.mountain.name,
      edge: info.edge,
      pick
    });
  }

  // 头顶朝哪：人躺下时头顶指的方向（枕头在东就是"东"），与"床在哪儿"分开
  if (state.bedHead) {
    facts.bedHead = state.bedHead;
  }

  // 灶与水盆相冲：正对（方位夹角 150°–210°）或两者贴得过近
  if (picks.stove && picks.sink) {
    const spread = angleBetweenDirections(picks.stove.direction, picks.sink.direction);
    const close = Math.hypot(picks.stove.x - picks.sink.x, picks.stove.y - picks.sink.y) < state.workW * 0.08;
    if (close || (spread >= 150 && spread <= 210)) facts.stoveWaterConflict = true;
  }

  // 结构事实：坐标推不出来的三条，由客户勾选
  const struct = state.structural || {};
  if (struct.bathDoorFacesBed) facts.bathDoorFacesBed = true;
  if (struct.bedroomDoorFacesMainDoor) facts.bedroomDoorFacesMainDoor = true;
  if (struct.sofaNoBack) facts.sofaNoBack = true;
  if (struct.sharpCornerVisible) facts.sharpCornerVisible = true;

  // 次卧归属：谁住哪间，用于定向建议
  if (state.bedroomAssign) {
    facts.bedroomAssign = { ...state.bedroomAssign };
  }

  state.points = points;
  return facts;
}

/**
 * 判定点：四个槽位，选项是「编号 · 方位 · 面积占比」这样的房间列表。
 * 客户只需要认出哪一间是厨房，不需要判断"厨房在西"。
 */
function renderSlots() {
  const box = $("slots");
  const manual = $("manualSlots");
  const tips = $("slotsTips");
  const hasImage = Boolean(state.image);
  const people = (state.people || []).filter((p) => p.birthYear);

  const directionOfSlot = (slot) => {
    const pick = state.picks[slot.key];
    if (!pick) return "";
    return markerMountainInfo({ x: viewX(pick.x), y: pick.y }, planCenter(), state.northAngle);
  };

  const bedRow = `<label class="slot">
      <span class="slot-label">主卧头顶朝哪</span>
      <select id="bedHeadSelect">
        <option value="">未指定</option>
        ${DIRECTION_ALL.map(
          ([key, label]) => `<option value="${key}"${state.bedHead === key ? " selected" : ""}>${label}</option>`
        ).join("")}
      </select>
      <span class="slot-dir">${state.bedHead ? esc(directionLabel(state.bedHead)) : "—"}</span>
    </label>`;

  box.innerHTML =
    SLOT_DEFS.map((slot) => {
      const info = directionOfSlot(slot);
      const active = state.activeSlot === slot.key;
      const state_ = !hasImage
        ? "先上传图"
        : active
          ? "点图上位置…"
          : info
            ? `${info.mountain.name}山${info.edge ? "·交界" : ""}`
            : "未指定";
      return `<button class="slot-btn${active ? " active" : ""}${info ? " filled" : ""}" data-slot="${slot.key}" type="button">
        <span class="slot-name">${slot.label}${slot.optional ? "（可选）" : ""}</span>
        <span class="slot-value">${esc(state_)}</span>
      </button>`;
    }).join("") + bedRow;

  $("bedHeadSelect")?.addEventListener("change", (event) => {
    state.bedHead = event.target.value;
    analyzeAndRender();
  });

  // 结构事实勾选 + 次卧归属
  const structHtml = `<div class="struct-block">
    <div class="struct-title">补充判断（勾了才会分析）</div>
    <label class="struct-check"><input type="checkbox" data-struct="bathDoorFacesBed"${state.structural.bathDoorFacesBed ? " checked" : ""} /> 厕所门正对床</label>
    <label class="struct-check"><input type="checkbox" data-struct="bedroomDoorFacesMainDoor"${state.structural.bedroomDoorFacesMainDoor ? " checked" : ""} /> 主卧门正对大门</label>
    <label class="struct-check"><input type="checkbox" data-struct="sofaNoBack"${state.structural.sofaNoBack ? " checked" : ""} /> 沙发背后无靠</label>
    <label class="struct-check"><input type="checkbox" data-struct="sharpCornerVisible"${state.structural.sharpCornerVisible ? " checked" : ""} /> 阳台或窗外可见楼栋尖角</label>
    <div class="struct-title" style="margin-top:8px">次卧归属（选了才会说）</div>
    <label class="struct-row"><span>次卧1给谁</span>
      <select data-assign="secondary1">
        <option value="">未指定</option>
        ${people.map((p) => `<option value="${esc(p.name)}"${state.bedroomAssign.secondary1 === p.name ? " selected" : ""}>${esc(p.name)}</option>`).join("")}
      </select>
    </label>
    <label class="struct-row"><span>次卧2给谁</span>
      <select data-assign="secondary2">
        <option value="">未指定</option>
        ${people.map((p) => `<option value="${esc(p.name)}"${state.bedroomAssign.secondary2 === p.name ? " selected" : ""}>${esc(p.name)}</option>`).join("")}
      </select>
    </label>
  </div>`;

  box.innerHTML += structHtml;

  for (const input of box.querySelectorAll("[data-struct]")) {
    input.addEventListener("change", () => {
      state.structural[input.dataset.struct] = input.checked;
      analyzeAndRender();
    });
  }
  for (const select of box.querySelectorAll("[data-assign]")) {
    select.addEventListener("change", () => {
      state.bedroomAssign[select.dataset.assign] = select.value;
      analyzeAndRender();
    });
  }

  for (const button of box.querySelectorAll(".slot-btn")) {
    button.addEventListener("click", () => {
      if (!hasImage) {
        tips.textContent = "先上传一张户型图，再点位置。";
        return;
      }
      const key = button.dataset.slot;
      // 再点一次同一个格子 = 取消选择
      state.activeSlot = state.activeSlot === key ? "" : key;
      renderSlots();
      updateTips();
    });
  }

  // 手动兜底：四个方位下拉
  manual.innerHTML = SLOT_DEFS.map((slot) => {
    const info = directionOfSlot(slot);
    return `<label class="manual-row">
      <span>${slot.label}</span>
      <select data-slot="${slot.key}">
        <option value="">未指定</option>
        ${DIRECTION_ALL.map(
          ([key, label]) =>
            `<option value="${key}"${info && info.mountain.direction === key ? " selected" : ""}>${label}</option>`
        ).join("")}
      </select>
    </label>`;
  }).join("");

  for (const select of manual.querySelectorAll("select")) {
    select.addEventListener("change", () => {
      const key = select.dataset.slot;
      pushHistory();
      if (select.value === "") {
        state.picks[key] = null;
      } else {
        // 手动选方位时，按该方位在盘面半径处放一个点，后续画针与判定都走同一条路径
        const radius = state.workW * 0.32;
        const angle = (DIRECTION_ALL.findIndex(([k]) => k === select.value) * 45 * Math.PI) / 180;
        const center = planCenter();
        const rotation = (state.northAngle * Math.PI) / 180;
        const a = angle + rotation - Math.PI / 2;
        state.picks[key] = {
          x: center.x + Math.cos(a) * radius,
          y: center.y + Math.sin(a) * radius
        };
      }
      analyzeAndRender();
    });
  }

  updateTips();
}

function updateTips() {
  const tips = $("slotsTips");
  if (!state.image) {
    tips.textContent = "上传户型图后，点一个格子，再到图上点一下灶台/卫生间/主卧/入户门的位置。";
    return;
  }
  if (state.activeSlot) {
    const slot = SLOT_DEFS.find((item) => item.key === state.activeSlot);
    tips.textContent = `现在点图上「${slot.label}」的位置——点哪儿都行，方位会自动算出来。`;
    return;
  }
  const filled = SLOT_DEFS.filter((slot) => state.picks[slot.key]).length;
  tips.textContent = filled === 0
    ? "依次点四个格子再点图上的位置，就能生成完整分析。"
    : `已指定 ${filled} 处。继续点剩下的格子，或直接看图上的结果。`;
}



function analyzeAndRender(notice) {
  const people = (state.people || []).filter((person) => person.birthYear);
  const facts = buildFacts();
  state.storyEdits = {}; // 标注变了 → 讲评重新生成，丢弃旧的手改
  const result = analyzeFengShui({ people, facts });

  const score = scoreHouse({
    issues: result.issues,
    people: result.people,
    pointsCount: state.points.length
  });

  state.result = result;
  state.score = score;
  state.wealth = wealthDirection(facts);

  renderSlots();
  renderResult(notice);
  draw();
}

function renderResult(notice) {
  const box = $("result");
  const { points } = state;
  const result = state.result;

  if (!result) {
    box.innerHTML = `<div class="empty-text">还没有可分析的内容。<br />上传一张户型图，先点几个判定点。</div>`;
    return;
  }

  const score = state.score;

  // 主文：照大师的口吻讲一遍，文案口径跟随「克制 / 师父口吻」切换
  const story = narrate({
    people: result.people,
    points,
    issues: result.issues,
    score,
    wealth: state.wealth,
    footprint: state.footprint,
    bedHead: state.bedHead,
    bedroomAssign: state.bedroomAssign,
    tone: state.tone
  });

  const storyHtml = story.blocks
    .map(
      (block, bi) => `<div class="part">
        ${block.title ? `<div class="part-title">${esc(block.title)}</div>` : ""}
        ${block.lines
          .map((line, li) => {
            const key = `${bi}.${li}`;
            const text = state.storyEdits[key] ?? line.text;
            return `<p class="say ${line.tone}" contenteditable="true" data-story-key="${key}">${esc(text)}</p>`;
          })
          .join("")}
      </div>`
    )
    .join("");

  const emptyGuide =
    points.length === 0
      ? `<div class="empty-text">先点上面几个格子，再在图上点一下位置，这里就会有结论。</div>`
      : "";

  /* 依据（专业版）：星名与形煞明细在这里，默认收起 */
  const starTable = result.people
    .map(
      (person) => `<div class="pro-row">
        <div class="pro-name">${esc(person.name)} · ${person.trigram}命 · ${person.groupLabel}</div>
        <div class="pro-stars">${starMap(person.trigram)
          .map(
            (item) =>
              `<span class="star ${item.kind === "auspicious" ? "good" : "bad"}">${item.label} ${item.star}</span>`
          )
          .join("")}</div>
      </div>`
    )
    .join("");

  const issueDetail = result.issues.length
    ? result.issues
        .map(
          (issue) => `<div class="issue">
            <div class="issue-title">${esc(issue.title)}${
              issue.affected.length ? ` · ${esc(issue.affected.join("、"))}` : ""
            }</div>
            <div class="issue-reason">${esc(pickTone(issue.reason, state.tone))}</div>
            ${issue.remedies
              .map(
                (remedy) =>
                  `<div class="remedy"><b>${remedy.tier === "best" ? "最优解" : "备选"}</b>：${esc(remedy.text)}</div>`
              )
              .join("")}
          </div>`
        )
        .join("")
    : `<p class="say muted">没有触发可自动判定的形煞。</p>`;

  box.innerHTML = `
    ${notice ? `<p class="say muted">${esc(notice)}</p>` : ""}
    ${emptyGuide}
    ${storyHtml}
    <p class="closing">${esc(story.footer)}</p>
    <div class="story-actions">
      <button class="btn-ghost small" id="copyStoryBtn" type="button">复制讲评</button>
      <button class="btn-ghost small" id="exportStoryBtn" type="button">导出 .md</button>
      <span class="story-hint">文字可直接点开修改</span>
    </div>
    <details class="pro">
      <summary>依据（专业版）</summary>
      ${score ? `<p class="say muted">评分 ${score.score}：${esc(score.notes.join("　") || "无扣分项")}</p>` : ""}
      ${starTable}
      ${issueDetail}
    </details>
  `;

  for (const el of box.querySelectorAll("[data-story-key]")) {
    el.addEventListener("input", () => {
      state.storyEdits[el.dataset.storyKey] = el.textContent;
    });
  }

  const storyPlainText = () =>
    story.blocks
      .map((block, bi) => {
        const head = block.title ? `【${block.title}】\n` : "";
        const lines = block.lines
          .map((line, li) => state.storyEdits[`${bi}.${li}`] ?? line.text)
          .join("\n");
        return head + lines;
      })
      .concat(story.footer)
      .join("\n\n");

  $("copyStoryBtn")?.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(storyPlainText());
      $("copyStoryBtn").textContent = "已复制";
    } catch {
      $("copyStoryBtn").textContent = "复制失败";
    }
    setTimeout(() => {
      const btn = $("copyStoryBtn");
      if (btn) btn.textContent = "复制讲评";
    }, 1500);
  });

  $("exportStoryBtn")?.addEventListener("click", () => {
    const lines = story.blocks.map((block, bi) => {
      const head = block.title ? `## ${block.title}\n\n` : "";
      const body = block.lines
        .map((line, li) => state.storyEdits[`${bi}.${li}`] ?? line.text)
        .join("\n\n");
      return head + body;
    });
    const md = `# 我看我家 · 讲评\n\n${lines.join("\n\n")}\n\n---\n\n${story.footer}\n\n> 结论仅作传统空间经验参考，不做命运、财富、健康预测。\n`;
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `讲评-${new Date().toISOString().slice(0, 10)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  });

  $("footInfo").textContent = `点位 ${points.length} · 形煞 ${result.issues.length}`;
}

/* ---------------- 常住者 ---------------- */

function personGua(person) {
  try {
    const gua = lifeGua(person.birthYear, person.gender);
    return { ok: true, gua, tops: favorableDirections(gua.trigram).slice(0, 2) };
  } catch {
    return { ok: false };
  }
}

function renderPeople() {
  const list = $("peopleList");
  list.innerHTML = state.people
    .map((person) => {
      const info = personGua(person);
      const chip = info.ok
        ? `<span class="gua">${info.gua.trigram}命 · ${info.tops.map((d) => d.label).join(" ")}</span>`
        : `<span class="gua invalid">待补出生年</span>`;
      return `<div class="person" data-id="${person.id}">
        <input type="text" data-field="name" value="${esc(person.name || "")}" placeholder="称呼" />
        <select data-field="gender">
          <option value="male"${person.gender === "male" ? " selected" : ""}>男</option>
          <option value="female"${person.gender === "female" ? " selected" : ""}>女</option>
        </select>
        <input type="number" data-field="birthYear" min="1900" max="2099" value="${person.birthYear || ""}" placeholder="出生年" />
        <button class="remove" data-remove="${person.id}" type="button" title="移除">×</button>
        ${chip}
      </div>`;
    })
    .join("");

  for (const row of list.querySelectorAll(".person")) {
    const id = row.dataset.id;
    const person = state.people.find((item) => item.id === id);
    if (!person) continue;
    row.querySelectorAll("[data-field]").forEach((field) => {
      field.addEventListener("change", () => {
        const key = field.dataset.field;
        if (key === "birthYear") {
          const value = Number(field.value);
          person.birthYear = Number.isFinite(value) && value >= 1900 && value <= 2099 ? value : null;
        } else if (key === "gender") {
          person.gender = field.value;
        } else {
          person.name = field.value;
        }
        renderPeople();
        savePrefs();
        if (state.image) analyzeAndRender();
      });
    });
    row.querySelector("[data-remove]")?.addEventListener("click", () => {
      state.people = state.people.filter((item) => item.id !== id);
      renderPeople();
      savePrefs();
      if (state.image) analyzeAndRender();
    });
  }
}

function addPerson() {
  const index = state.people.length;
  state.people.push({
    id: `p-${Date.now().toString(36)}-${index}`,
    name: index === 0 ? "男主人" : index === 1 ? "女主人" : `常住者${index + 1}`,
    gender: index % 2 === 0 ? "male" : "female",
    birthYear: null
  });
  renderPeople();
  savePrefs();
}

/* ---------------- 交互 ---------------- */

function bind() {
  $("uploadBtn").addEventListener("click", () => $("fileInput").click());
  $("uploadBtn2")?.addEventListener("click", () => $("fileInput").click());
  $("fileInput").addEventListener("change", async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const image = await loadImageFile(file);
      await applyImage(image);
    } catch (error) {
      $("status").textContent = error.message;
    }
    event.target.value = "";
  });

  // ---- 罗盘拖转：抓住罗盘外圈旋转，对准图上的指北针 ----
  let compassDrag = null;
  let suppressClick = false;
  function compassHitTest(cssX, cssY) {
    if (!state.showCompass || !state.image) return false;
    // 正在选点放置时，画布任何位置都优先落点，罗盘不抢占
    if (state.activeSlot) return false;
    const k = (state.css.w || 1) / state.workW;
    const center = planCenter();
    const cx = center.x * k;
    const cy = center.y * k;
    const outer = Math.min(state.workW, state.workH) * 0.44 * k;
    const dist = Math.hypot(cssX - cx, cssY - cy);
    // 只抓盘面外圈细环（含北向箭头），不占用图面中间区域
    return dist > outer * 0.9 && dist < outer * 1.25;
  }

  canvas.addEventListener("pointerdown", (event) => {
    const rect = canvas.getBoundingClientRect();
    const cssX = event.clientX - rect.left;
    const cssY = event.clientY - rect.top;
    if (!compassHitTest(cssX, cssY)) {
      suppressClick = false;
      return;
    }
    // 罗盘手势结束后的 click 会冒出来（preventDefault 拦不住），标记吞掉
    suppressClick = true;
    const k = (state.css.w || 1) / state.workW;
    const center = planCenter();
    const cx = center.x * k;
    const cy = center.y * k;
    compassDrag = {
      startAngle: Math.atan2(cssY - cy, cssX - cx),
      startNorth: state.northAngle
    };
    canvas.style.cursor = "grabbing";
    event.preventDefault();
    event.stopPropagation();
  });

  canvas.addEventListener("pointermove", (event) => {
    const rect = canvas.getBoundingClientRect();
    const cssX = event.clientX - rect.left;
    const cssY = event.clientY - rect.top;

    if (compassDrag) {
      const k = (state.css.w || 1) / state.workW;
      const center = planCenter();
      const cx = center.x * k;
      const cy = center.y * k;
      const angle = Math.atan2(cssY - cy, cssX - cx);
      const deltaDeg = ((angle - compassDrag.startAngle) * 180) / Math.PI;
      state.northAngle = ((compassDrag.startNorth + deltaDeg) % 360 + 360) % 360;
      $("northRange").value = String(Math.round(state.northAngle));
      $("northText").textContent = northTextOf(state.northAngle);
      $("facingSelect").value = String((Math.round(state.northAngle / 45) * 45) % 360);
      draw();
      return;
    }
    // 光标提示
    if (compassHitTest(cssX, cssY)) {
      canvas.style.cursor = "grab";
    } else if (state.activeSlot) {
      canvas.style.cursor = "crosshair";
    } else {
      canvas.style.cursor = "default";
    }
  });

  canvas.addEventListener("pointerup", () => {
    if (compassDrag) {
      compassDrag = null;
      canvas.style.cursor = "default";
      savePrefs();
      if (state.image) analyzeAndRender();
    }
  });

  // 罗盘拖转开始时记一步快照，转错了可撤销
  canvas.addEventListener("pointerdown", () => {
    if (compassDrag) pushHistory();
  });

  // 点图取点：槽位处于待选状态时，点哪儿取哪儿
  canvas.addEventListener("click", (event) => {
    if (suppressClick) return;
    if (!state.image || !state.activeSlot) return;
    const rect = canvas.getBoundingClientRect();
    // 按实际显示盒子逐轴映射回工作坐标，任何缩放/留白都不会错位
    const viewx = ((event.clientX - rect.left) * state.workW) / rect.width;
    const x = state.mirrored ? state.workW - viewx : viewx;
    const y = ((event.clientY - rect.top) * state.workH) / rect.height;
    pushHistory();
    state.picks[state.activeSlot] = { x, y };
    state.activeSlot = "";
    analyzeAndRender();
  });

  // 拖拽上传
  for (const type of ["dragenter", "dragover"]) {
    stage.addEventListener(type, (event) => {
      event.preventDefault();
      stage.classList.add("drag-over");
    });
  }
  for (const type of ["dragleave", "drop"]) {
    stage.addEventListener(type, (event) => {
      event.preventDefault();
      stage.classList.remove("drag-over");
    });
  }
  stage.addEventListener("drop", async (event) => {
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    try {
      const image = await loadImageFile(file);
      await applyImage(image);
    } catch (error) {
      $("status").textContent = error.message;
    }
  });

  // 朝向：先选「坐向」，再用滑块微调
  const facing = $("facingSelect");
  const syncFacing = () => {
    const nearest = (Math.round(state.northAngle / 45) * 45) % 360;
    facing.value = String(nearest);
  };
  facing.addEventListener("change", () => {
    state.northAngle = Number(facing.value);
    $("northRange").value = String(state.northAngle);
    savePrefs();
    if (state.image) analyzeAndRender();
    else draw();
  });

  // 朝向：滑块即转盘
  const range = $("northRange");
  range.value = String(state.northAngle);
  const syncNorthText = () => {
    $("northText").textContent = northTextOf(state.northAngle);
  };
  syncNorthText();
  syncFacing();
  range.addEventListener("input", () => {
    state.northAngle = Number(range.value);
    syncFacing();
    syncNorthText();
    savePrefs();
    if (state.image) analyzeAndRender();
    else draw();
  });

  $("mirrorBtn").addEventListener("click", () => {
    state.mirrored = !state.mirrored;
    if (state.image) analyzeAndRender();
    else draw();
  });

  $("showCompass").checked = state.showCompass;
  $("showCompass").addEventListener("change", (event) => {
    state.showCompass = event.target.checked;
    savePrefs();
    draw();
  });

  // 重新分析 = 重跑推算与文案，不动任何标注（此前误调 applyImage 把点位清空了）
  $("rerunBtn").addEventListener("click", () => {
    if (state.image) analyzeAndRender();
    else draw();
  });

  // 撤销：回退一步点位/方位标注（最多 30 步）
  $("undoBtn")?.addEventListener("click", () => {
    const prev = state.pickHistory.pop();
    if (!prev) return;
    state.picks = prev.picks;
    state.northAngle = prev.northAngle;
    $("northRange").value = String(Math.round(state.northAngle));
    syncNorthText();
    syncFacing();
    if (state.image) analyzeAndRender();
    else draw();
  });

  $("addPersonBtn").addEventListener("click", addPerson);

  for (const button of $("toneFilter").querySelectorAll(".chip")) {
    button.classList.toggle("active", button.dataset.tone === state.tone);
    button.addEventListener("click", () => {
      state.tone = button.dataset.tone;
      for (const item of $("toneFilter").querySelectorAll(".chip")) {
        item.classList.toggle("active", item.dataset.tone === state.tone);
      }
      savePrefs();
      if (state.result) renderResult();
    });
  }



  window.addEventListener("resize", () => {
    if (state.image) draw();
  });
}

loadPrefs();
renderPeople();
renderSlots();  // 床头朝哪的下拉要一直可见，不依赖图片
bind();
draw();
