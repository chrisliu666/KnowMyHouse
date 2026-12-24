// 我看我家 · KnowMyHouse · 八宅堪舆内核（纯计算，完全离线）
//
// 这一层不涉及任何图像识别，只做确定性推算：
//   出生年 + 性别 → 命卦 → 八方吉凶 → 具体点位（灶/床/门/沙发/洗衣机）对每个人的影响
//
// 口径约定（对应产品决策「双轨表达」）：
//   每条结论同时给两套文案——measured（克制）与 traditional（师父口吻），
//   默认输出 measured，界面可切换。目的：既保留传统说法的完整性，又不做绝对化断言。

/* ---------------- 基础：八卦与方位 ---------------- */

// 后天八卦顺序（顺时针）：坎北 → 艮东北 → 震东 → 巽东南 → 离南 → 坤西南 → 兑西 → 乾西北
export const DIRECTIONS = [
  { key: "N", label: "北", trigram: "坎", center: 0 },
  { key: "NE", label: "东北", trigram: "艮", center: 45 },
  { key: "E", label: "东", trigram: "震", center: 90 },
  { key: "SE", label: "东南", trigram: "巽", center: 135 },
  { key: "S", label: "南", trigram: "离", center: 180 },
  { key: "SW", label: "西南", trigram: "坤", center: 225 },
  { key: "W", label: "西", trigram: "兑", center: 270 },
  { key: "NW", label: "西北", trigram: "乾", center: 315 }
];

export const TRIGRAMS = {
  坎: { number: 1, direction: "N", group: "east" },
  坤: { number: 2, direction: "SW", group: "west" },
  震: { number: 3, direction: "E", group: "east" },
  巽: { number: 4, direction: "SE", group: "east" },
  乾: { number: 6, direction: "NW", group: "west" },
  兑: { number: 7, direction: "W", group: "west" },
  艮: { number: 8, direction: "NE", group: "west" },
  离: { number: 9, direction: "S", group: "east" }
};

// 游年八宅：以本宫为伏位，按后天八卦顺时针依次排布「六煞 天医 五鬼 祸害 绝命 延年 生气」
// 歌诀录自通行的《大游年歌》。用文档里的两个案例反推验证过（见 scripts/test-bagua.mjs）。
const STAR_SEQUENCE = {
  乾: "六天五祸绝延生",
  坎: "五天生延绝祸六",
  艮: "六绝祸生延天五",
  震: "延生祸绝五天六",
  巽: "天五六祸生绝延",
  离: "六五绝延祸生天",
  坤: "天延绝生祸五六",
  兑: "生祸延绝六五天"
};

const STAR_CHARS = { 六: "六煞", 天: "天医", 五: "五鬼", 祸: "祸害", 绝: "绝命", 延: "延年", 生: "生气" };

// 吉凶分级：用于排序与配色
export const STAR_LEVEL = {
  生气: { level: 4, tone: "大吉", kind: "auspicious" },
  天医: { level: 3, tone: "吉", kind: "auspicious" },
  延年: { level: 3, tone: "吉", kind: "auspicious" },
  伏位: { level: 2, tone: "小吉", kind: "auspicious" },
  祸害: { level: 1, tone: "小凶", kind: "inauspicious" },
  六煞: { level: 1, tone: "次凶", kind: "inauspicious" },
  五鬼: { level: 0, tone: "凶", kind: "inauspicious" },
  绝命: { level: 0, tone: "大凶", kind: "inauspicious" }
};

const STAR_MEANING = {
  生气: { traditional: "生气主活力与进取，是八宅里最旺的一路", measured: "传统上视为最有生气的方位" },
  天医: { traditional: "天医主健康与财源，灶得此方为天医灶", measured: "传统上视为与健康、饮食相关的吉方" },
  延年: { traditional: "延年主和合与长久，宜安床、宜起居", measured: "传统上视为与关系和稳定相关的吉方" },
  伏位: { traditional: "伏位是本命所在，主安稳", measured: "传统上视为平稳、无大起大落的方位" },
  祸害: { traditional: "祸害主口舌与琐碎损耗", measured: "传统上视为容易带来小摩擦的方位" },
  六煞: { traditional: "六煞主是非与感情牵扰", measured: "传统上视为容易带来纠纷的方位" },
  五鬼: { traditional: "五鬼主虚惊与破耗", measured: "传统上视为容易带来无谓消耗的方位" },
  绝命: { traditional: "绝命主损害，八宅中最忌", measured: "传统上视为最需回避的方位" }
};

const DIRECTION_BY_KEY = new Map(DIRECTIONS.map((item) => [item.key, item]));

/** 度数（0=北，顺时针）→ 八方位键。 */
export function degreeToDirection(degree) {
  const normalized = ((degree % 360) + 360) % 360;
  const index = Math.round(normalized / 45) % 8;
  return DIRECTIONS[index].key;
}

