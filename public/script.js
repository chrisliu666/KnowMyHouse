// 我看我家 · KnowMyHouse · 讲评生成器
//
// 按 example.docx 里那位风水师的说话方式来组织结论：
//   平均 25 字一句、一段只说一件事、术语几乎为零、每个位置都说"对谁好/一般 + 怎么做"。
//
// 实测文档：41 段 / 1015 字（平均 24.8 字一段），全程只出现 4 个真术语。
// 所以这里刻意不输出"天医/绝命/五鬼"这类词，只用大白话转述，星名留给专业版。
//
// 明确不做：不建议"谁睡哪间房"。只描述"这间对这人是加分还是偏耗"，以及不搬房也能做的化解。

import { starAt, directionLabel } from "./bagua.js";

/* ---------------- 白话词表 ---------------- */

// 星 → 一句人话
const STAR_PHRASE = {
  生气: "这套房里最旺的一处",
  天医: "跟健康和饮食相关的好位置",
  延年: "稳当，适合长住",
  伏位: "平顺，不出什么岔子",
  祸害: "容易添些小摩擦",
  六煞: "容易牵扯是非",
  五鬼: "偏耗，容易白费力气",
  绝命: "最该避开的方向"
};

// 点位 → 好处 / 代价（按点位类型换说法，避免千人一面）
const POINT_WORDS = {
  stove: { good: "利于钱财积累", bad: "钱财难聚，容易白花" },
  bedRoom: { good: "睡得稳，身体养得住", bad: "睡不安稳，越睡越累" },
  mainDoor: { good: "进出顺，人也聚得住", bad: "进出添堵，事容易拖着" },
  bath: { good: "湿气不往身上招", bad: "湿气重，容易拖累人" },
  sink: { good: "用水顺，不别扭", bad: "用水容易磕碰，注意安全" },
  laundry: { good: "洗晒顺手", bad: "洗衣机动静大，容易扰人" },
  sofa: { good: "坐着舒服，有人缘", bad: "坐着不安稳，缺靠山" },
  dining: { good: "吃饭香，聚人气", bad: "吃饭容易心不定" }
};

// 有代价时的化解：不搬家、不改格局也能做的那种
const POINT_REMEDY = {
  stove: "灶口别正对本位。厨房远离油污的柜子里放个聚宝盆缓解。",
  bedRoom: "在受影响的人那一侧床头放个铜葫芦。床尽量靠实墙，别对着门。",
  mainDoor: "进门加个屏风或玄关柜，挡一下直视屋内的视线。",
  bath: "保持干燥，多开排风。柜里放个避水兽瓶。",
  sink: "灶与水盆别正对，错开一个台面的距离；不便改动时，中间放木质砧板或置物架分隔。",
  laundry: "条件允许时移到东侧或北侧阳台。不便移就在机身贴个青龙牌。",
  sofa: "背后加个矮柜、餐边柜或吧台当靠山；不加柜子也可换高背沙发。",
  dining: "保持桌面整洁、光线明亮，别堆杂物。"
};

// 形煞的白话解释（标题太短，直接说会像汇报；这里按大师的口气写一句）
const ISSUE_PLAIN = {
  bath_nw: "厕所是下水，传统上叫「水淹天门」，对男主不利。",
  kitchen_nw: "厨房是火气最重的地方，西北对应男主人，放这儿对男主不利。",
  bath_sw: "厕所偏湿，这个方向对应女主，对她不利。",
  stove_water: "灶台正对水槽，日常也别扭，容易拌嘴。",
  stove_same_as_door: "进门就能看到灶台，传统上叫「开门见灶」。",
  corner_missing: "户型缺了一块，那个方向容易使不上劲。",
  bath_door_faces_bed: "厕所门正对床，湿气容易扑床上。",
  door_faces_door: "主卧门和大门对冲，休息不容易安稳。",
  sofa_no_back: "沙发背后空着，坐着心里不踏实。",
  laundry_sw: "洗衣机动静大，这个方向对应女主，对她不利。",
  sharp_corner_visible: "阳台或窗外正对着楼栋尖角，传统上认为需要遮挡或缓解。"
};

// 缺角的白话影响（按方位）
const CORNER_PLAIN = {
  NW: "对应男主人，事业容易使不上劲",
  SW: "对应女主人，家宅不够安稳",
  E: "对应长子，进取容易受阻",
  SE: "对应长女，人际容易不顺",
  N: "对应次子，谋事容易受阻",
  S: "对应次女，名声容易不显",
  NE: "对应少男，根基不够扎实",
  W: "对应夫妻，容易口舌是非"
};

const CORNER_TRIGRAM = {
  NW: "乾", SW: "坤", E: "震", SE: "巽", N: "坎", S: "离", NE: "艮", W: "兑"
};

