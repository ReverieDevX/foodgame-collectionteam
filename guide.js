"use strict";

const guideGroups = [
  ["厨艺与装备", [
    { key: "recipes", title: "菜谱", id: "recipeId", columns: ["rarity", "price", "techniques", "origin"] },
    { key: "chefs", title: "厨师", id: "chefId", columns: ["rarity", "techniques", "skill", "origin"] },
    { key: "equips", title: "厨具", id: "equipId", columns: ["rarity", "skill", "origin"] },
    { key: "ambers", title: "遗玉", id: "amberId", columns: ["rarity", "skill", "origin"] },
    { key: "amberSuits", title: "遗玉套装", id: "suitId", columns: ["requireNum", "skill"] },
    { key: "disks", title: "遗玉盘", id: "diskId", columns: ["maxLevel", "info"] },
    { key: "condiments", title: "调料", id: "condimentId", columns: ["rarity", "skill", "origin"] },
    { key: "skills", title: "技能", id: "skillId", name: "desc", columns: ["skillCondition"] },
  ]],
  ["经营与收集", [
    { key: "materials", title: "食材", id: "materialId", columns: ["origin"] },
    { key: "maps", title: "采集地点", columns: ["time", "materials"] },
    { key: "decorations", title: "装修", id: "id", columns: ["position", "suit", "origin"] },
    { key: "quests", title: "任务", id: "questId", name: "goal", columns: ["type", "rewards"] },
    { key: "guests", title: "贵客", columns: ["gifts"] },
    { key: "invitationGuests", title: "宴会贵客", columns: ["gifts"] },
    { key: "combos", title: "后厨合成", id: "recipeId", columns: ["recipes"] },
  ]],
  ["规则与更新", [
    { key: "rules", title: "计算规则", id: "Id", name: "Title", columns: ["Group", "ChefNumLimit", "CookbookRarityLimit"] },
    { key: "buffs", title: "增益", id: "buffId", name: "desc", columns: ["conditionType", "lastRounds"] },
    { key: "intents", title: "意图", id: "intentId", name: "desc", columns: ["effectType", "effectValue"] },
    { key: "activities", title: "活动", id: "id", columns: [] },
    { key: "history", title: "图鉴更新记录", name: "content", columns: ["date"] },
  ]],
];

const guideLabels = {
  rarity: "星级", price: "基础售价", exPrice: "专精加价", techniques: "技法",
  origin: "来源", unlock: "解锁条件", time: "时长", limit: "份数上限", condiment: "口味",
  materials: "食材", guests: "相关贵客", gift: "奖励", gifts: "来访菜谱与礼物",
  skill: "技能", ultimateSkillList: "修炼技能", ultimateGoal: "修炼目标",
  baseChefId: "基础厨师 ID", disk: "遗玉盘 ID", diskDesc: "遗玉盘说明",
  meat: "采集肉", fish: "采集鱼", veg: "采集菜", creation: "采集面",
  sweet: "甜", sour: "酸", spicy: "辣", salty: "咸", bitter: "苦", tasty: "鲜",
  amberSuitId: "遗玉套装", baseAmber: "基础遗玉", amplification: "增幅",
  requireNum: "套装所需件数", maxLevel: "最高等级", info: "孔位编码",
  skillCondition: "生效范围", effect: "效果", condition: "条件", cal: "计算方式", value: "数值",
  isGlobalQuanJiFa: "全体全技法", isQiXiaJiFa: "己方技法",
  position: "装修位置", suit: "装修套装", suitGold: "套装金币",
  gold: "金币", tipMin: "最低小费", tipMax: "最高小费", tipTime: "小费间隔",
  rewards: "任务奖励", preId: "前置任务 ID", questIdDisp: "显示编号", conditions: "任务条件",
  recipes: "合成所需菜谱", type: "类型", name: "名称", quantity: "数量", season: "季节加成数值",
  desc: "描述", tags: "标签编号", itemType: "物品类型", date: "更新日期",
  conditionType: "条件类型", conditionValue: "条件值", effectType: "效果类型",
  effectValue: "效果数值", lastRounds: "持续回合",
  Group: "分组", ChefNumLimit: "厨师人数上限", CookbookRarityLimit: "菜谱星级限制",
  GuestType: "贵客类型", Satiety: "饱腹度", IntentList: "意图配置", MaterialsEffect: "食材配置",
  MaterialID: "食材", Effect: "数值", EnableChefTags: "允许厨师标签",
  DisableChefSkillEffect: "禁用厨师技能", DisableCondimentEffect: "禁用调料",
  DisableCookbookRank: "禁用品阶", DisableDecorationEffect: "禁用装修加成",
  DisableEquipSkillEffect: "禁用厨具技能", DisableMultiCookbook: "禁用多份菜谱",
  SatisfyDeductValue: "满足度扣减值", SatisfyExtraValue: "满足度额外值",
  SatisfyRewardType: "满足度奖励类型", Hide: "隐藏",
  ...techniqueNames,
};

