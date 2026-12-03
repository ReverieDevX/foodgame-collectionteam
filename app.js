"use strict";

const archiveEndpoint = "https://yx518.com/api/archive.do";
const catalogEndpoint = "https://h5.baochaojianghu.com/data/data.min.json";
const pageSize = 12;
const techniqueNames = {
  stirfry: "炒", bake: "烤", boil: "煮", steam: "蒸", fry: "炸", knife: "切",
};
const flavorNames = {
  Sweet: "甜", Sour: "酸", Spicy: "辣", Salty: "咸", Bitter: "苦", Tasty: "鲜",
};
const ownershipFilters = [["owned", "已拥有"], ["not-owned", "未拥有"]];
const tabs = {
  chefs: {
    title: "厨师档案",
    note: "游戏档案记录的厨师、修炼状态及装备。白菜菊花说明，厨师需满级满阶才会导入。",
    search: "搜索名称、编号或技法",
    columns: ["厨师", "持有", "修炼", "基础技法", "遗玉盘", "已绑定厨具", "已装备遗玉"],
    filters: [...ownershipFilters, ["trained", "已修炼"]],
  },
  recipes: {
    title: "菜谱档案",
    note: "查看档案记录的持有与专精状态，以及图鉴上的菜谱数值。",
    search: "搜索菜名、食材或口味",
    columns: ["菜谱", "持有", "专精", "基础售价", "技法需求", "口味", "单份食材"],
    filters: [...ownershipFilters, ["specialized", "已专精"]],
  },
  equips: {
    title: "已绑定厨具",
    note: "按厨师列出当前绑定的厨具。同款厨具可能出现在多个厨师身上。",
    search: "搜索厨具、厨师或技能",
    columns: ["厨具", "绑定厨师", "技能"],
    filters: [],
  },
  ambers: {
    title: "已装备遗玉",
    note: "按厨师列出档案中记录的已装备遗玉。",
    search: "搜索遗玉、厨师或技能",
    columns: ["遗玉", "装备厨师", "效果"],
    filters: [],
  },
  bonuses: {
    title: "账号加成",
    note: "显示游戏档案返回的装饰加成。",
    search: "搜索加成名称或数值",
    columns: ["项目", "档案数值"],
    filters: [],
  },
};

const byId = (id) => document.getElementById(id);
const tabButtons = [...document.querySelectorAll("[data-tab]")];
const form = byId("import-form");
const codeInput = byId("code");
const submitButton = byId("submit");
const clearButton = byId("clear");
const demoButton = byId("demo");
const searchInput = byId("search");
const filterInput = byId("filter");
let dashboard = null;
let currentArchive = null;
let currentArchiveIsDemo = false;
let activeTab = "chefs";
let page = 1;
let catalogRequest;


function statusCell(value, positive, negative) {
  const text = value === null ? "未提供" : value ? positive : negative;
  return { text, tag: true, positive: value === true };
}

function itemCell(catalog, id, fallback) {
  const item = catalog?.get(id);
  return {
    text: item?.name || fallback,
    detail: item?.galleryId ? `图鉴 #${item.galleryId} · ID ${id}` : `ID ${id}`,
  };
}

function catalogIndex(entries, idKey) {
  return new Map((Array.isArray(entries) ? entries : [])
    .filter((entry) => entry && recordId(entry[idKey]))
    .map((entry) => [recordId(entry[idKey]), entry]));
}

function loadCatalog() {
  if (!catalogRequest) {
    catalogRequest = fetch(catalogEndpoint, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(10000),
    })
      .then((response) => {
        if (!response.ok) throw new Error("图鉴读取失败");
        return response.json();
      })
      .then((source) => {
        if (!Array.isArray(source?.chefs) || !Array.isArray(source?.recipes)) {
          throw new Error("图鉴格式异常");
        }
        return {
          source,
          chefs: catalogIndex(source.chefs, "chefId"),
          recipes: catalogIndex(source.recipes, "recipeId"),
          equips: catalogIndex(source.equips, "equipId"),
          ambers: catalogIndex(source.ambers, "amberId"),
          amberSuits: catalogIndex(source.amberSuits, "suitId"),
          disks: catalogIndex(source.disks, "diskId"),
          skills: catalogIndex(source.skills, "skillId"),
          materials: catalogIndex(source.materials, "materialId"),
        };
      })
      .catch(() => {
        catalogRequest = null;
        return null;
      });
  }
  return catalogRequest;
}

