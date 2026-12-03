"use strict";

const amberSearch = byId("amber-search");
const amberScope = byId("amber-scope");
const chefSort = byId("chef-sort");
const chefSortDirection = byId("chef-sort-direction");
const chefSortFields = {
  gallery: "图鉴编号", name: "名称", rarity: "星级", ...techniqueNames,
  meat: "肉采集点", creation: "面采集点", veg: "菜采集点", fish: "鱼采集点",
  diskLevel: "心法盘等级", equipment: "厨具", trained: "修炼状态", owned: "是否拥有",
};
const chefSortCollator = new Intl.Collator("zh-CN", { numeric: true });
let chefSortDescending = false;
const amberPageSize = 12;
let amberCatalog;
let amberState = "idle";
let amberPage = 1;

function renderChefDiskLevel(chef, disk, record, owned) {
  const level = archiveLevel(record);
  const label = document.createElement(owned && disk ? "label" : "span");
  label.className = "disk-level";
  if (label.tagName !== "LABEL") {
    label.textContent = disk ? `盘级上限 ${disk.maxLevel}` : "盘级 —";
    return label;
  }
  const select = document.createElement("select");
  select.id = `chef-disk-level-${chef.chefId}`;
  select.setAttribute("aria-label", `${chef.name}心法盘等级`);
  select.replaceChildren(...chefDiskLevelOptions(disk, level));
  select.value = String(level ?? 0);
  select.addEventListener("change", () => {
    updateArchiveChef(chef.chefId, { dlv: Number(select.value) }, amberCatalog);
    byId(select.id)?.focus();
  });
  label.append("盘级", select, ` / ${disk.maxLevel}`);
  return label;
}

function renderChefTraining(chef, record, owned) {
  const trained = recordStatus(record?.ult) === true;
  if (!owned || !chefTrainingSkills(amberCatalog, chef).length) {
    const status = document.createElement("span");
    status.className = trained ? "tag yes" : "tag";
    status.textContent = record ? (trained ? "已修炼" : "未修炼") : "图鉴资料";
    return status;
  }
  const select = document.createElement("select");
  select.id = `chef-training-${chef.chefId}`;
  select.className = "chef-training-select";
  select.setAttribute("aria-label", `${chef.name}修炼状态`);
  select.replaceChildren(new Option("未修炼", "no"), new Option("已修炼", "yes"));
  select.value = trained ? "yes" : "no";
  select.addEventListener("change", () => {
    updateArchiveChef(chef.chefId, { ult: select.value === "yes" }, amberCatalog);
    byId(select.id)?.focus();
  });
  return select;
}