const guideEnums = {
  Self: "自身", Global: "全体", Partial: "上场", Next: "下一位",
  Stirfry: "炒", Bake: "烤", Boil: "煮", Steam: "蒸", Fry: "炸", Knife: "切",
  Abs: "固定值", Percent: "百分比",
};
const guideCategories = new Map(guideGroups.flatMap(([, categories]) => categories.map((category) => [category.key, category])));
const guideSearch = byId("guide-search");
const guideRarity = byId("guide-rarity");
const guideCategorySelect = byId("guide-category");
const guideButtons = new Map();
const guideRowCache = new Map();
const guidePageSize = 12;
let guideCatalog;
let guideState = "idle";
let guideCategory = "recipes";
let guidePage = 1;

function guideLabel(key) {
  return Object.hasOwn(guideLabels, key) ? guideLabels[key] : key;
}

function namedReference(index, value, label) {
  return index?.get(recordId(value))?.name || (value ? `${label} #${value}` : "");
}

function guideDuration(value) {
  if (!Number.isFinite(value) || value < 0) return String(value);
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor(value % 3600 / 60);
  const seconds = value % 60;
  return [
    hours ? `${hours} 小时` : "",
    minutes ? `${minutes} 分` : "",
    seconds || !value ? `${seconds} 秒` : "",
  ].filter(Boolean).join(" ");
}

function guideMaterials(value, entry, category, detailed) {
  if (category === "recipes") {
    return value.map(({ material, quantity }) =>
      `${namedReference(guideCatalog.materials, material, "食材")} × ${quantity}`
    ).join("、");
  }
  if (!detailed) return value.map(({ name }) => name).filter(Boolean).join("、");
  return value.map(({ name, skill, quantity, season }) => {
    const quantities = (quantity || []).map((range, index) => {
      const period = entry.time?.[index];
      const rangeText = Array.isArray(range) ? range.join("–") : String(range);
      const seasonText = season?.[index] ? `（季节加成 ${season[index]}）` : "";
      return `${period == null ? "" : guideDuration(period) + " / "}${rangeText}${seasonText}`;
    });
    return `${name}（采集技法 ${skill ?? "—"}）${quantities.length ? " · " + quantities.join("、") : ""}`;
  }).join("\n");
}

function formatGuideValue(key, value, entry, category, detailed = false) {
  if (value == null || value === "") return "";
  if (key === "rarity") return `${value} 星`;
  if (key === "techniques") return techniqueText(entry);
  if (key === "time") return Array.isArray(value) ? value.map(guideDuration).join("、") : guideDuration(value);
  if (key === "condiment") return flavorNames[value] || String(value);
  if (key === "skill" || key === "ultimateSkillList") {
    return (Array.isArray(value) ? value : [value])
      .map((id) => plainDescription(guideCatalog.skills.get(recordId(id))?.desc) || (id ? `技能 #${id}` : ""))
      .filter(Boolean).join("、");
  }
  if (key === "amberSuitId") return namedReference(guideCatalog.amberSuits, value, "套装");
  if (key === "baseAmber") return namedReference(guideCatalog.ambers, value, "遗玉");
  if (key === "MaterialID") return namedReference(guideCatalog.materials, value, "食材");
  if (key === "materials" && Array.isArray(value)) return guideMaterials(value, entry, category, detailed);
  if (key === "recipes" && Array.isArray(value)) {
    return value.map((id) => namedReference(guideCatalog.recipes, id, "菜谱")).join("、");
  }
  if (key === "guests" && Array.isArray(value)) return [...new Set(value.map(({ guest }) => guest))].join("、");
  if (key === "gifts" && Array.isArray(value)) {
    return value.map(({ recipe, recipeId, antique, gift }) =>
      [recipe || namedReference(guideCatalog.recipes, recipeId, "菜谱"), gift || antique].filter(Boolean).join(" · ")
    ).join(detailed ? "\n" : "、");
  }
  if (key === "rewards" && Array.isArray(value)) {
    return value.map(({ name, quantity }) => quantity ? `${name} × ${quantity}` : name).join("、");
  }
  if (Array.isArray(value)) {
    const parts = value.map((item) => formatGuideValue("", item, entry, category, detailed)).filter(Boolean);
    return parts.join(detailed && value.some((item) => typeof item === "object") ? "\n" : "、");
  }
  if (typeof value === "object") {
    return Object.entries(value).map(([field, item]) => {
      const text = formatGuideValue(field, item, entry, category, detailed);
      return text ? `${guideLabel(field)} ${text}` : "";
    }).filter(Boolean).join(" · ");
  }
  if (typeof value === "boolean") return value ? "是" : "否";
  const text = plainDescription(String(value));
  return Object.hasOwn(guideEnums, text) ? guideEnums[text] : text;
}