/** 八方位键 → 中文名。 */
export function directionLabel(key) {
  return DIRECTION_BY_KEY.get(key)?.label || key;
}

/* ---------------- 二十四山 ---------------- */

// 廿四山：每山 15°，子山居正北顺时针排布，与罗盘盘面同口径。
// 八宅吉凶仍按八宫判定不变；廿四山用于精细报点、坐向标注与交界提示。
export const MOUNTAIN_RING = [
  { name: "子", center: 0, gua: "坎", direction: "N" },
  { name: "癸", center: 15, gua: "坎", direction: "N" },
  { name: "丑", center: 30, gua: "艮", direction: "NE" },
  { name: "艮", center: 45, gua: "艮", direction: "NE" },
  { name: "寅", center: 60, gua: "艮", direction: "NE" },
  { name: "甲", center: 75, gua: "震", direction: "E" },
  { name: "卯", center: 90, gua: "震", direction: "E" },
  { name: "乙", center: 105, gua: "震", direction: "E" },
  { name: "辰", center: 120, gua: "巽", direction: "SE" },
  { name: "巽", center: 135, gua: "巽", direction: "SE" },
  { name: "巳", center: 150, gua: "巽", direction: "SE" },
  { name: "丙", center: 165, gua: "离", direction: "S" },
  { name: "午", center: 180, gua: "离", direction: "S" },
  { name: "丁", center: 195, gua: "离", direction: "S" },
  { name: "未", center: 210, gua: "坤", direction: "SW" },
  { name: "坤", center: 225, gua: "坤", direction: "SW" },
  { name: "申", center: 240, gua: "坤", direction: "SW" },
  { name: "庚", center: 255, gua: "兑", direction: "W" },
  { name: "酉", center: 270, gua: "兑", direction: "W" },
  { name: "辛", center: 285, gua: "兑", direction: "W" },
  { name: "戌", center: 300, gua: "乾", direction: "NW" },
  { name: "乾", center: 315, gua: "乾", direction: "NW" },
  { name: "亥", center: 330, gua: "乾", direction: "NW" },
  { name: "壬", center: 345, gua: "坎", direction: "N" }
];

export const MOUNTAIN_NAMES = MOUNTAIN_RING.map((m) => m.name);

/** 度数（0=北，顺时针）→ 二十四山。山界在 ±7.5°，跨界处归前一山。 */
export function degreeToMountain(degree) {
  const n = ((degree % 360) + 360) % 360;
  return MOUNTAIN_RING[Math.floor(((n + 7.5) % 360) / 15)];
}

/** 对山（坐↔向）：索引 +12，子↔午、癸↔丁…… */
export function oppositeMountain(name) {
  const idx = MOUNTAIN_RING.findIndex((m) => m.name === name);
  if (idx < 0) return null;
  return MOUNTAIN_RING[(idx + 12) % 24];
}

/** 坐向短语，如「坐癸向丁」。 */
export function mountainFacing(name) {
  const opp = oppositeMountain(name);
  return opp ? `坐${name}向${opp.name}` : "";
}

/**
 * 交界提示：距山界或宫界 2.4° 以内返回说明（如「癸/丑山交界」），否则 null。
 * 宫界（八方分界）会一并标出，因为跨宫吉凶可能翻转。
 */
export function boundaryNote(degree) {
  const n = ((degree % 360) + 360) % 360;
  const a = degreeToMountain(n - 2.4).name;
  const b = degreeToMountain(n + 2.4).name;
  if (a === b) return null;
  const d1 = degreeToDirection(n - 2.4);
  const d2 = degreeToDirection(n + 2.4);
  return d1 !== d2 ? `${a}/${b}山交界（跨${directionLabel(d1)}/${directionLabel(d2)}宫）` : `${a}/${b}山交界`;
}

/** 某点的廿四山明细：方位角、山名、交界提示。 */
export function markerMountainInfo(point, center, northAngle = 0) {
  const bearing = bearingFromCenter(point, center, northAngle);
  return { bearing, mountain: degreeToMountain(bearing), edge: boundaryNote(bearing) };
}

/** 朝向取值（廿四山名，或旧存档的八方位键）→ 八方位键，供星位判定。 */
export function facingValueToDirKey(value) {
  const m = MOUNTAIN_RING.find((item) => item.name === value);
  return m ? m.direction : value;
}

/** 朝向取值 → 显示名：廿四山显示「卯山」，旧八方位键显示「东」。 */
export function facingValueLabel(value) {
  const m = MOUNTAIN_RING.find((item) => item.name === value);
  return m ? `${m.name}山` : directionLabel(value);
}

