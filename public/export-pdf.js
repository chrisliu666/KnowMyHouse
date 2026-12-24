// 我看我家 · 交付成品 PDF 导出（全本机，零依赖）
//
// 路线：报告画到离屏画布 → 按 A4 比例切页 → 每页转 JPEG → 打包成 PDF（DCTDecode 内嵌）。
// 不引任何库、不联网；PDF 结构本文件内的 packImagesToPdf 是纯函数，可单测。

/* ---------------- PDF 打包（纯函数） ---------------- */

/**
 * 把若干 JPEG 图打包为一个 PDF。
 * @param {Array<{bytes: Uint8Array, width: number, height: number}>} images
 * @param {number} [pageW=595] 页面宽（pt，A4）
 * @param {number} [pageH=842] 页面高（pt，A4）
 * @returns {Uint8Array} PDF 文件字节
 */
export function packImagesToPdf(images, pageW = 595, pageH = 842) {
  const enc = new TextEncoder();
  const parts = [];
  const offsets = [];
  let offset = 0;
  const push = (data) => {
    const bytes = typeof data === "string" ? enc.encode(data) : data;
    parts.push(bytes);
    offset += bytes.length;
  };

  const n = images.length;
  push("%PDF-1.4\n");
  // 对象号：1 目录、2 页树；每页 3 个对象（页、图、内容流）
  offsets.push(offset);
  push("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n");
  const kids = Array.from({ length: n }, (_, i) => `${3 + i * 3} 0 R`).join(" ");
  offsets.push(offset);
  push(`2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${n} >>\nendobj\n`);

  for (let i = 0; i < n; i += 1) {
    const img = images[i];
    const pageObj = 3 + i * 3;
    const imgObj = pageObj + 1;
    const contentObj = pageObj + 2;

    offsets.push(offset);
    push(
      `${pageObj} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] ` +
        `/Resources << /XObject << /Im0 ${imgObj} 0 R >> >> /Contents ${contentObj} 0 R >>\nendobj\n`
    );

    offsets.push(offset);
    push(
      `${imgObj} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.bytes.length} >>\nstream\n`
    );
    push(img.bytes);
    push("\nendstream\nendobj\n");

    const content = `q ${pageW} 0 0 ${pageH} 0 0 cm /Im0 Do Q\n`;
    offsets.push(offset);
    push(`${contentObj} 0 obj\n<< /Length ${content.length} >>\nstream\n${content}endstream\nendobj\n`);
  }

  const xrefStart = offset;
  const count = 2 + n * 3;
  let xref = `xref\n0 ${count + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) xref += `${String(off).padStart(10, "0")} 00000 n \n`;
  push(xref);
  push(`trailer\n<< /Size ${count + 1} /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`);

  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let cursor = 0;
  for (const p of parts) {
    out.set(p, cursor);
    cursor += p.length;
  }
  return out;
}

/* ---------------- 报告画布 ---------------- */

const PAGE_W_PT = 595;
const PAGE_H_PT = 842;
const W = 1240; // 报告画布宽（≈150dpi A4）
const PAGE_H = Math.round((W * PAGE_H_PT) / PAGE_W_PT);
const M = 88; // 页边距

const FONT = `"Noto Sans SC","PingFang SC","Microsoft YaHei",sans-serif`;
const FONT_DISPLAY = `"Noto Serif SC","Source Han Serif SC",serif`;
const C = {
  bg: "#FDFAF5",
  ink: "#2C1810",
  soft: "#5D4037",
  muted: "#8D7B6E",
  line: "#D4C4B0",
  terracotta: "#B8705A",
  camel: "#A67B5B",
  sage: "#6E7F5E"
};

function wrapLines(ctx, text, maxW) {
  const lines = [];
  let cur = "";
  for (const ch of String(text)) {
    if (ch === "\n") {
      lines.push(cur);
      cur = "";
      continue;
    }
    const t = cur + ch;
    if (cur && ctx.measureText(t).width > maxW) {
      lines.push(cur);
      cur = ch;
    } else {
      cur = t;
    }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [""];
}

/**
 * 交付报告画布：标注图 + 讲评 + 四档清单 + 化解物表 + 签名栏 + 免责。
 * @param {object} data {clientName, dateLabel, toneLabel, planUrl, storyBlocks, footer, tiers, items}
 * @returns {Promise<HTMLCanvasElement>}
 */
export async function buildReportCanvas(data) {
  const c = document.createElement("canvas");
  c.width = W;
  c.height = 8000; // 先拉满，画完裁剪
  const ctx = c.getContext("2d");

  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, c.width, c.height);

  let y = M + 44;

  // 标题与 meta
  ctx.fillStyle = C.ink;
  ctx.font = `700 46px ${FONT_DISPLAY}`;
  ctx.fillText("我看我家 · 软装与布局讲评", M, y);
  y += 34;
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(M, y);
  ctx.lineTo(W - M, y);
  ctx.stroke();
  y += 34;
  ctx.fillStyle = C.muted;
  ctx.font = `400 24px ${FONT}`;
  ctx.fillText(`客户：${data.clientName}　日期：${data.dateLabel}　口径：${data.toneLabel}`, M, y);
  y += 30;

  // 标注图
  if (data.planUrl) {
    const img = await new Promise((resolve) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => resolve(null);
      im.src = data.planUrl;
    });
    if (img) {
      y += 22;
      ctx.fillStyle = C.soft;
      ctx.font = `700 30px ${FONT}`;
      ctx.fillText("标注图", M, y);
      y += 20;
      const maxW = W - M * 2;
      const scale = Math.min(1, maxW / img.width);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ctx.drawImage(img, M, y, dw, dh);
      ctx.strokeStyle = C.line;
      ctx.lineWidth = 2;
      ctx.strokeRect(M, y, dw, dh);
      y += dh + 30;
    }
  }

  // 讲评
  ctx.fillStyle = C.soft;
  ctx.font = `700 30px ${FONT}`;
  ctx.fillText("讲评", M, y);
  y += 42;
  const maxTextW = W - M * 2;
  const sayColors = { good: C.sage, bad: C.terracotta, muted: C.muted, normal: C.ink };
  for (const block of data.storyBlocks) {
    if (block.title) {
      y += 8;
      ctx.fillStyle = C.ink;
      ctx.font = `700 27px ${FONT}`;
      ctx.fillText(block.title, M, y);
      y += 38;
    }
    for (const line of block.lines) {
      ctx.fillStyle = sayColors[line.tone] || C.ink;
      ctx.font = `${line.tone === "muted" ? "400 22px" : "400 25px"} ${FONT}`;
      const lines = wrapLines(ctx, line.text, maxTextW);
      for (const l of lines) {
        if (y > 7600) break;
        ctx.fillText(l, M, y);
        y += 36;
      }
      y += 4;
    }
    y += 10;
  }
  ctx.fillStyle = C.ink;
  ctx.font = `700 26px ${FONT}`;
  for (const l of wrapLines(ctx, data.footer, maxTextW)) {
    ctx.fillText(l, M, y);
    y += 38;
  }

  // 改造清单
  y += 22;
  ctx.fillStyle = C.soft;
  ctx.font = `700 30px ${FONT}`;
  ctx.fillText("改造清单", M, y);
  y += 42;
  const tierColor = { now: C.terracotta, soon: C.camel, optional: C.sage, keep: C.muted };
  for (const [key, label] of [["now", "立刻做"], ["soon", "建议做"], ["optional", "可选"], ["keep", "不用动"]]) {
    const list = data.tiers[key] || [];
    if (!list.length) continue;
    ctx.fillStyle = tierColor[key];
    ctx.font = `700 25px ${FONT}`;
    ctx.fillText(`${label}（${list.length}）`, M, y);
    y += 36;
    for (const item of list) {
      ctx.fillStyle = C.ink;
      ctx.font = `700 23px ${FONT}`;
      const head = item.who ? `${item.title}（${item.who}）` : item.title;
      for (const l of wrapLines(ctx, head, maxTextW)) {
        ctx.fillText(l, M, y);
        y += 32;
      }
      ctx.fillStyle = C.soft;
      ctx.font = `400 22px ${FONT}`;
      for (const l of wrapLines(ctx, item.action, maxTextW)) {
        ctx.fillText(l, M, y);
        y += 32;
      }
      y += 8;
    }
    y += 10;
  }

  // 化解物汇总
  if (data.items.length) {
    y += 12;
    ctx.fillStyle = C.soft;
    ctx.font = `700 30px ${FONT}`;
    ctx.fillText("化解物汇总", M, y);
    y += 36;
    const cols = [M, M + 240, M + 480];
    const colW = [220, 220, maxTextW - 480];
    ctx.fillStyle = C.muted;
    ctx.font = `700 21px ${FONT}`;
    ["物品", "用在哪", "做法"].forEach((h, i) => ctx.fillText(h, cols[i], y));
    y += 28;
    ctx.strokeStyle = C.line;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(M, y);
    ctx.lineTo(W - M, y);
    ctx.stroke();
    y += 28;
    for (const item of data.items) {
      const cells = [item.name, item.where, item.use];
      const cellLines = cells.map((t, i) => wrapLines(ctx, t, colW[i]));
      const rowH = Math.max(...cellLines.map((l) => l.length)) * 30 + 6;
      ctx.fillStyle = C.ink;
      ctx.font = `400 22px ${FONT}`;
      cellLines.forEach((lines, i) => {
        lines.forEach((l, li) => ctx.fillText(l, cols[i], y + li * 30));
      });
      y += rowH;
      ctx.strokeStyle = C.line;
      ctx.beginPath();
      ctx.moveTo(M, y - 8);
      ctx.lineTo(W - M, y - 8);
      ctx.stroke();
    }
    y += 20;
  }

  // 签名栏与免责
  y += 30;
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(M, y);
  ctx.lineTo(W - M, y);
  ctx.stroke();
  y += 40;
  ctx.fillStyle = C.soft;
  ctx.font = `400 23px ${FONT}`;
  ctx.fillText("讲解人：______________　日期：______________", M, y);
  y += 34;
  ctx.fillText("备注（现场确认）：", M, y);
  y += 24;
  ctx.beginPath();
  ctx.moveTo(M, y + 40);
  ctx.lineTo(W - M, y + 40);
  ctx.moveTo(M, y + 90);
  ctx.lineTo(W - M, y + 90);
  ctx.stroke();
  y += 130;
  ctx.fillStyle = C.muted;
  ctx.font = `400 19px ${FONT}`;
  ctx.fillText("由 我看我家 · KnowMyHouse 生成 · 结论仅作传统空间经验参考，不做命运、财富、健康预测。", M, y);
  y += M;

  // 裁剪到实际高度
  const out = document.createElement("canvas");
  out.width = W;
  out.height = Math.max(PAGE_H, Math.min(8000, Math.round(y)));
  const octx = out.getContext("2d");
  octx.fillStyle = C.bg;
  octx.fillRect(0, 0, out.width, out.height);
  octx.drawImage(c, 0, 0);
  return out;
}

function canvasToJpeg(canvas) {
  return new Promise((resolve) => {
    canvas.toBlob(async (blob) => {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      resolve(bytes);
    }, "image/jpeg", 0.92);
  });
}

/** 画布按 A4 比例切页 → JPEG → PDF 字节。 */
export async function reportCanvasToPdf(reportCanvas) {
  const images = [];
  for (let top = 0; top < reportCanvas.height; top += PAGE_H) {
    const h = Math.min(PAGE_H, reportCanvas.height - top);
    const page = document.createElement("canvas");
    page.width = reportCanvas.width;
    page.height = PAGE_H; // 不足一页留白补满，打印更整齐
    const ctx = page.getContext("2d");
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, page.width, page.height);
    ctx.drawImage(reportCanvas, 0, top, reportCanvas.width, h, 0, 0, reportCanvas.width, h);
    images.push({ bytes: await canvasToJpeg(page), width: page.width, height: page.height });
  }
  return packImagesToPdf(images, PAGE_W_PT, PAGE_H_PT);
}

/** 一键导出交付 PDF。 */
export async function exportDeliveryPdf(data) {
  const report = await buildReportCanvas(data);
  const pdf = await reportCanvasToPdf(report);
  const blob = new Blob([pdf], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `交付-${data.clientName}-${data.dateLabel}.pdf`;
  a.click();
  URL.revokeObjectURL(url);
}