async function requestArchive(code) {
  const url = new URL(archiveEndpoint);
  url.searchParams.set("token", code);
  let response;
  try {
    response = await fetch(url, {
      method: "GET",
      credentials: "omit",
      cache: "no-store",
      referrerPolicy: "no-referrer",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    throw new Error(error.name === "TimeoutError" ? "档案接口响应超时，请重试。" : "无法连接游戏档案接口，请检查网络后重试。");
  }
  if (!response.ok) {
    throw new Error(`档案接口返回 HTTP ${response.status}，请稍后重试。`);
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new Error("档案接口返回了无法读取的数据。");
  }
  if (payload?.ret !== "S") {
    throw new Error("游戏档案接口拒绝了此次导入，请检查校验码或在游戏里复制新码。");
  }

  let archive;
  try {
    archive = typeof payload.msg === "string" ? JSON.parse(payload.msg) : payload.msg;
  } catch {
    throw new Error("游戏档案内容无法解析。");
  }
  if (!Array.isArray(archive?.chefs) && !Array.isArray(archive?.recipes)) {
    throw new Error("游戏档案缺少可读取的厨师或菜谱记录。");
  }
  return archive;
}

function plainDescription(value) {
  return typeof value === "string"
    ? value.replace(/<br\s*\/?\s*>/gi, " · ").replace(/<[^>]+>/g, "").trim()
    : "";
}

function techniqueText(item) {
  if (!item) return "";
  return Object.entries(techniqueNames)
    .filter(([key]) => Number(item[key]) > 0)
    .map(([key, name]) => `${name} ${item[key]}`)
    .join(" · ");
}

function skillText(ids, catalog) {
  const skillIds = Array.isArray(ids) ? ids : [ids];
  return skillIds.map((id) => plainDescription(catalog?.skills.get(recordId(id))?.desc))
    .filter(Boolean)
    .join(" · ");
}


function bonusRows(data) {
  const bonus = data.decorationEffect;
  if (bonus === null || bonus === undefined || bonus === "") return [];
  if (Array.isArray(bonus)) {
    return bonus.map((value, index) => ({ cells: [`装饰加成 ${index + 1}`, bonusText(value)] }));
  }
  if (typeof bonus === "object") {
    return Object.entries(bonus).map(([key, value]) => ({
      cells: [techniqueNames[key] || key, bonusText(value)],
    }));
  }
  return [{ cells: ["装饰加成", bonusText(bonus)] }];
}

function bonusText(value) {
  if (value === null) return "未提供";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function buildDashboard(archive, catalog) {
  const result = { chefs: [], recipes: [], equips: [], ambers: [], bonuses: bonusRows(archive) };
  let ownedChefs = 0;
  let ownedRecipes = 0;
  for (const [id, record] of archiveRecords(archive.chefs)) {
    const chef = itemCell(catalog?.chefs, id, "厨师");
    const owned = recordStatus(record.got);
    const trained = recordStatus(record.ult);
    const equipId = recordId(record.equip);
    const amberIds = Array.isArray(record.ambers) ? record.ambers.map(recordId).filter(Boolean) : [];
    const equip = equipId ? itemCell(catalog?.equips, equipId, `厨具 #${equipId}`) : null;
    const amberNames = amberIds.map((amberId) => itemCell(catalog?.ambers, amberId, `遗玉 #${amberId}`).text);
    if (owned === true) ownedChefs++;

    result.chefs.push({
      owned,
      trained,
      cells: [
        chef,
        statusCell(owned, "已拥有", "未拥有"),
        statusCell(trained, "已修炼", "未修炼"),
        techniqueText(catalog?.chefs.get(id)),
        recordId(record.dlv) ?? "",
        equip?.text ?? "",
        amberNames.join(" · "),
      ],
    });
    if (owned === false) continue;
    if (equip) {
      result.equips.push({ cells: [equip, chef, skillText(catalog?.equips.get(equipId)?.skill, catalog)] });
    }
    for (const amberId of amberIds) {
      const item = catalog?.ambers.get(amberId);
      result.ambers.push({
        cells: [
          itemCell(catalog?.ambers, amberId, "遗玉"),
          chef,
          skillText(item?.skill, catalog) || plainDescription(item?.desc),
        ],
      });
    }
  }

  for (const [id, record] of archiveRecords(archive.recipes)) {
    const owned = recordStatus(record.got);
    const specialized = recordStatus(record.ex);
    const item = catalog?.recipes.get(id);
    const materials = (Array.isArray(item?.materials) ? item.materials : [])
      .map(({ material, quantity }) => `${catalog?.materials.get(recordId(material))?.name || `食材 #${material}`} × ${quantity}`)
      .join(" · ");
    if (owned === true) ownedRecipes++;
    result.recipes.push({
      owned,
      specialized,
      cells: [
        itemCell(catalog?.recipes, id, "菜谱"),
        statusCell(owned, "已拥有", "未拥有"),
        statusCell(specialized, "已专精", "未专精"),
        item?.price ?? "",
        techniqueText(item),
        flavorNames[item?.condiment] || item?.condiment || "",
        materials,
      ],
    });
  }

  result.counts = {
    "chef-count": Array.isArray(archive.chefs) ? ownedChefs : "—",
    "recipe-count": Array.isArray(archive.recipes) ? ownedRecipes : "—",
    "equip-count": Array.isArray(archive.chefs) ? result.equips.length : "—",
    "amber-count": Array.isArray(archive.chefs) ? result.ambers.length : "—",
  };
  return result;
}

function matchesFilter(row, filter) {
  if (filter === "owned") return row.owned === true;
  if (filter === "not-owned") return row.owned === false;
  if (filter === "trained") return row.trained === true;
  if (filter === "specialized") return row.specialized === true;
  return true;
}

function normalizedText(value) {
  return String(value).normalize("NFKC").toLowerCase();
}

function cellText(cell) {
  return typeof cell === "object" ? `${cell.text} ${cell.detail || ""}` : String(cell);
}

function renderCell(cell) {
  const td = document.createElement("td");
  if (typeof cell !== "object") {
    td.textContent = cell === "" ? "—" : String(cell);
    return td;
  }
  const label = document.createElement(cell.detail ? "strong" : "span");
  label.textContent = cell.text;
  if (cell.tag) label.className = cell.positive ? "tag yes" : "tag";
  td.append(label);
  if (cell.detail) {
    const detail = document.createElement("span");
    detail.className = "item-id";
    detail.textContent = cell.detail;
    td.append(detail);
  }
  return td;
}

function renderResults() {
  const rows = dashboard?.[activeTab] || [];
  const words = normalizedText(searchInput.value).trim().split(/\s+/).filter(Boolean);
  const filtered = rows.filter((row) => {
    if (!matchesFilter(row, filterInput.value)) return false;
    if (!words.length) return true;
    const haystack = normalizedText(row.cells.map(cellText).join(" "));
    return words.every((word) => haystack.includes(word));
  });
  const pages = Math.ceil(filtered.length / pageSize);
  page = Math.max(1, Math.min(page, pages));
  byId("table-wrap").hidden = filtered.length === 0;
  byId("pagination").hidden = filtered.length === 0;
  byId("empty").hidden = filtered.length > 0;

  if (!filtered.length) {
    byId("rows").replaceChildren();
    if (!dashboard) {
      byId("empty-title").textContent = "等待导入档案";
      byId("empty-note").textContent = "导入后即可查询，也可以先查看示例。";
    } else if (rows.length) {
      byId("empty-title").textContent = "没有符合条件的记录";
      byId("empty-note").textContent = "试试其他关键词或筛选条件。";
    } else {
      byId("empty-title").textContent = "档案中没有此类记录";
      byId("empty-note").textContent = "可以切换到其他分类继续查看。";
    }
    return;
  }

  const renderedRows = filtered.slice((page - 1) * pageSize, page * pageSize).map(({ cells }) => {
    const row = document.createElement("tr");
    row.append(...cells.map(renderCell));
    return row;
  });
  byId("rows").replaceChildren(...renderedRows);
  byId("page-summary").textContent = `共 ${filtered.length} 条 · 第 ${page} / ${pages} 页`;
  byId("prev").disabled = page === 1;
  byId("next").disabled = page === pages;
}

function openTab(key) {
  activeTab = key;
  const config = tabs[key];
  for (const button of tabButtons) {
    const selected = button.dataset.tab === key;
    button.setAttribute("aria-selected", selected);
    button.tabIndex = selected ? 0 : -1;
  }
  byId("results-panel").setAttribute("aria-labelledby", `tab-${key}`);
  byId("list-title").textContent = config.title;
  byId("list-note").textContent = config.note;
  searchInput.value = "";
  searchInput.placeholder = config.search;
  searchInput.disabled = !dashboard;
  filterInput.replaceChildren(...[["", "全部状态"], ...config.filters].map(([value, label]) => new Option(label, value)));
  filterInput.hidden = config.filters.length === 0;
  filterInput.disabled = !dashboard;
  byId("columns").replaceChildren(...config.columns.map((label) => {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = label;
    return th;
  }));
  page = 1;
  renderResults();
}

function showStatus(message, kind = "") {
  const status = byId("import-status");
  status.textContent = message;
  status.dataset.kind = kind;
}

function showDashboard(source, catalog, demo = false, eventName = "archivechange", trainingChanged = false) {
  dashboard = source ? buildDashboard(source, catalog) : null;
  currentArchive = source;
  currentArchiveIsDemo = demo;
  byId("archive-state").textContent = !dashboard ? "尚未导入" : demo ? "正在查看示例" : "档案已导入";
  for (const id of ["chef-count", "recipe-count", "equip-count", "amber-count"]) {
    byId(id).textContent = dashboard?.counts[id] ?? "—";
  }
  renderAccountTraining(source, catalog);
  if (eventName === "archivechange") openTab("chefs");
  else renderResults();
  window.dispatchEvent(new CustomEvent(eventName, { detail: { trainingChanged } }));
}

function updateArchiveChef(chefId, changes, catalog) {
  const record = archiveRecords(currentArchive?.chefs).find(([id]) => id === chefId)?.[1];
  if (recordStatus(record?.got) !== true) return;
  if (!currentArchiveIsDemo && saveAccountChefChanges(chefId, record, changes, catalog)) return;
  const movingUnique = collectionEquipBit(changes.equip);
  const chefs = currentArchive.chefs.map((chef) => {
    if (recordId(chef?.id) === chefId) return { ...chef, ...changes };
    if (movingUnique && recordId(chef?.equip) === recordId(changes.equip)) return { ...chef, equip: 0 };
    return chef;
  });
  showDashboard({ ...currentArchive, chefs }, catalog, currentArchiveIsDemo, "loadoutchange");
}

function showDemoArchive() {
  const sampleArchive = {
    chefs: [
      { id: 6, got: "是", ult: "是", equip: 2, dlv: 3, ambers: [2] },
      { id: 7001, got: "是", ult: "否", equip: 2, dlv: 1, ambers: [] },
    ],
    recipes: [{ id: 2, got: "是", ex: "是" }, { id: 7002, got: "是", ex: "否" }],
    decorationEffect: "8%",
  };
  const sampleCatalog = {
    chefs: catalogIndex([
      { chefId: 6, galleryId: "006", name: "熊麓", stirfry: 61, fry: 185, knife: 123 },
      { chefId: 7001, name: "示例厨师", steam: 30, boil: 28 },
    ], "chefId"),
    recipes: catalogIndex([
      { recipeId: 2, galleryId: "002", name: "鸡汤", price: 9, boil: 12, condiment: "Tasty", materials: [{ material: 7, quantity: 2 }] },
      { recipeId: 7002, name: "示例菜谱", price: 18, steam: 22, condiment: "Salty" },
    ], "recipeId"),
    equips: catalogIndex([{ equipId: 2, name: "银烤叉", skill: [19] }], "equipId"),
    ambers: catalogIndex([{ amberId: 2, name: "炽地玉", desc: "炒技法加成" }], "amberId"),
    skills: catalogIndex([{ skillId: 19, desc: "烤技法加成" }], "skillId"),
    materials: catalogIndex([{ materialId: 7, name: "鸡肉" }], "materialId"),
  };
  showDashboard(sampleArchive, sampleCatalog, true);
  showStatus("正在查看模拟档案。");
}

for (const [index, button] of tabButtons.entries()) {
  button.addEventListener("click", () => openTab(button.dataset.tab));
  button.addEventListener("keydown", (event) => {
    const end = tabButtons.length - 1;
    const destination = {
      ArrowLeft: index === 0 ? end : index - 1,
      ArrowRight: index === end ? 0 : index + 1,
      Home: 0,
      End: end,
    }[event.key];
    if (destination === undefined) return;
    event.preventDefault();
    tabButtons[destination].focus();
    openTab(tabButtons[destination].dataset.tab);
  });
}

function resetPage() {
  page = 1;
  renderResults();
}

searchInput.addEventListener("input", resetPage);
filterInput.addEventListener("change", resetPage);
byId("prev").addEventListener("click", () => {
  page--;
  renderResults();
});
byId("next").addEventListener("click", () => {
  page++;
  renderResults();
});
openTab("chefs");