// 旧存档的八方位键 → 该方位正中的廿四山（判定等价，便于统一到廿四山口径）
const DIR_CENTER_MOUNTAIN = { N: "子", NE: "艮", E: "卯", SE: "巽", S: "午", SW: "坤", W: "酉", NW: "乾" };

/** 归一化朝向取值：八方位键转成正中廿四山名，廿四山名原样通过。 */
export function normalizeFacingValue(value) {
  return MOUNTAIN_RING.some((item) => item.name === value) ? value : DIR_CENTER_MOUNTAIN[value] || value;
}

/* ---------------- 命卦 ---------------- */

const GUA_BY_NUMBER = { 1: "坎", 2: "坤", 3: "震", 4: "巽", 6: "乾", 7: "兑", 8: "艮", 9: "离" };

/**
 * 出生年 + 性别 → 命卦。
 * 公式：1900–1999 男 (100−yy) % 9、女 (yy−4) % 9；2000 起顺延 男 (99−yy) % 9、女 (yy+6) % 9。
 * 余数 0 作 9；余数 5 时男寄坤、女寄艮（通行做法）。
 */
export function lifeGua(birthYear, gender) {
  const year = Number(birthYear);
  if (!Number.isFinite(year) || year < 1900 || year > 2099) {
    throw new Error(`出生年份超出支持范围：${birthYear}`);
  }
  const yy = year % 100;
  const male = gender === "male";
  let remainder;
  if (year < 2000) {
    remainder = male ? (100 - yy) % 9 : (yy - 4) % 9;
  } else {
    remainder = male ? (99 - yy) % 9 : (yy + 6) % 9;
  }
  if (remainder < 0) remainder += 9;
  if (remainder === 0) remainder = 9;
  if (remainder === 5) remainder = male ? 2 : 8; // 五寄坤（男）/ 艮（女）

  const trigram = GUA_BY_NUMBER[remainder];
  const meta = TRIGRAMS[trigram];
  return {
    trigram,
    number: meta.number,
    group: meta.group,
    groupLabel: meta.group === "east" ? "东四命" : "西四命",
    direction: meta.direction,
    directionLabel: directionLabel(meta.direction)
  };
}

/**
 * 某命卦看八方，各得何星。
 * @returns {Array<{key,label,trigram,star,tone,level,kind}>}
 */
export function starMap(guaTrigram) {
  const sequence = STAR_SEQUENCE[guaTrigram];
  if (!sequence) throw new Error(`未知卦：${guaTrigram}`);

  const startIndex = DIRECTIONS.findIndex((item) => item.trigram === guaTrigram);
  const result = DIRECTIONS.map((item, offset) => {
    const step = (offset - startIndex + 8) % 8;
    const star = step === 0 ? "伏位" : STAR_CHARS[sequence[step - 1]];
    return {
      key: item.key,
      label: item.label,
      trigram: item.trigram,
      step,
      star,
      ...STAR_LEVEL[star]
    };
  });
  return result;
}

/** 某人吉方（生气/天医/延年/伏位），按吉的程度排序。 */
export function favorableDirections(guaTrigram) {
  return starMap(guaTrigram)
    .filter((item) => item.kind === "auspicious")
    .sort((a, b) => b.level - a.level);
}

/** 某人凶方（绝命/五鬼/六煞/祸害），按凶的程度排序。 */
export function unfavorableDirections(guaTrigram) {
  return starMap(guaTrigram)
    .filter((item) => item.kind === "inauspicious")
    .sort((a, b) => a.level - b.level);
}

/** 某方位对某命卦是什么星。 */
export function starAt(guaTrigram, directionKey) {
  return starMap(guaTrigram).find((item) => item.key === directionKey) || null;
}

/* ---------------- 点位判定 ---------------- */

// 点位分两类：位置型看「在哪个方位」，朝向型看「朝哪个方位」
const POINT_META = {
  stove: { label: "灶位", type: "position" },
  bedHead: { label: "床头", type: "facing" },
  bedRoom: { label: "卧室", type: "position" },
  mainDoor: { label: "入户门", type: "position" },
  sofa: { label: "沙发", type: "position" },
  laundry: { label: "洗衣机", type: "position" },
  bath: { label: "卫生间", type: "position" }
};

/**
 * 一个点位对某人的判定。
 * 灶位、卧室、卫生间这类「位置型」看所在方位；床头这类「朝向型」看朝向。
 */