function buildGuideRows(category) {
  if (guideRowCache.has(category.key)) return guideRowCache.get(category.key);
  const rows = (guideCatalog.source[category.key] || []).map((entry, index) => {
    const id = entry[category.id];
    const reference = category.key === "combos" ? guideCatalog.recipes.get(recordId(id)) : null;
    const fallbackName = category.key === "combos" ? "合成菜谱" : category.title;
    const name = plainDescription(reference?.name || entry[category.name || "name"]) || `${fallbackName} #${id ?? index + 1}`;
    const gallery = entry.galleryId || reference?.galleryId;
    const subtitle = [gallery ? `图鉴 #${gallery}` : "", id == null ? "" : `ID ${id}`].filter(Boolean).join(" · ");
    const columns = category.columns.map((key) => formatGuideValue(key, entry[key] ?? (key === "techniques" ? true : ""), entry, category.key));
    const skipFields = new Set([category.id, category.name || "name", "galleryId", "icon"]);
    const fields = Object.entries(entry).filter(([key]) => !skipFields.has(key))
      .map(([key, value]) => [guideLabel(key), formatGuideValue(key, value, entry, category.key, true)])
      .filter(([, value]) => value && value !== "-");
    const searchable = normalizedText([name, subtitle, ...columns, ...fields.flat()].join(" "));
    return { index, name, subtitle, columns, fields, searchable, rarity: String(entry.rarity ?? "") };
  });
  guideRowCache.set(category.key, rows);
  return rows;
}

function createGuideRow(record, hasDetails) {
  const row = document.createElement("tr");
  const titleCell = document.createElement("td");
  const detailId = `guide-record-${record.index}`;
  const label = document.createElement(hasDetails && record.fields.length ? "button" : "strong");
  label.textContent = record.name;
  const nodes = [row];
  if (label.tagName === "BUTTON") {
    label.type = "button";
    label.className = "guide-name";
    label.setAttribute("aria-expanded", "false");
    label.setAttribute("aria-controls", detailId);
    const detail = document.createElement("tr");
    detail.id = detailId;
    detail.className = "guide-detail";
    detail.hidden = true;
    const detailCell = document.createElement("td");
    detailCell.colSpan = record.columns.length + 1;
    detail.append(detailCell);
    label.addEventListener("click", () => {
      detail.hidden = !detail.hidden;
      label.setAttribute("aria-expanded", String(!detail.hidden));
      if (detailCell.children.length) return;
      const list = document.createElement("dl");
      for (const [key, value] of record.fields) {
        const field = document.createElement("div");
        const term = document.createElement("dt");
        const description = document.createElement("dd");
        term.textContent = key;
        description.textContent = value;
        if (value.includes("\n") || value.length > 90) field.className = "guide-wide";
        field.append(term, description);
        list.append(field);
      }
      detailCell.append(list);
    });
    nodes.push(detail);
  }
  titleCell.append(label);
  if (record.subtitle) {
    const subtitle = document.createElement("span");
    subtitle.className = "item-id";
    subtitle.textContent = record.subtitle;
    titleCell.append(subtitle);
  }
  row.append(titleCell, ...record.columns.map((text) => {
    const cell = renderCell(text);
    cell.classList.add("guide-cell-wrap");
    return cell;
  }));
  return nodes;
}