/** 外形的总评句：方正 / 缺角 / 偏长条。提取失败就什么都不说。 */
function footprintLines(fp) {
  if (!fp || !fp.ok) return [];
  if (fp.shape === "square") return [{ text: "户型方正，藏风聚气。", tone: "good" }];
  if (fp.shape === "long") {
    return [
      { text: "户型偏长条，气不容易留住。", tone: "bad" },
      { text: "尽量把动线和常用空间放在房子中段。", tone: "normal" }
    ];
  }
  const lines = [];
  for (const key of fp.missingCorners) {
    const plain = CORNER_PLAIN[key] || "那个方向容易使不上劲";
    lines.push({ text: `${directionLabel(key)}缺一角，${plain}。`, tone: "bad" });
    lines.push({
      text: `在${directionLabel(key)}放个${CORNER_TRIGRAM[key] || "兑"}牌或石敢当补角，问题不大。`,
      tone: "normal"
    });
  }
  return lines;
}

const POINT_TITLE = {
  stove: "厨房",
  bedRoom: "卧室",
  bath: "卫生间",
  mainDoor: "入户",
  sink: "水盆",
  laundry: "洗衣机",
  sofa: "客厅",
  dining: "餐厅"
};

/* ---------------- 句子构造 ---------------- */

/** 某人对某点位的判断句（≤30 字）。 */
function judgeSentence(person, point) {
  const star = starAt(person.trigram, point.direction);
  const words = POINT_WORDS[point.type] || { good: "还算顺", bad: "略有影响" };

  if (star.kind === "auspicious") {
    return { text: `对${person.name}有利，${words.good}。`, tone: "good" };
  }
  if (star.star === "绝命") {
    return { text: `对${person.name}是最该避开的方向，${words.bad}。`, tone: "bad" };
  }
  if (star.star === "五鬼") {
    return { text: `对${person.name}偏耗，${words.bad}。`, tone: "bad" };
  }
  return { text: `对${person.name}偏弱，${words.bad}。`, tone: "bad" };
}

/** 该点位是否需要给化解（只要有人落在凶方就给）。 */
function needsRemedy(people, point) {
  return people.some((person) => {
    const star = starAt(person.trigram, point.direction);
    return star.kind === "inauspicious";
  });
}

/* ---------------- 主入口 ---------------- */

/**
 * 生成一份口语讲评。
 * @param {object} input
 *   people:  [{ name, trigram, favorable: [...] }]
 *   points:  [{ type, label, direction }]
 *   issues:  analyzeFengShui 输出的形煞
 *   score:   scoreHouse 输出
 *   wealth:  财位方位键
 *   quality: roomQuality 结果
 * @returns {{ blocks: Array, footer: string }}
 */