export function judgePoint(guaTrigram, pointKey, directionKey) {
  const star = starAt(guaTrigram, directionKey);
  if (!star) return null;
  const meta = POINT_META[pointKey] || { label: pointKey, type: "position" };
  const where =
    meta.type === "facing"
      ? `${meta.label}朝${directionLabel(directionKey)}`
      : `${meta.label}在${directionLabel(directionKey)}`;
  const good = star.kind === "auspicious";
  return {
    point: pointKey,
    pointLabel: meta.label,
    direction: directionKey,
    directionLabel: directionLabel(directionKey),
    star: star.star,
    tone: star.tone,
    level: star.level,
    kind: star.kind,
    summary: {
      measured: `${where}，此方对本人属${star.star}（${star.tone}）。${STAR_MEANING[star.star].measured}。`,
      traditional: `${where}，得${star.star}，${STAR_MEANING[star.star].traditional}${good ? "，可用" : "，宜避"}。`
    }
  };
}

/* ---------------- 形煞规则 ---------------- */

// 缺角方位对应的人与事：兑位（西）在文档里被点明"不利夫妻感情、易口舌"
const CORNER_MEANING = {
  NW: { trigram: "乾", who: "男主人", note: "事业与决断" },
  SW: { trigram: "坤", who: "女主人", note: "家宅安稳" },
  E: { trigram: "震", who: "长子", note: "进取与行动" },
  SE: { trigram: "巽", who: "长女", note: "人际与柔和" },
  N: { trigram: "坎", who: "次子", note: "智谋与流动" },
  S: { trigram: "离", who: "次女", note: "名声与热情" },
  NE: { trigram: "艮", who: "少男", note: "根基与停顿" },
  W: { trigram: "兑", who: "少女与夫妻", note: "口舌与和睦" }
};

/**
 * 形煞检查器。每条规则只用「结构事实」判断，不依赖图像识别的置信度：
 * 结构事实由用户在标注层确认，或从房间关系推导。
 * reason 可以是静态对象，也可以是 (facts) => 对象，便于按实际方位生成文案。
 */
const hasExternal = (facts, type) =>
  Array.isArray(facts.externals) && facts.externals.some((e) => e.type === type);
const externalNote = (facts, type) =>
  (facts.externals || []).find((e) => e.type === type)?.note || "";
/** 外局标注的来冲方位（八方键），落点相对盘心推算。 */
const externalDir = (facts, type) =>
  (facts.externals || []).find((e) => e.type === type)?.dir || null;