function renderGuide() {
  const category = guideCategories.get(guideCategory);
  const ready = guideState === "ready";
  const rows = ready ? buildGuideRows(category) : [];
  const terms = normalizedText(guideSearch.value).trim().split(/\s+/).filter(Boolean);
  const rarity = guideRarity.value;
  const results = rows.filter((row) => (!rarity || row.rarity === rarity) && terms.every((term) => row.searchable.includes(term)));
  const pages = Math.ceil(results.length / guidePageSize);
  guidePage = Math.max(1, Math.min(guidePage, pages));
  byId("guide-table-wrap").hidden = !results.length;
  byId("guide-pagination").hidden = !results.length;
  byId("guide-empty").hidden = !!results.length;
  byId("guide-retry").hidden = guideState !== "error";
  guideSearch.disabled = !ready;
  guideRarity.disabled = !ready;

  if (!results.length) {
    byId("guide-rows").replaceChildren();
    const message = guideState === "error" ? "无法加载公开图鉴，请检查网络后重试。"
      : !ready ? "正在加载公开图鉴…"
        : rows.length ? "没有找到符合条件的条目。" : "图鉴中暂时没有此类条目。";
    byId("guide-message").textContent = message;
    return;
  }

  const start = (guidePage - 1) * guidePageSize;
  byId("guide-rows").replaceChildren(...results.slice(start, start + guidePageSize)
    .flatMap((record) => createGuideRow(record, category.columns.length > 0)));
  byId("guide-summary").textContent = `共 ${results.length} 条 · 第 ${guidePage} / ${pages} 页`;
  byId("guide-prev").disabled = guidePage === 1;
  byId("guide-next").disabled = guidePage === pages;
}

function selectGuideCategory(key) {
  guideCategory = key;
  guideCategorySelect.value = key;
  guidePage = 1;
  guideSearch.value = "";
  const category = guideCategories.get(key);
  const hasDetails = !!category.columns.length;
  for (const [name, { button }] of guideButtons) {
    button.setAttribute("aria-pressed", String(name === key));
  }
  byId("guide-list-title").textContent = category.title;
  byId("guide-list-note").textContent = hasDetails ? "点开条目名称查看详情。" : "";
  guideSearch.placeholder = `搜索${category.title}或编号`;
  byId("guide-columns").replaceChildren(...[category.title, ...category.columns.map(guideLabel)].map((name) => {
    const cell = document.createElement("th");
    cell.scope = "col";
    cell.textContent = name;
    return cell;
  }));
  const rarities = [...new Set((guideCatalog?.source[key] || []).map((entry) => entry.rarity).filter(Number.isFinite))]
    .sort((a, b) => a - b);
  guideRarity.hidden = rarities.length === 0;
  guideRarity.replaceChildren(new Option("全部星级", ""), ...rarities.map((value) => new Option(`${value} 星`, String(value))));
  renderGuide();
}

async function openGuide() {
  if (guideState === "ready" || guideState === "loading") return;
  guideState = "loading";
  renderGuide();
  const catalog = await loadCatalog();
  if (!catalog) {
    guideState = "error";
    renderGuide();
    return;
  }
  guideCatalog = catalog;
  for (const [key, { count }] of guideButtons) {
    count.textContent = (catalog.source[key]?.length ?? 0).toLocaleString("zh-CN");
  }
  guideState = "ready";
  selectGuideCategory(guideCategory);
}

function renderMode() {
  const views = { account: "账号档案", guide: "游戏图鉴", amber: "厨师", collection: "采集配队" };
  const requested = location.hash === "#chefs" ? "amber" : location.hash.slice(1);
  const view = Object.hasOwn(views, requested) ? requested : "account";
  for (const name of Object.keys(views)) {
    byId(`${name}-view`).hidden = name !== view;
    byId(`${name}-link`).setAttribute("aria-current", name === view ? "page" : "false");
  }
  byId("archive-state").hidden = view !== "account";
  document.title = `${views[view]} · 爆炒江湖`;
  if (view === "guide" && guideState === "idle") openGuide();
  if (view === "amber" || view === "collection") window.dispatchEvent(new Event(`${view}view`));
}

for (const [label, categories] of guideGroups) {
  const group = document.createElement("div");
  group.className = "guide-group";
  const heading = document.createElement("h2");
  heading.textContent = label;
  group.append(heading);
  const options = document.createElement("optgroup");
  options.label = label;
  for (const { key, title } of categories) {
    const button = document.createElement("button");
    button.type = "button";
    const count = document.createElement("span");
    count.className = "guide-count";
    button.append(title, count);
    button.addEventListener("click", () => selectGuideCategory(key));
    guideButtons.set(key, { button, count });
    group.append(button);
    options.append(new Option(title, key));
  }
  byId("guide-categories").append(group);
  guideCategorySelect.append(options);
}

guideCategorySelect.addEventListener("change", () => selectGuideCategory(guideCategorySelect.value));
for (const filter of [guideSearch, guideRarity]) {
  filter.addEventListener(filter === guideSearch ? "input" : "change", () => {
    guidePage = 1;
    renderGuide();
  });
}
byId("guide-prev").addEventListener("click", () => {
  guidePage--;
  renderGuide();
});
byId("guide-next").addEventListener("click", () => {
  guidePage++;
  renderGuide();
});
byId("guide-retry").addEventListener("click", openGuide);
window.addEventListener("hashchange", renderMode);
selectGuideCategory(guideCategory);
renderMode();