export function narrate({ people = [], points = [], issues = [], score = null, wealth = null, quality = null, footprint = null, bedHead = "", structural = {}, bedroomAssign = {} } = {}) {
  const blocks = [];
  const byType = (type) => points.find((point) => point.type === type);

  /* 1. 总评：一句结论 + 最大扣分点 */
  const overview = [];
  const shapeLines = footprintLines(footprint);
  const fragile = score && score.confidence === "低";
  if (score && !fragile) {
    overview.push({ text: `这套房子${score.grade}。`, tone: "normal" });
  }
  // 识别质量不足时，把"缺角"这类形状结论一并撤掉，不给没有依据的判断
  const shapeIssues = quality && quality.ok ? issues : issues.filter((issue) => issue.id !== "corner_missing");
  const worst = shapeIssues[0];
  if (worst) {
    overview.push({ text: `最该处理的是${worst.title}。`, tone: "bad" });
  } else if (points.length >= 2) {
    overview.push({ text: "没有明显的大问题，主要看几处位置对不对。", tone: "good" });
  }
  if (fragile || (quality && !quality.ok)) {
    const shapeNote = shapeLines.length > 0 ? "户型外形已读出，" : "不评价户型形状，";
    overview.push({ text: `房间没切准，${shapeNote}下面只按你点的位置说。`, tone: "muted" });
  }
  overview.push(...shapeLines);
  if (overview.length > 0) blocks.push({ title: "", lines: overview });

  /* 2. 有利方位：照文档的说法，先告诉每个人该往哪儿靠 */
  if (people.length > 0) {
    const lines = [{ text: "先看各人的有利方位，后面都要用到。", tone: "normal" }];
    for (const person of people) {
      const dirs = (person.favorable || []).slice(0, 3).map((item) => item.label).join("、");
      if (dirs) {
        lines.push({ text: `${person.name}属${person.trigram}命，有利方位${dirs}。`, tone: "normal" });
      }
    }
    blocks.push({ title: "各人方位", lines });
  }

  /* 3. 厨房 → 卧室 → 卫生间 → 入户（文档的顺序：先看厨房和卧室） */
  for (const type of ["stove", "bedRoom", "bath", "mainDoor", "laundry", "sofa", "dining"]) {
    const point = byType(type);
    if (!point) continue;

    const lines = [];
    const where = {
      stove: "灶台", bedRoom: "主卧", mainDoor: "入户门", bath: "卫生间",
      laundry: "洗衣机", sofa: "沙发", dining: "餐桌"
    }[type] || type;
    lines.push({ text: `${where}在${directionLabel(point.direction)}。`, tone: "normal" });

    // 床头朝向：是朝向不是位置，只补方向和做法，不再逐人说一遍
    if (type === "bedRoom" && bedHead) {
      lines.push({ text: `头顶朝${directionLabel(bedHead)}睡。`, tone: "normal" });
    }

    const ordered = [...people]
      .map((person) => ({ person, star: starAt(person.trigram, point.direction) }))
      .sort((a, b) => {
        const aBad = a.star.kind === "inauspicious" ? 0 : 1;
        const bBad = b.star.kind === "inauspicious" ? 0 : 1;
        return aBad - bBad || a.star.level - b.star.level;
      });
    for (const { person } of ordered.slice(0, 3)) {
      lines.push(judgeSentence(person, point));
    }
    if (ordered.length > 3) {
      lines.push({ text: "其余人影响不大。", tone: "muted" });
    }

    // 这一处相关的形煞先说；通用化解默认不重复，卧室方位等独立问题除外
    const related = shapeIssues.filter((issue) => RELATED_ISSUE[type]?.includes(issue.id));
    for (const issue of related) {
      // 这一段开头已经说了位置，形煞只补"为什么不好"，不再重复一遍
      const plain = ISSUE_PLAIN[issue.id] || `${issue.title}。`;
      lines.push({ text: plain, tone: "bad" });
      lines.push(...remedyLines(issue));
    }

    // 卧室的方位化解与“厕门对床”是两件事：即使已给遮挡方案，仍保留铜葫芦建议。
    if (needsRemedy(people, point) && (related.length === 0 || type === "bedRoom")) {
      const remedy = POINT_REMEDY[type].replace("本位", directionLabel(point.direction));
      lines.push({ text: remedy, tone: "normal" });
    } else if (people.length > 0 && !needsRemedy(people, point)) {
      lines.push({ text: "位置本身没毛病，不用动。", tone: "good" });
    }

    blocks.push({ title: POINT_TITLE[type], lines });
  }

  /* 3.5 次卧归属：说了谁住哪间，就评价那间房对那人如何 */
  const assignEntries = [
    ["次卧1", bedroomAssign.secondary1],
    ["次卧2", bedroomAssign.secondary2]
  ].filter(([, name]) => name);
  if (assignEntries.length > 0) {
    const lines = [];
    for (const [roomName, personName] of assignEntries) {
      const person = people.find((p) => p.name === personName);
      if (!person) continue;
      // 用该人的吉方做判断：如果这间房落在吉方就是好归宿
      const favDirs = (person.favorable || []).map((item) => item.label).join("、");
      if (favDirs) {
        lines.push({ text: `${roomName}如果在${favDirs}，对${person.name}正合适。`, tone: "good" });
      } else {
        lines.push({ text: `${roomName}给${person.name}住，具体看房间方位。`, tone: "normal" });
      }
    }
    blocks.push({ title: "次卧归属", lines });
  }

  /* 3.6 结构问题：没挂在点位段里的，单独说 */
  const structIssues = shapeIssues.filter((issue) => {
    // 已经在点位段里说过的不再重复
    const alreadyShown = Object.values(RELATED_ISSUE).some((ids) => ids.includes(issue.id));
    return !alreadyShown;
  });
  if (structIssues.length > 0) {
    const lines = [];
    for (const issue of structIssues) {
      const plain = ISSUE_PLAIN[issue.id] || `${issue.title}。`;
      lines.push({ text: plain, tone: "bad" });
      lines.push(...remedyLines(issue));
    }
    blocks.push({ title: "其他问题", lines });
  }

  /* 4. 财位 */
  if (wealth) {
    blocks.push({
      title: "财位",
      lines: [
        { text: `财位在入户门的对角，${directionLabel(wealth)}一带。`, tone: "normal" },
        { text: "发财树或其他阔叶植物、聚宝盆、黄水晶、琉璃元宝，选一样合用的即可；保持明亮，别堆杂物。", tone: "normal" }
      ]
    });
  }

  /* 5. 收尾 */
  const footer = worst
    ? "整体能用，按上面几处改完，住起来问题不大。"
    : "整体没什么毛病，保持干净通透就行。";

  return { blocks, footer };
}

// 哪些形煞应该挂在哪个点位后面说
const RELATED_ISSUE = {
  stove: ["kitchen_nw", "stove_water", "stove_same_as_door"],
  bath: ["bath_nw", "bath_sw"],
  bedRoom: ["bath_door_faces_bed"],
  mainDoor: ["door_faces_door"],
  sofa: ["sofa_no_back"],
  laundry: ["laundry_sw"],
  sink: ["stove_water"]
};

/** 主方案与备选都进入讲评，避免只显示“移位、遮挡”而漏掉具体化解物。 */
function remedyLines(issue) {
  const seen = new Set();
  return (issue.remedies || [])
    .filter((item) => item?.text && !seen.has(item.text) && seen.add(item.text))
    .map((item) => ({
      text: `${item.tier === "alt" ? "备选：" : ""}${item.text.replace(/。+$/, "")}。`,
      tone: "normal"
    }));
}