/** 来冲方位的读法：西（酉山）。 */
function externalDirLabel(facts, type) {
  const dir = externalDir(facts, type);
  const mountain = (facts.externals || []).find((e) => e.type === type)?.mountain;
  if (!dir) return "";
  return mountain ? `${directionLabel(dir)}（${mountain}山）` : directionLabel(dir);
}
/** 受冲方判给该方位上落凶星的人；都吉或无从判断则全家都提。 */
function externalAffected(facts, people, type) {
  const dir = externalDir(facts, type);
  if (!dir || !Array.isArray(people) || people.length === 0) return "全家";
  const hit = people.filter((p) => starAt(p.trigram, dir)?.kind === "inauspicious");
  return (hit.length ? hit : people).map((p) => p.name);
}
export const SHA_RULES = [
  {
    id: "bath_nw",
    title: "卫生间在西北",
    when: (facts) => facts.bath === "NW",
    affected: () => "男主",
    reason: {
      traditional: "西北为乾位，象征男主人与事业；厕所属水、主泄，水浸乾位俗称「水淹天门」，对男主人的事业与身体状态不利。",
      measured: "西北在传统上对应家中男主人的位置，卫生间属水且主排泄，这个组合在八宅里被认为不太理想。"
    },
    remedies: [
      { tier: "best", text: "卫生间保持干燥、加强排风，长期不用时关门" },
      { tier: "best", text: "在卫生间柜内放置避水兽瓶，传统上用于化解水气过旺" },
      { tier: "alt", text: "若结构允许，改为干湿彻底分离或调整门向" }
    ]
  },
  {
    id: "stove_water",
    title: "灶与水盆相冲",
    when: (facts) => facts.stoveWaterConflict === true,
    affected: () => "全家",
    reason: {
      traditional: "灶属火、水盆属水，两者正对或紧邻为「水火相冲」，主家中易有口角与反复。",
      measured: "灶与水槽正对或贴得太近，日常使用上也会互相干扰（溅水、动线打结），传统上称为水火相冲。"
    },
    remedies: [
      { tier: "best", text: "调整灶与水盆的相对位置，改为同侧或错开至少一个操作台宽度" },
      { tier: "alt", text: "无法改动时，在两者之间放一块木质砧板或置物架作分隔" }
    ]
  },
  {
    id: "bath_door_faces_bed",
    title: "卫生间门正对床",
    when: (facts) => facts.bathDoorFacesBed === true,
    affected: () => "主卧使用者",
    reason: {
      traditional: "厕门对床，秽气直冲卧者，主睡眠不安、久则影响健康。",
      measured: "卫生间门正对床，湿气与异味容易直吹床铺，夜间使用也会互相打扰。"
    },
    remedies: [
      { tier: "best", text: "用衣柜或屏风遮挡视线，或将卫生间改为隐形门" },
      { tier: "alt", text: "门上贴荷花鲤鱼图，传统上用于化解秽气直冲；同时保持卫生间门常闭" }
    ]
  },
  {
    id: "door_faces_door",
    title: "主卧门正对入户门",
    when: (facts) => facts.bedroomDoorFacesMainDoor === true,
    affected: () => "主卧使用者",
    reason: {
      traditional: "主卧门与大门直冲，气不聚而直入直出，主休息不稳、家中难以藏风聚气。",
      measured: "入户门与主卧门在一条直线上，进门视线直达卧室，隐私与安静都受影响。"
    },
    remedies: [
      { tier: "best", text: "入户处增设屏风或玄关柜，形成转折" },
      { tier: "alt", text: "主卧门挂葫芦与五帝钱，门常闭" }
    ]
  },
  {
    id: "sofa_no_back",
    title: "沙发背后无靠",
    when: (facts) => facts.sofaNoBack === true,
    affected: () => "全家",
    reason: {
      traditional: "沙发无靠即「无靠山」，主遇事少助力、心不安稳。",
      measured: "沙发背后是通道或空场，坐着缺少安全感，也容易被走动干扰。"
    },
    remedies: [
      { tier: "best", text: "沙发后加矮柜、餐边柜或吧台作为靠山" },
      { tier: "alt", text: "换成一字型靠墙布局，或用高背沙发" }
    ]
  },
  {
    id: "corner_missing",
    title: "户型缺角",
    when: (facts) => Array.isArray(facts.missingCorners) && facts.missingCorners.length > 0,
    affected: () => "全家",
    reason: (facts) => {
      const parts = facts.missingCorners.map((key) => {
        const info = CORNER_MEANING[key] || { trigram: "—", who: "该方位", note: "" };
        return `${directionLabel(key)}属${info.trigram}位，对应${info.who}（${info.note}）`;
      });
      return {
        traditional: `缺角即该方位气场不全：${parts.join("；")}。方位不足，对应的人与事容易欠缺支撑。`,
        measured: `户型在${facts.missingCorners.map((key) => directionLabel(key)).join("、")}凹进，传统上认为该方位对应的人与事会缺一层支撑；实际使用上这里也常是采光或通风较弱的位置。`
      };
    },
    remedies: [
      { tier: "best", text: "在该方位放置对应卦牌（如西位用兑牌）或石敢当补角" },
      { tier: "alt", text: "该方位摆阔叶绿植或暖光照明，弱化凹进感" }
    ]
  },
  {
    id: "laundry_sw",
    title: "洗衣机在西南",
    when: (facts) => facts.laundry === "SW",
    affected: () => "女主",
    reason: {
      traditional: "西南为坤位，象征女主人；洗衣机属水且常动，置于坤位称「破宫」，对女主人不利。",
      measured: "西南在传统上对应女主人，洗衣机长期震动、进水排水，放在这个位置被认为扰动该方位。"
    },
    remedies: [
      { tier: "best", text: "条件允许时把洗衣机移到东侧或北侧阳台" },
      { tier: "alt", text: "无法移位时，在机身贴青龙牌，传统上用于镇水" }
    ]
  },
  {
    id: "bath_sw",
    title: "卫生间在西南",
    when: (facts) => facts.bath === "SW",
    affected: () => "女主",
    reason: {
      traditional: "西南为坤位，象征女主人与家中安稳；厕所属水主泄，压在坤位被视为扰动女主人。",
      measured: "西南在传统上对应女主人，卫生间湿气重又常关门，这个方位容易被忽视维护。"
    },
    remedies: [
      { tier: "best", text: "卫生间保持干燥、加强排风，门口加地垫吸水" },
      { tier: "alt", text: "柜内放一小盆白水晶或陶土摆件，传统上用于稳定该方位" }
    ]
  },
  {
    id: "kitchen_nw",
    title: "厨房在西北",
    when: (facts) => (facts.kitchen || facts.stove) === "NW",
    affected: () => "男主",
    reason: {
      traditional: "西北为乾位，属金，象征男主人；厨房属火，火克金，俗称「火烧天门」，对男主人的事业与状态不利。",
      measured: "西北在传统上对应男主人，厨房火气与油烟最重，这个组合被认为扰动该方位。"
    },
    remedies: [
      { tier: "best", text: "灶台尽量靠东侧或南侧墙，不把灶口正对西北" },
      { tier: "alt", text: "厨房保持通风、台面用浅色；西北角放陶瓷或黄玉摆件（以土泄火）" }
    ]
  },
  {
    id: "stove_same_as_door",
    title: "灶位与入户门同方",
    when: (facts) => Boolean(facts.stove) && facts.stove === facts.mainDoor,
    affected: () => "全家",
    reason: {
      traditional: "灶为养命之源，与大门同方，进门即见灶，古称「开门见灶，钱财多耗」。",
      measured: "进门视线直达灶台，动线也容易直冲厨房，传统上认为不利聚气。"
    },
    remedies: [
      { tier: "best", text: "入户与厨房之间加玄关柜或隔断，避免进门直视灶台" },
      { tier: "alt", text: "厨房门常闭，或用半透帘弱化视线" }
    ]
  },
  {
    id: "sharp_corner_visible",
    title: "阳台或窗外可见尖角",
    when: (facts) => facts.sharpCornerVisible === true,
    affected: () => "全家",
    reason: {
      traditional: "阳台或窗外正对楼栋尖角，形煞里称为尖角冲射，宜遮挡或缓解直视。",
      measured: "如果能从阳台或窗口直接看到邻近楼栋的尖角，传统上会把它视为需要处理的形煞；实际看不到时不必处理。"
    },
    remedies: [
      { tier: "best", text: "在能看到尖角的阳台或窗口放八卦镜或山海镇，正对尖角；实际看不到时不必放" },
      { tier: "alt", text: "不便摆放时，可用纱帘或阔叶绿植遮挡直视尖角的视线" }
    ]
  },
  // ---- 外局形峦：由用户在图外标注（路冲/反弓/天斩/割脚/其他） ----
  {
    id: "ext_road_rush",
    title: "路冲",
    when: (facts) => hasExternal(facts, "road_rush"),
    affected: (facts) => externalAffected(facts, null, "road_rush") || "全家",
    reason: (facts) => {
      const note = externalNote(facts, "road_rush");
      const dirText = externalDirLabel(facts, "road_rush");
      const from = dirText ? `来冲方位在${dirText}` : "直路正对本宅";
      return {
        traditional: `路直冲宅为「路冲」，${from}${note ? `（${note}）` : ""}，传统上认为宜在受冲一侧化解。`,
        measured: `门外或窗外正对直路，${from}${note ? `（${note}）` : ""}，实际使用上噪音、车灯与视线直冲都更明显。`
      };
    },
    remedies: [
      { tier: "best", text: "受冲一侧放石敢当或高大阔叶绿植，缓冲直冲视线" },
      { tier: "alt", text: "门窗加装厚帘或贴磨砂膜，减少直视" }
    ]
  },
  {
    id: "ext_counter_bow",
    title: "反弓",
    when: (facts) => hasExternal(facts, "counter_bow"),
    affected: (facts) => externalAffected(facts, null, "counter_bow") || "全家",
    reason: (facts) => {
      const note = externalNote(facts, "counter_bow");
      const dirText = externalDirLabel(facts, "counter_bow");
      const from = dirText ? `弓背朝向${dirText}` : "弧形背对本宅";
      return {
        traditional: `道路或水体呈反弓状背向本宅，${from}${note ? `（${note}）` : ""}，传统称「反弓煞」，认为气被带走、不聚。`,
        measured: `窗外道路或河道呈弧形背对本宅，${from}${note ? `（${note}）` : ""}，视野开阔但缺环抱感。`
      };
    },
    remedies: [
      { tier: "best", text: "反弓一侧放石敢当或阔叶植物，或以矮柜、绿植形成环抱" },
      { tier: "alt", text: "该侧窗帘常拉，弱化开阔背反的视线" }
    ]
  },
  {
    id: "ext_sky_slash",
    title: "天斩",
    when: (facts) => hasExternal(facts, "sky_slash"),
    affected: (facts) => externalAffected(facts, null, "sky_slash") || "全家",
    reason: (facts) => {
      const note = externalNote(facts, "sky_slash");
      const dirText = externalDirLabel(facts, "sky_slash");
      const from = dirText ? `夹缝正对${dirText}` : "夹缝正对本宅";
      return {
        traditional: `两楼夹缝正对本宅为「天斩煞」，${from}${note ? `（${note}）` : ""}，传统上认为风压与气场直切，宜遮挡。`,
        measured: `两栋楼之间的狭长缝隙正对窗户，${from}${note ? `（${note}）` : ""}，这里风压和穿堂风往往更明显。`
      };
    },
    remedies: [
      { tier: "best", text: "正对夹缝的窗口放八卦镜或山海镇，或摆高大阔叶植物遮挡" },
      { tier: "alt", text: "该窗用厚帘遮挡，日常少开正对夹缝的一扇" }
    ]
  },
  {
    id: "ext_cut_foot",
    title: "割脚",
    when: (facts) => hasExternal(facts, "cut_foot"),
    affected: (facts) => externalAffected(facts, null, "cut_foot") || "全家",
    reason: (facts) => {
      const note = externalNote(facts, "cut_foot");
      const dirText = externalDirLabel(facts, "cut_foot");
      const from = dirText ? `贴楼一侧在${dirText}` : "紧贴楼身";
      return {
        traditional: `道路或水体贴近楼身擦过为「割脚」，${from}${note ? `（${note}）` : ""}，传统上认为根基受扰。`,
        measured: `道路或水体贴楼太近，${from}${note ? `（${note}）` : ""}，低层住户的噪音、震动和隐私都会受影响。`
      };
    },
    remedies: [
      { tier: "best", text: "贴楼一侧加种绿植或设矮围栏形成缓冲；低层建议加装隔音帘" },
      { tier: "alt", text: "该侧摆放厚重柜体或屏风，弱化贴身压迫感" }
    ]
  },
  {
    id: "ext_other",
    title: "其他外局",
    when: (facts) => hasExternal(facts, "other"),
    affected: (facts) => externalAffected(facts, null, "other") || "全家",
    reason: (facts) => {
      const note = externalNote(facts, "other");
      const dirText = externalDirLabel(facts, "other");
      const where = dirText ? `位于${dirText}方向` : "见图上标注";
      return {
        traditional: `外局有一处需要注意：${note || "见图上标注"}，${where}。传统上认为外局先于内局，宜先缓解外患再调内景。`,
        measured: `图上标注了一处外局情况：${note || "见标注"}，${where}。是否需要处理以现场实际感受为准。`
      };
    },
    remedies: [
      { tier: "best", text: "以绿植、帘幕或屏风缓冲该方向的直视与压迫" },
      { tier: "alt", text: "现场确认实际影响程度，必要时再做处理" }
    ]
  }
];

