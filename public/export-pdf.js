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

/* ---------------- 报告排版：逐页流排，四边留白，断行处换页 ---------------- */

const PAGE_W_PT = 595;
const PAGE_H_PT = 842;
const W = 1240; // 报告画布宽（≈150dpi A4）
const PAGE_H = Math.round((W * PAGE_H_PT) / PAGE_W_PT);
const M = 110; // 页边距 ≈19mm，四边等宽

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
 * 交付报告分页画布：每页四边留白，只在行边界换页（不切断行），表格画网格线。
 * @param {object} data {clientName, dateLabel, toneLabel, planUrl, storyBlocks, footer, tiers, items}
 * @returns {Promise<HTMLCanvasElement[]>} 每页一张 A4 比例画布
 */
export async function buildReportPages(data) {
  const pages = [];
  let ctx = null;
  let y = 0;

  const newPage = () => {
    const c = document.createElement("canvas");
    c.width = W;
    c.height = PAGE_H;
    ctx = c.getContext("2d");
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, PAGE_H);
    pages.push(c);
    y = M + 12;
  };
  // 只在行/块边界换页：放不下就整块挪下一页，绝不切一半
  const ensure = (h) => {
    if (!ctx || y + h > PAGE_H - M) newPage();
  };
  const contentW = () => W - M * 2;

  const drawText = (text, font, color, { lineH = 36, gapAfter = 0, keepWith = 0 } = {}) => {
    const lines = wrapLines(ctx, text, contentW());
    if (keepWith) ensure(lineH + keepWith);
    for (const line of lines) {
      ensure(lineH);
      ctx.font = font;
      ctx.fillStyle = color;
      ctx.fillText(line, M, y + lineH * 0.72);
      y += lineH;
    }
    y += gapAfter;
  };

  /* 标题区 */
  newPage();
  drawText("我看我家 · 软装与布局讲评", `700 46px ${FONT_DISPLAY}`, C.ink, { lineH: 58 });
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(M, y + 6);
  ctx.lineTo(W - M, y + 6);
  ctx.stroke();
  y += 28;
  drawText(`客户：${data.clientName}　日期：${data.dateLabel}　口径：${data.toneLabel}`, `400 24px ${FONT}`, C.muted, {
    lineH: 34,
    gapAfter: 18
  });

  /* 标注图：与标题同页，放不下整体换页 */
  if (data.planUrl) {
    const img = await new Promise((resolve) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => resolve(null);
      im.src = data.planUrl;
    });
    if (img) {
      const maxW = contentW();
      const fitH = PAGE_H - M * 2 - 72;
      const scale = Math.min(1, maxW / img.width, fitH / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      ensure(42 + dh + 30);
      drawText("标注图", `700 30px ${FONT}`, C.soft, { lineH: 42 });
      ctx.drawImage(img, M, y, dw, dh);
      ctx.strokeStyle = C.line;
      ctx.lineWidth = 2;
      ctx.strokeRect(M, y, dw, dh);
      y += dh + 30;
    }
  }

  /* 讲评 */
  drawText("讲评", `700 30px ${FONT}`, C.soft, { lineH: 42, gapAfter: 6, keepWith: 80 });
  const sayColors = { good: C.sage, bad: C.terracotta, muted: C.muted, normal: C.ink };
  for (const block of data.storyBlocks) {
    if (block.title) {
      drawText(block.title, `700 27px ${FONT}`, C.ink, { lineH: 38, gapAfter: 2, keepWith: 72 });
    }
    for (const line of block.lines) {
      const font = line.tone === "muted" ? `400 22px ${FONT}` : `400 25px ${FONT}`;
      drawText(line.text, font, sayColors[line.tone] || C.ink, { lineH: 36, gapAfter: 4 });
    }
    y += 10;
  }
  drawText(data.footer, `700 26px ${FONT}`, C.ink, { lineH: 38, gapAfter: 22, keepWith: 60 });

  /* 改造清单 */
  drawText("改造清单", `700 30px ${FONT}`, C.soft, { lineH: 42, gapAfter: 6, keepWith: 80 });
  const tierColor = { now: C.terracotta, soon: C.camel, optional: C.sage, keep: C.muted };
  for (const [key, label] of [
    ["now", "立刻做"],
    ["soon", "建议做"],
    ["optional", "可选"],
    ["keep", "不用动"]
  ]) {
    const list = data.tiers[key] || [];
    if (!list.length) continue;
    drawText(`${label}（${list.length}）`, `700 25px ${FONT}`, tierColor[key], { lineH: 36, keepWith: 72 });
    for (const item of list) {
      const head = item.who ? `${item.title}（${item.who}）` : item.title;
      drawText(head, `700 23px ${FONT}`, C.ink, { lineH: 32, keepWith: 64 });
      drawText(item.action, `400 22px ${FONT}`, C.soft, { lineH: 32, gapAfter: 8 });
    }
    y += 10;
  }

  /* 化解物汇总：规整网格表 */
  if (data.items.length) {
    drawText("化解物汇总", `700 30px ${FONT}`, C.soft, { lineH: 42, gapAfter: 10, keepWith: 140 });

    const maxW = contentW();
    const c0 = Math.round(maxW * 0.2);
    const c1 = Math.round(maxW * 0.28);
    const colW = [c0, c1, maxW - c0 - c1];
    const colX = [M, M + c0, M + c0 + c1];
    const pad = 12;
    const lh = 30;

    ctx.font = `400 22px ${FONT}`;
    const rows = data.items.map((it) => [it.name, it.where, it.use].map((t, i) => wrapLines(ctx, t, colW[i] - pad * 2)));
    const heights = rows.map((cells) => Math.max(1, ...cells.map((l) => l.length)) * lh + pad * 2);
    const headerH = 46;

    const gridV = (top, h) => {
      ctx.strokeStyle = C.line;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (const x of [M, colX[1], colX[2], W - M]) {
        ctx.moveTo(x, top);
        ctx.lineTo(x, top + h);
      }
      ctx.stroke();
    };
    const drawHeader = () => {
      ensure(headerH + heights[0] + 4); // 表头与首行尽量同页
      const top = y;
      ctx.fillStyle = C.muted;
      ctx.font = `700 21px ${FONT}`;
      ["物品", "用在哪", "做法"].forEach((h, i) => ctx.fillText(h, colX[i] + pad, top + 30));
      y = top + headerH;
      gridV(top, headerH);
      ctx.strokeStyle = C.line;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(M, top);
      ctx.lineTo(W - M, top);
      ctx.moveTo(M, y);
      ctx.lineTo(W - M, y);
      ctx.stroke();
    };
    drawHeader();
    rows.forEach((cells, i) => {
      if (y + heights[i] > PAGE_H - M) {
        newPage();
        drawHeader();
      }
      const top = y;
      ctx.font = `400 22px ${FONT}`;
      ctx.fillStyle = C.ink;
      cells.forEach((lines, ci) => {
        lines.forEach((l, li) => ctx.fillText(l, colX[ci] + pad, top + pad + 22 + li * lh));
      });
      y = top + heights[i];
      gridV(top, heights[i]);
      ctx.strokeStyle = C.line;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(M, y);
      ctx.lineTo(W - M, y);
      ctx.stroke();
    });
    y += 16;
  }

  /* 签名栏与免责 */
  ensure(230);
  y += 12;
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(M, y);
  ctx.lineTo(W - M, y);
  ctx.stroke();
  y += 40;
  drawText("讲解人：______________　日期：______________", `400 23px ${FONT}`, C.soft, { lineH: 34 });
  drawText("备注（现场确认）：", `400 23px ${FONT}`, C.soft, { lineH: 34 });
  ensure(110);
  ctx.strokeStyle = C.line;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(M, y + 30);
  ctx.lineTo(W - M, y + 30);
  ctx.moveTo(M, y + 80);
  ctx.lineTo(W - M, y + 80);
  ctx.stroke();
  y += 108;
  drawText("由 我看我家 · KnowMyHouse 生成 · 结论仅作传统空间经验参考，不做命运、财富、健康预测。", `400 19px ${FONT}`, C.muted, {
    lineH: 28
  });

  /* 页脚页码（置于下边距内） */
  pages.forEach((c, i) => {
    const pctx = c.getContext("2d");
    pctx.fillStyle = C.muted;
    pctx.font = `400 19px ${FONT}`;
    pctx.textAlign = "center";
    pctx.fillText(`第 ${i + 1} / ${pages.length} 页`, W / 2, PAGE_H - M + 46);
    pctx.textAlign = "left";
  });

  return pages;
}

function canvasToJpeg(canvas) {
  return new Promise((resolve) => {
    canvas.toBlob(async (blob) => {
      resolve(new Uint8Array(await blob.arrayBuffer()));
    }, "image/jpeg", 0.92);
  });
}

/** 一键导出交付 PDF。 */
export async function exportDeliveryPdf(data) {
  const pages = await buildReportPages(data);
  const images = [];
  for (const page of pages) {
    images.push({ bytes: await canvasToJpeg(page), width: page.width, height: page.height });
  }
  const pdf = packImagesToPdf(images, PAGE_W_PT, PAGE_H_PT);
  const blob = new Blob([pdf], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `交付-${data.clientName}-${data.dateLabel}.pdf`;
  a.click();
  URL.revokeObjectURL(url);
}