function renderDiskCard(chef, disk, record) {
  const card = document.createElement("article");
  card.className = "chef-disk-card";
  const heading = document.createElement("div");
  heading.className = "disk-chef";
  const name = document.createElement("h3");
  name.textContent = chef.name;
  const subtitle = document.createElement("span");
  subtitle.className = "item-id";
  subtitle.textContent = `图鉴 #${chef.galleryId || chef.chefId} · ${chef.rarity} 星`;
  const owned = recordStatus(record?.got) === true;
  const currentLevel = archiveLevel(record);
  const identity = document.createElement("div");
  identity.append(name, subtitle);
  heading.append(identity);
  const base = chefWithGatheringPoints(chef, record?.gatherPoints);
  const gathering = document.createElement("div");
  gathering.className = "chef-base-gathering";
  gathering.setAttribute("role", "group");
  gathering.setAttribute("aria-label", "基础采集点数");
  for (const [key, label] of Object.entries(gatherFields)) {
    const points = document.createElement("span");
    points.textContent = `${label} ${Number(base[key]) || 0}`;
    gathering.append(points);
  }
  const info = document.createElement("div");
  info.className = "chef-card-info";
  info.append(renderChefDiskLevel(chef, disk, record, owned), renderChefTraining(chef, record, owned));
  heading.append(info);
  const equip = amberCatalog.equips.get(recordId(record?.equip));
  const equipment = document.createElement("div");
  equipment.className = "chef-card-equipment";
  const equipLabel = document.createElement("div");
  const equipTitle = document.createElement("span");
  const equipName = document.createElement("strong");
  equipTitle.className = "item-id";
  equipTitle.textContent = "厨具";
  equipName.textContent = equip?.name || (recordId(record?.equip) ? `厨具 #${record.equip}` : "未装备");
  equipLabel.append(equipTitle, equipName);
  const equipEffect = skillText(equip?.skill, amberCatalog);
  if (equipEffect) {
    const detail = document.createElement("span");
    detail.className = "item-id";
    detail.textContent = equipEffect;
    equipLabel.append(detail);
  }
  equipment.append(equipLabel);
  if (owned) {
    const edit = document.createElement("button");
    edit.type = "button";
    edit.className = "button secondary";
    edit.id = `change-chef-${chef.chefId}`;
    edit.textContent = "编辑厨师";
    edit.addEventListener("click", () => openChefProfile(chef, record, disk));
    identity.append(edit);
    const swap = document.createElement("button");
    swap.type = "button";
    swap.className = "button secondary";
    swap.id = `change-chef-equip-${chef.chefId}`;
    swap.textContent = "更换厨具";
    swap.addEventListener("click", () => openChefProfile(chef, record, disk, true));
    equipment.append(swap);
  }
  card.append(heading, gathering, equipment);

  const slots = document.createElement("div");
  slots.className = "disk-slot-grid";
  const jades = archiveJades(amberCatalog, record);
  const effects = baseLoadoutEffects(amberCatalog, chef, { equip, ambers: jades, trained: recordStatus(record?.ult) === true });
  const effectiveLevel = effectiveDiskLevel(chef, currentLevel || 1, effects);
  diskLayout(disk).forEach((color, index) => {
    const slot = document.createElement("div");
    slot.className = `disk-slot disk-tone-${color}`;
    const jade = jades[index];
    const jadeId = recordId(record?.ambers?.[index]);
    const label = document.createElement("span");
    label.className = "disk-slot-label";
    label.textContent = color ? `${diskColors[color]}孔` : "万能孔 · 突破";
    const item = document.createElement("strong");
    const detail = document.createElement("span");
    detail.className = "disk-slot-detail";
    if (jadeId) {
      item.textContent = jade?.name || `遗玉 #${jadeId}`;
      if (jade) {
        const effect = jadeDescription(amberCatalog, jade, currentLevel ? effectiveLevel : 1);
        detail.textContent = [
          effect && (currentLevel ? effect : `1 级 · ${effect}`),
          suitNameForAmber(jade),
        ].filter(Boolean).join(" · ");
      }
    } else {
      item.textContent = color && Array.isArray(record?.ambers) ? "空" : "—";
      if (!color) detail.textContent = "突破后可用";
    }
    slot.append(label, item, detail);
    if (owned) {
      const change = document.createElement("button");
      change.type = "button";
      change.id = `change-amber-${chef.chefId}-${index}`;
      change.className = "disk-change";
      change.textContent = jadeId ? "更换" : "装备";
      change.setAttribute("aria-label", `${chef.name}第 ${index + 1} 孔${change.textContent}遗玉`);
      change.addEventListener("click", () => openAmberEditor(chef, record, index, color));
      slot.append(change);
    }
    slots.append(slot);
  });
  if (!slots.children.length) slots.textContent = "图鉴暂无心法盘资料。";

  const suitList = equippedSuits(amberCatalog, jades);
  if (suitList.length) {
    const suits = document.createElement("p");
    suits.className = "disk-suits";
    suits.textContent = `已成套 · ${suitList.map((suit) => {
      const description = skillRecords(amberCatalog, suit.skill).map(({ desc }) => plainDescription(desc)).join("、");
      return `${suit.name}（${description}）`;
    }).join("；")}`;
    slots.append(suits);
  }
  card.append(slots);
  return card;
}

function chefSortValue(chef, record, field) {
  if (field === "gallery") return chef.galleryId || String(chef.chefId);
  if (field === "name") return chef.name;
  if (field === "diskLevel") return archiveLevel(record) ?? 0;
  if (field === "equipment") return amberCatalog.equips.get(recordId(record?.equip))?.name ?? "";
  if (field === "trained") return Number(recordStatus(record?.ult) === true);
  if (field === "owned") return Number(recordStatus(record?.got) === true);
  return Number((Object.hasOwn(gatherFields, field) ? chefWithGatheringPoints(chef, record?.gatherPoints) : chef)[field]) || 0;
}