const AFFECTED_PRONOUN = { 男主: "male", 女主: "female", 全家: "all", 主卧使用者: "bed" };

/**
 * 把「受影响的人」这句文案落成具体人名。
 * 文档里的说法是「男主」「女主」「男长辈」「女长辈」，这里按角色映射。
 */
function resolveAffected(spec, people) {
  if (typeof spec !== "string") return [];
  const role = AFFECTED_PRONOUN[spec];
  if (role === "all") return people.map((p) => p.name);
  if (role === "male") return people.filter((p) => p.gender === "male").slice(0, 1).map((p) => p.name);
  if (role === "female") return people.filter((p) => p.gender === "female").slice(0, 1).map((p) => p.name);
  if (role === "bed") return people.slice(0, 1).map((p) => p.name);
  return [];
}

/* ---------------- 主入口 ---------------- */

/**
 * 全屋堪舆分析。
 * @param {object} input
 *   people: [{ name, gender: "male"|"female", birthYear, role?: "男主"|"女主"|"长辈" }]
 *   facts:  { bath, stove, bedHead, bedRoom, mainDoor, sofaBack, laundry, missingCorners[],
 *             stoveWaterConflict, bathDoorFacesBed, bedroomDoorFacesMainDoor, sofaNoBack, cornerMissing }
 * @returns {object} 分人结论 + 形煞清单
 */
