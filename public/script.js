// 我看我家 · KnowMyHouse · 讲评生成器
//
// 按 example.docx 里那位风水师的说话方式来组织结论：
//   平均 25 字一句、一段只说一件事、术语几乎为零、每个位置都说"对谁好/一般 + 怎么做"。
//
// 实测文档：41 段 / 1015 字（平均 24.8 字一段），全程只出现 4 个真术语。
// 所以这里刻意不输出"天医/绝命/五鬼"这类词，只用大白话转述，星名留给专业版。
//
// 明确不做：不建议"谁睡哪间房"。只描述"这间对这人是加分还是偏耗"，以及不搬房也能做的化解。

import { starAt, directionLabel, pickTone, ISSUE_WEIGHT } from "./bagua.js";

/* ---------------- 白话词表 ---------------- */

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
 *   tone:    "measured"（克制，默认）或 "traditional"（师父口吻），决定形煞文案口径
 * @returns {{ blocks: Array, footer: string }}
 */
export function narrate({ people = [], points = [], issues = [], score = null, wealth = null, footprint = null, bedHead = "", bedroomAssign = {}, tone = "measured" } = {}) {
  const blocks = [];
  const byType = (type) => points.find((point) => point.type === type);

  /* 1. 总评：一句结论 + 最大扣分点 */
  const overview = [];
  const shapeLines = footprintLines(footprint);
  const fragile = score && score.confidence === "低";
  if (score && !fragile) {
    overview.push({ text: `这套房子${score.grade}。`, tone: "normal" });
  }
  const worst = issues[0];
  if (worst) {
    overview.push({ text: `最该处理的是${worst.title}。`, tone: "bad" });
  } else if (points.length >= 2) {
    overview.push({ text: "没有明显的大问题，主要看几处位置对不对。", tone: "good" });
  }
  if (fragile) {
    overview.push({ text: "可判定的位置还少，下面的结论只作参考。", tone: "muted" });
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
  const shownIssues = new Set();
  for (const type of ["stove", "sink", "bedRoom", "bath", "mainDoor", "laundry", "sofa", "dining"]) {
    const point = byType(type);
    if (!point) continue;

    const lines = [];
    const where = {
      stove: "灶台", sink: "水盆", bedRoom: "主卧", mainDoor: "入户门", bath: "卫生间",
      laundry: "洗衣机", sofa: "沙发", dining: "餐桌"
    }[type] || type;
    lines.push({
      text: `${where}在${directionLabel(point.direction)}${point.mountain ? `（${point.mountain}山）` : ""}。`,
      tone: "normal"
    });
    if (point.edge) {
      lines.push({ text: `此处${point.edge}，需现场确认。`, tone: "muted" });
    }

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

    // 这一处相关的形煞先说；同一处形煞只说一次（灶与水盆会挂同一条），避免重复
    const related = issues.filter((issue) => RELATED_ISSUE[type]?.includes(issue.id) && !shownIssues.has(issue.id));
    for (const issue of related) {
      shownIssues.add(issue.id);
      // 这一段开头已经说了位置，形煞只补"为什么不好"，文案按所选口径取
      lines.push({ text: pickTone(issue.reason, tone) || `${issue.title}。`, tone: "bad" });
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
  const structIssues = issues.filter((issue) => !shownIssues.has(issue.id));
  if (structIssues.length > 0) {
    const lines = [];
    for (const issue of structIssues) {
      lines.push({ text: pickTone(issue.reason, tone) || `${issue.title}。`, tone: "bad" });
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

/**
 * 单品问答：客户高频问题按本案吉凶自动套答案。
 * 联动已标点位：建议方向避开灶/卫等已标位置，提及本案实际情况。
 * 只谈摆放与空间影响，不做命运预测、不推荐购买。
 */
export function buildItemQA(people = [], points = []) {
  const who = people.map((p) => p.name).join("、") || "常住者";
  const firstFav = (p) => (p?.favorable || []).map((d) => d.label)[0];
  const firstBad = (p) => {
    const list = (p?.unfavorable || []).map((d) => d.label);
    return list[list.length - 1] || list[0];
  };
  const favJoin = people.map((p) => firstFav(p)).filter(Boolean).join("、");
  const badJoin = people.map((p) => firstBad(p)).filter(Boolean).join("、");

  // 已标点位：建议方向避开这些方位（尤其灶/卫/洗衣机，水火杂物不宜叠加）
  const takenAt = (types) =>
    points
      .filter((p) => types.includes(p.type))
      .map((p) => directionLabel(p.direction));
  const stoveDirs = takenAt(["stove"]);
  const bathDirs = takenAt(["bath", "laundry", "sink"]);
  const bedDirs = takenAt(["bedRoom"]);
  const allTaken = [...new Set([...stoveDirs, ...bathDirs, ...bedDirs])];
  const avoidText = allTaken.length ? `（你已标在${allTaken.join("、")}的位置不要叠加）` : "";

  const items = [
    {
      q: "鱼缸放哪？",
      a: () => {
        const blocked = [...stoveDirs, ...bathDirs, ...bedDirs]; // 水火不相杂、不叠已标床位
        const spots = people.map((p) => firstFav(p)).filter(Boolean).filter((d) => !blocked.includes(d));
        return `水要放在${spots.join("、") || favJoin || "本命吉方"}一带${avoidText}，${who}都受益；${badJoin || "各人凶方"}一带传统上认为不宜见水。卧室床头正上方别放。`;
      }
    },
    {
      q: "镜子怎么摆？",
      a: () => {
        const bedNote = bedDirs.length ? `你标的主卧在${bedDirs.join("、")}，` : "";
        return `${bedNote}镜子别正对床和入户门；想借力，可以朝${firstFav(people[0]) || "吉方"}一侧反射开阔处。卫生间镜子无妨，保持明亮即可。`;
      }
    },
    {
      q: "横梁压顶怎么办？",
      a: () => `横梁下忌压床、灶和常坐处。${bedDirs.length ? `尤其你标的主卧${bedDirs.join("、")}一带先检查有没有梁。` : ""}${firstFav(people[0]) ? `常坐处尽量挪到${firstFav(people[0])}一带` : "常坐处挪开梁下"}；不便挪就用吊顶或柜体遮平，床两侧挂葫芦缓解。`
    },
    {
      q: "绿植放哪？",
      a: () => `阔叶植物放${favJoin || "采光好的吉方"}一带聚气${avoidText}；${badJoin || "凶方"}一带也可以用植物缓冲。带刺的（仙人掌）别放常坐处。`
    },
    {
      q: "书桌/办公位朝哪？",
      a: () => `座位朝${firstFav(people[0]) || "吉方"}，背后有实墙最好；${firstBad(people[0]) ? `背对${firstBad(people[0])}或正对门的位置少坐` : "正对门的位置少坐"}。${avoidText}`
    },
    {
      q: "扫地机器人/洗衣机这类常动的电器？",
      a: () => {
        const laundryNote = bathDirs.length ? `你已标的${bathDirs.join("、")}一带有水路/卫生间，` : "";
        return `${laundryNote}常动的电器避开${badJoin || "各人凶方"}，尤其别压在${firstFav(people[0]) || "吉方"}的明财位上；放阳台、北侧或功能区角落为好。`;
      }
    },
    {
      q: "床头柜/灯有什么讲究？",
      a: () => `床头两侧对称放柜、暖光灯，别单边空；灯光用暖色，顶灯别正对床心。头顶朝向见「主卧头顶朝哪」一项。${bedDirs.length ? `你标的主卧在${bedDirs.join("、")}，床位摆好后再配灯。` : ""}`
    },
    {
      q: "玄关摆什么？",
      a: () => `进门先见明亮、整洁为好：常明灯、小盆阔叶植物即可。${firstFav(people[0]) ? `想加强，可在${firstFav(people[0])}方向放聚宝盆或黄水晶` : "不必堆化解物"}；杂物、镜子直对大门要避免。${stoveDirs.length ? `你标的灶在${stoveDirs.join("、")}，进门若直视厨房，加个帘或柜挡一下。` : ""}`
    }
  ];
  return items.map((item) => ({ q: item.q, a: item.a() }));
}

/**
 * 改造清单：四档优先级 + 化解物汇总。
 * 客户真正消化的是"先改哪三件"，不是十段讲评——这里把结论压成可执行清单。
 *
 * 四档：now（立刻做）/ soon（建议做）/ optional（可选）/ keep（不用动）
 * items：全案化解物汇总去重表（物品 · 摆哪 · 干什么）
 */
export function buildTodoList({ people = [], points = [], issues = [], wealth = null, score = null, bedHead = "" } = {}) {
  const now = [];
  const soon = [];
  const optional = [];
  const keep = [];

  // 1. 形煞按权重进档（ISSUE_WEIGHT ≥ 10 立刻，其余建议；都有最优解）
  for (const issue of issues) {
    const entry = {
      title: issue.title,
      who: (issue.affected || []).join("、") || "全家",
      action: (issue.remedies || []).find((r) => r.tier === "best")?.text || issue.title
    };
    if ((ISSUE_WEIGHT[issue.id] ?? 6) >= 10) now.push(entry);
    else soon.push(entry);
  }

  // 2. 点位：有人落绝命/五鬼 → 建议做（立刻档留给人命攸关的形煞与绝命床）；全吉 → 不用动
  for (const point of points) {
    const bad = people
      .map((person) => ({ person, star: starAt(person.trigram, point.direction) }))
      .filter((x) => x.star && x.star.kind === "inauspicious");
    const good = people.length > 0 && bad.length === 0;
    const where = { stove: "灶台", bedRoom: "主卧", mainDoor: "入户门", bath: "卫生间", sink: "水盆", laundry: "洗衣机", sofa: "沙发", dining: "餐桌" }[point.type] || point.label;

    if (point.type === "bedRoom" && bad.some((x) => x.star.star === "绝命")) {
      now.push({
        title: `${where}在${directionLabel(point.direction)}（${point.mountain ? point.mountain + "山" : ""}）`,
        who: bad.map((x) => x.person.name).join("、"),
        action: POINT_REMEDY.bedRoom
      });
    } else if (bad.length > 0) {
      const remedy = POINT_REMEDY[point.type] || "保持整洁、避开正对即可。";
      soon.push({
        title: `${where}在${directionLabel(point.direction)}${point.mountain ? `（${point.mountain}山）` : ""}`,
        who: bad.map((x) => x.person.name).join("、"),
        action: remedy.replace("本位", directionLabel(point.direction))
      });
    } else if (good) {
      // 星位虽吉，但该点位挂着形煞（如西北厕）时以形煞为准，不进「不用动」
      const hasIssue = (RELATED_ISSUE[point.type] || []).some((id) => issues.some((issue) => issue.id === id));
      if (!hasIssue) {
        keep.push({
          title: `${where}在${directionLabel(point.direction)}`,
          who: "",
          action: "位置本身没毛病，保持现状。"
        });
      }
    }
  }

  // 3. 财位与床头朝向 → 可选
  if (wealth) {
    optional.push({
      title: `财位（${directionLabel(wealth)}一带）`,
      who: "",
      action: "发财树或其他阔叶植物、聚宝盆，选一样合用的即可；保持明亮，别堆杂物。"
    });
  }
  if (bedHead) {
    optional.push({
      title: `床头朝${directionLabel(bedHead)}`,
      who: "",
      action: "若睡不安稳，可微调床头避开凶方，朝向吉方一侧。"
    });
  }

  // 4. 化解物汇总：扫全部建议文本，按物品归并摆放与用途
  const ITEM_PATTERNS = [
    { name: "铜葫芦", re: /铜葫芦|葫芦/ },
    { name: "避水兽瓶", re: /避水兽瓶/ },
    { name: "聚宝盆", re: /聚宝盆/ },
    { name: "青龙牌", re: /青龙牌/ },
    { name: "屏风 / 玄关柜", re: /屏风|玄关柜/ },
    { name: "石敢当 / 卦牌", re: /石敢当|卦牌/ },
    { name: "八卦镜 / 山海镇", re: /八卦镜|山海镇/ },
    { name: "五帝钱", re: /五帝钱/ },
    { name: "荷花鲤鱼图", re: /荷花鲤鱼/ },
    { name: "阔叶植物 / 发财树", re: /阔叶|发财树/ },
    { name: "黄水晶 / 琉璃元宝", re: /黄水晶|琉璃元宝/ },
    { name: "白水晶 / 陶土摆件", re: /白水晶|陶土摆件/ },
    { name: "陶瓷 / 黄玉摆件", re: /陶瓷|黄玉/ },
    { name: "矮柜 / 吧台 / 高背沙发", re: /矮柜|吧台|高背沙发/ },
    { name: "木质砧板 / 置物架", re: /木质砧板|置物架/ }
  ];
  const itemMap = new Map();
  const absorb = (text, source) => {
    for (const { name, re } of ITEM_PATTERNS) {
      if (!re.test(text)) continue;
      if (!itemMap.has(name)) itemMap.set(name, { name, where: new Set(), use: new Set() });
      const item = itemMap.get(name);
      item.where.add(source);
      item.use.add(text.replace(/。+$/, "").slice(0, 40));
    }
  };
  for (const issue of issues) {
    for (const r of issue.remedies || []) absorb(r.text, issue.title);
  }
  for (const point of points) {
    const remedy = POINT_REMEDY[point.type];
    if (remedy && people.some((p) => starAt(p.trigram, point.direction)?.kind === "inauspicious")) {
      const where = { stove: "灶位", bedRoom: "主卧", mainDoor: "入户门", bath: "卫生间", sink: "水盆", laundry: "洗衣机", sofa: "沙发", dining: "餐桌" }[point.type] || point.type;
      absorb(remedy.replace("本位", directionLabel(point.direction)), where);
    }
  }
  const items = [...itemMap.values()].map((item) => ({
    name: item.name,
    where: [...item.where].join("、"),
    use: [...item.use][0] || ""
  }));

  return {
    tiers: { now, soon, optional, keep },
    items,
    confidence: score?.confidence || "高"
  };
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