function renderChefDisks() {
  const ready = amberState === "ready";
  const records = new Map(archiveRecords(currentArchive?.chefs));
  const own = amberScope.value === "owned";
  const needsArchive = own && !currentArchive;
  const candidates = ready ? [...amberCatalog.chefs.values()] : [];
  const terms = normalizedText(amberSearch.value).trim().split(/\s+/).filter(Boolean);
  const matches = candidates.filter((chef) => {
    const record = records.get(chef.chefId);
    if (own && recordStatus(record?.got) !== true) return false;
    if (!terms.length) return true;
    const jades = archiveJades(amberCatalog, record);
    const search = normalizedText([
      chef.name, chef.galleryId, chef.chefId,
      amberCatalog.equips.get(recordId(record?.equip))?.name,
      ...jades.map((jade) => jade?.name),
      ...equippedSuits(amberCatalog, jades).map((suit) => suit.name),
    ].join(" "));
    return terms.every((term) => search.includes(term));
  });
  const sorted = matches.map((chef) => ({
    chef, value: chefSortValue(chef, records.get(chef.chefId), chefSort.value),
  })).sort((left, right) => {
    const order = typeof left.value === "number" ? left.value - right.value : chefSortCollator.compare(left.value, right.value);
    return (chefSortDescending ? -order : order) || left.chef.chefId - right.chef.chefId;
  });
  const pages = Math.ceil(sorted.length / amberPageSize);
  amberPage = Math.max(1, Math.min(pages, amberPage));
  const start = (amberPage - 1) * amberPageSize;
  byId("amber-rows").replaceChildren(...sorted.slice(start, start + amberPageSize).map(({ chef }) =>
    renderDiskCard(chef, amberCatalog.disks.get(recordId(chef.disk)), records.get(chef.chefId))
  ));
  amberSearch.disabled = !ready || needsArchive;
  chefSort.disabled = chefSortDirection.disabled = amberSearch.disabled;
  byId("amber-list-note").textContent = currentArchiveIsDemo
    ? "当前使用模拟档案。"
    : "我的厨师可调整基础采集点、修炼状态、盘级、厨具和遗玉。采集配队选「档案配装」时会使用这些配置。";
  if (currentArchive && !currentArchiveIsDemo && !accountStorageAvailable) {
    byId("amber-list-note").textContent += " 浏览器暂时无法保存，刷新可能丢失改动。";
  }
  byId("amber-empty").hidden = Boolean(matches.length);
  byId("amber-retry").hidden = amberState !== "error";
  byId("amber-account-link").hidden = !needsArchive;
  byId("amber-pagination").hidden = !matches.length;
  byId("amber-summary").textContent = `共 ${matches.length} 位 · 第 ${amberPage} / ${pages} 页`;
  byId("amber-prev").disabled = amberPage <= 1;
  byId("amber-next").disabled = amberPage >= pages;
  let message = "没有匹配的厨师。";
  if (amberState === "error") message = "无法加载公开图鉴，请检查网络后重试。";
  else if (!ready) message = "正在加载厨师心法盘…";
  else if (needsArchive) message = "导入游戏档案后，即可查看我的厨师。";
  byId("amber-message").textContent = message;
}

async function openAmber() {
  if (amberState === "ready" || amberState === "loading") return;
  amberState = "loading";
  renderChefDisks();
  amberCatalog = await loadCatalog();
  amberState = amberCatalog ? "ready" : "error";
  renderChefDisks();
}

function resetChefDisks() {
  amberPage = 1;
  renderChefDisks();
}

amberSearch.addEventListener("input", resetChefDisks);
amberScope.addEventListener("change", resetChefDisks);
chefSort.replaceChildren(...Object.entries(chefSortFields).map(([value, label]) => new Option(label, value)));
chefSort.addEventListener("change", resetChefDisks);
chefSortDirection.addEventListener("click", () => {
  chefSortDescending = !chefSortDescending;
  chefSortDirection.textContent = chefSortDescending ? "降序 ↓" : "升序 ↑";
  resetChefDisks();
});
byId("amber-prev").addEventListener("click", () => {
  amberPage--;
  renderChefDisks();
});
byId("amber-next").addEventListener("click", () => {
  amberPage++;
  renderChefDisks();
});
byId("amber-retry").addEventListener("click", openAmber);
window.addEventListener("archivechange", () => {
  if (chefProfileEditor.open) chefProfileEditor.close();
  if (amberEditor.open) amberEditor.close();
  amberScope.value = currentArchive ? "owned" : "all";
  resetChefDisks();
});
window.addEventListener("loadoutchange", renderChefDisks);
window.addEventListener("amberview", openAmber);
if (["#chefs", "#amber"].includes(location.hash)) openAmber();