export function analyzeFengShui(input = {}) {
  const people = (input.people || [])
    .filter((p) => p && p.birthYear)
    .map((person) => {
      const gua = lifeGua(person.birthYear, person.gender);
      return {
        name: person.name || (person.gender === "male" ? "男主人" : "女主人"),
        gender: person.gender,
        birthYear: Number(person.birthYear),
        role: person.role || "",
        ...gua
      };
    });

  const facts = input.facts || {};

  // 分人：吉方、凶方、各点位判定
  const analyses = people.map((person) => {
    const points = {};
    for (const key of ["stove", "bedHead", "bedRoom", "mainDoor", "sofa", "laundry", "bath"]) {
      const direction = facts[key];
      if (direction) points[key] = judgePoint(person.trigram, key, direction);
    }
    return {
      ...person,
      favorable: favorableDirections(person.trigram),
      unfavorable: unfavorableDirections(person.trigram),
      points
    };
  });

  // 形煞
  const issues = [];
  for (const rule of SHA_RULES) {
    let hit = false;
    try {
      hit = Boolean(rule.when(facts));
    } catch {
      hit = false;
    }
    if (!hit) continue;
    const affectedSpec = rule.affected(facts, people);
    // affected 可以返回角色串（"男主"），也可以直接返回人名数组（外局按凶方点名）
    const affectedNames = Array.isArray(affectedSpec)
      ? affectedSpec
      : resolveAffected(affectedSpec, people);
    issues.push({
      id: rule.id,
      title: rule.title,
      affectedRole: affectedSpec,
      affected: affectedNames,
      reason: typeof rule.reason === "function" ? rule.reason(facts) : rule.reason,
      remedies: rule.remedies
    });
  }

  // 灶位对各人的吉凶，单独提炼（文档里最重要的两个判断之一）
  const stoveVerdicts = analyses
    .filter((person) => person.points.stove)
    .map((person) => ({
      name: person.name,
      trigram: person.trigram,
      star: person.points.stove.star,
      tone: person.points.stove.tone,
      kind: person.points.stove.kind,
      text: person.points.stove.summary.measured
    }));

  // 床位同理（另一条主线：健康）
  const bedVerdicts = analyses
    .filter((person) => person.points.bedHead)
    .map((person) => ({
      name: person.name,
      trigram: person.trigram,
      star: person.points.bedHead.star,
      tone: person.points.bedHead.tone,
      kind: person.points.bedHead.kind,
      text: person.points.bedHead.summary.measured
    }));

  return {
    people: analyses,
    issues,
    highlights: {
      stove: stoveVerdicts,
      bed: bedVerdicts
    },
    summary: {
      people: analyses.length,
      issues: issues.length,
      worstDirections: analyses.map((person) => ({
        name: person.name,
        direction: person.unfavorable[0]?.label,
        star: person.unfavorable[0]?.star
      }))
    }
  };
}

/** 双轨文案取值。默认 measured（克制口径）。 */
export function pickTone(text, tone = "measured") {
  if (!text) return "";
  return text[tone] || text.measured || "";
}

/* ---------------- 点位 → 方位 ---------------- */

/**
 * 某点相对罗盘中心的真实方位角（0=北，顺时针）。
 * 与画布朝向口径保持一致：canvasBearing（0=图纸上方，顺时针）− 指北针角度。
 */
export function bearingFromCenter(point, center, northAngle = 0) {
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  const canvasBearing = (Math.atan2(dx, -dy) * 180) / Math.PI;
  return (((canvasBearing - northAngle) % 360) + 360) % 360;
}

/** 某点落在八方位中的哪一个。 */
export function markerDirection(point, center, northAngle = 0) {
  return degreeToDirection(bearingFromCenter(point, center, northAngle));
}

/** 两个方位键之间的最小夹角（度）。 */
export function angleBetweenDirections(a, b) {
  const center = (key) => DIRECTIONS.find((item) => item.key === key)?.center ?? 0;
  const diff = Math.abs(center(a) - center(b)) % 360;
  return diff > 180 ? 360 - diff : diff;
}

/* ---------------- 整体评分 ---------------- */

// 形煞的扣分权重：西北厕、火烧天门这类结构性问题扣得重
export const ISSUE_WEIGHT = {
  bath_nw: 14,
  bath_sw: 10,
  kitchen_nw: 9,
  laundry_sw: 10,
  bath_door_faces_bed: 8,
  door_faces_door: 8,
  stove_water: 8,
  stove_same_as_door: 6,
  sofa_no_back: 5,
  corner_missing: 6,
  sharp_corner_visible: 4,
  ext_road_rush: 10,
  ext_counter_bow: 8,
  ext_sky_slash: 8,
  ext_cut_foot: 6,
  ext_other: 5
};

/**
 * 给整户打分（对应文档里客户问「能打多少分」）。
 * 只由可判定的结构事实与点位分布决定，不做吉凶承诺。
 */
export function scoreHouse({ issues = [], people = [], pointsCount = 0 } = {}) {
  let score = 100;
  const notes = [];
  let confidence = "高";

  // 可判定项不足时，分数越不能当真
  if (pointsCount < 2) {
    score -= 10;
    confidence = "低";
    notes.push("可判定项不足 2 处 −10");
  }

  for (const issue of issues) {
    const weight = ISSUE_WEIGHT[issue.id] ?? 6;
    score -= weight;
    notes.push(`${issue.title} −${weight}`);
  }

  // 主卧落在任何一位常住者的绝命/五鬼方，再扣一次
  for (const person of people) {
    const bed = person.points?.bedRoom;
    if (bed && (bed.star === "绝命" || bed.star === "五鬼")) {
      score -= 6;
      notes.push(`主卧在${person.name}的${bed.star}方 −6`);
    }
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const scale =
    score >= 85 ? "挺好" : score >= 70 ? "中等偏上" : score >= 55 ? "中等" : score >= 40 ? "中等偏下" : "偏下";
  // 可判定项不足时，等级只作参考，不给「上等」这种容易被当成结论的说法
  const grade = confidence === "低" ? `参考（可判定项不足，原评${scale}）` : scale;

  return { score, grade, notes, confidence };
}

const OPPOSITE_DIRECTION = {
  N: "S", S: "N", E: "W", W: "E",
  NE: "SW", SW: "NE", NW: "SE", SE: "NW"
};

/** 明财位：入户门的对角方位。 */
export function wealthDirection(facts = {}) {
  return facts.mainDoor ? OPPOSITE_DIRECTION[facts.mainDoor] || null : null;
}
