"use strict";

let collectionCatalog;
let collectionState = "idle";
let collectionResult;
let collectionBusy = false;
let collectionGeneration = 0;
const collectionBoards = new Map();
const collapsedCollectionZones = new Set();
const excludedChefs = new Set();
const restoredCollectionChefs = new Set();
const excludedEquips = new Set();
const giftExcluded = new Set();
const paidExcluded = new Set();
const gainExcluded = new Set();
let gainExclusionActive = false;
let giftExclusionActive = false;
let paidExclusionActive = false;
const collectionPins = new Map();

function setCollectionAllStatus(message = "") {
  collectAllStatus.textContent = message;
  collectAllStatus.hidden = !message;
}

function occupiedCollectionTeams(except) {
  const reserved = { excluded: collectionExcludedChefIds(), uniqueUsed: 0, uniqueReservedFor: new Map() };
  for (const result of collectionBoards.values()) {
    if (result !== except && result.locked) reserveCollectionTeam(reserved, result.loadouts);
  }
  for (const [key, members] of collectionPins) {
    if (except && key === collectionBoardKey(except.job.mode, except.job.area)) continue;
    for (const entry of members.values()) {
      reserveCollectionTeam(reserved, [entry]);
      if (uniqueCollectionEquip(entry)) reserved.uniqueReservedFor.set(uniqueCollectionEquip(entry), entry.chef.chefId);
    }
  }
  return reserved;
}

function pinsForCollection(job) {
  return collectionPins.get(collectionBoardKey(job.mode, job.area));
}

function collectionChefLocked(result, entry) {
  return result.locked || pinsForCollection(result.job)?.has(entry.chef.chefId);
}

function renderEmptyCollectionTeam(size = Number(collectSize.value)) {
  for (const id of ["collection-metrics", "collection-yield-metrics", "collection-veg-output", "collection-bonus-footer", "collection-bonus-details"]) {
    byId(id).hidden = true;
  }
  byId("collection-rows").replaceChildren(...collectionEmptyRows(size || 5));
}

function collectionEmptyRows(count) {
  return Array.from({ length: count }, () => {
    const row = document.createElement("tr");
    row.className = "collection-slot";
    const blank = renderCell("");
    blank.colSpan = 5;
    row.append(renderCell("空位"), blank);
    return row;
  });
}

function resetCollectionResult() {
  collectionGeneration++;
  collectionResult = null;
  if (collectEditor.open) collectEditor.close();
  renderEmptyCollectionTeam();
  collectStatus.dataset.kind = "";
  if (collectionState === "loading" || collectionState === "idle") collectStatus.textContent = "正在加载公开图鉴…";
  else if (collectionState === "error") collectStatus.textContent = "公开图鉴加载失败，检查网络后可重试。";
  else collectStatus.textContent = "选择条件后点击「查询单区队伍」。";
}

async function openCollection() {
  if (collectionState === "ready" || collectionState === "loading") return;
  collectionState = "loading";
  updateCollectionInputs();
  resetCollectionResult();
  collectionCatalog = await loadCatalog();
  collectionState = collectionCatalog ? "ready" : "error";
  renderCollectionAreaControls();
  renderCollectionAreaSetup(collectMode());
  renderDefaultCollectionEquipment();
  renderCollectionFoodGuide();
  updateCollectionInputs();
  resetCollectionResult();
  renderCollectionBoard();
  renderCollectionExclusions("chef");
  renderCollectionExclusions("equip");
  renderLimitedGiftChefs();
  renderLimitedGiftChefs("paid");
  renderCollectionGainExclusion();
  if (collectionCatalog) restoreCollectionDraft();
}

function collectionExcludedChefIds() {
  const excluded = new Set([...giftExcluded, ...paidExcluded, ...gainExcluded]);
  for (const id of restoredCollectionChefs) excluded.delete(id);
  for (const id of excludedChefs) excluded.add(id);
  return excluded;
}

function isBulkExcludedChef(id) {
  return giftExcluded.has(id) || paidExcluded.has(id) || gainExcluded.has(id);
}

function pruneRestoredCollectionChefs() {
  for (const id of restoredCollectionChefs) if (!isBulkExcludedChef(id)) restoredCollectionChefs.delete(id);
}

function renderCollectionExclusions(kind) {
  const chef = kind === "chef";
  const prefix = chef ? "collection-excluded" : "collection-equip-excluded";
  const items = chef ? collectionCatalog?.chefs : collectionCatalog?.equips;
  const excluded = chef ? excludedChefs : excludedEquips;
  const labelText = chef ? "厨师" : "厨具";
  const idKey = chef ? "chefId" : "equipId";
  const list = byId(prefix + "-list");
  const chips = byId(prefix + "-chips");
  const effective = chef ? collectionExcludedChefIds() : excluded;
  const totalExcluded = effective.size;
  byId(prefix + "-label").textContent = `排除${labelText}${totalExcluded ? "（" + totalExcluded + "）" : ""}`;
  if (!collectionCatalog) return;
  const search = normalizedText(byId(prefix + "-search").value).trim();
  const matches = [...items.values()].filter((item) =>
    normalizedText(`${item.name} ${item.galleryId ?? ""} ${item[idKey]}`).includes(search)
  );
  list.replaceChildren(...matches.slice(0, 12).map((item) => {
    const label = document.createElement("label");
    const control = document.createElement("input");
    control.type = "checkbox";
    control.checked = effective.has(item[idKey]);
    control.addEventListener("change", () => setCollectionExcluded(kind, item[idKey], control.checked));
    label.append(control, item.name);
    return label;
  }));
  if (!matches.length) list.textContent = `没有匹配的${labelText}。`;
  chips.replaceChildren(...[...excluded].map((id) => {
    const name = items.get(id)?.name || id;
    const button = zoneButton(name + " ×", () => setCollectionExcluded(kind, id, false));
    button.setAttribute("aria-label", `取消排除${name}`);
    return button;
  }));
}

function limitedGiftChefs() {
  if (!collectionCatalog) return [];
  return [...collectionCatalog.chefs.values()].filter((chef) => String(chef.origin || "").includes("限时礼包"))
    .sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
}

function collectionGainChefs() {
  return [...(collectionCatalog?.chefs.values() || [])].filter((chef) =>
    skillEntries(collectionCatalog, chef.skill).concat(skillEntries(collectionCatalog, chef.ultimateSkillList))
      .some(({ type, value }) => value > 0 && (type === "Material_Gain" || type === "Condiment_Gain"
        || Object.values(gatheringMaterialEffects).includes(type))));
}

function renderCollectionGainExclusion() {
  const chefs = collectionGainChefs();
  gainExcluded.clear();
  if (gainExclusionActive) for (const chef of chefs) gainExcluded.add(chef.chefId);
  byId("collection-gain-label").textContent = `采集加成厨师名单（${chefs.length}）`;
  byId("collection-gain-exclude").textContent = gainExclusionActive ? "撤销采集加成厨师排除" : "一键排除采集加成厨师";
  byId("collection-gain-list").replaceChildren(...chefs.map((chef) => {
    const item = document.createElement("li");
    item.textContent = chef.name;
    return item;
  }));
}

function renderLimitedGiftChefs(kind = "gift") {
  const paid = kind === "paid";
  const active = paid ? paidExclusionActive : giftExclusionActive;
  const excluded = paid ? paidExcluded : giftExcluded;
  const label = paid ? "仅限时礼包厨师" : "限时礼包厨师";
  const chefs = paid ? limitedGiftChefs().filter(isPaidOnlyCollectionChef) : limitedGiftChefs();
  excluded.clear();
  if (active) for (const chef of chefs) excluded.add(chef.chefId);
  byId(`collection-${kind}-label`).textContent = `${label}名单（${chefs.length}）`;
  const button = byId(`collection-${kind}-exclude`);
  button.textContent = active ? `撤销${label}排除` : `一键排除${label}`;
  button.setAttribute("aria-pressed", String(active));
  byId(`collection-${kind}-list`).replaceChildren(...chefs.map((chef) => {
    const item = document.createElement("li");
    item.textContent = `${chef.name} · ${plainDescription(chef.origin)}`;
    return item;
  }));
}

function toggleLimitedGiftExclusion(kind) {
  if (collectionBusy || !collectionCatalog) return;
  const paid = kind === "paid";
  if (paid) paidExclusionActive = !paidExclusionActive;
  else giftExclusionActive = !giftExclusionActive;
  renderLimitedGiftChefs(kind);
  pruneRestoredCollectionChefs();
  renderCollectionExclusions("chef");
  const active = paid ? paidExclusionActive : giftExclusionActive;
  const count = [...(paid ? paidExcluded : giftExcluded)].filter((id) => !restoredCollectionChefs.has(id)).length;
  const label = paid ? "仅限时礼包厨师" : "限时礼包厨师";
  collectionSettingsChanged(active ? `已排除 ${count} 位${label}，已锁队伍仍保留。` : `已撤销${label}批量排除。`);
  renderCollectionBoard();
}

function setCollectionExcluded(kind, id, excluded) {
  const set = kind === "chef" ? excludedChefs : excludedEquips;
  if (excluded && kind === "chef" && [...collectionPins.values()].some((members) => members.has(id))) {
    byId("collection-board-status").textContent = "该厨师已被单独锁定，请先解锁再排除。";
    renderCollectionExclusions(kind);
    return;
  }
  if (excluded) set.add(id);
  else set.delete(id);
  if (kind === "chef") {
    if (!excluded && isBulkExcludedChef(id)) restoredCollectionChefs.add(id);
    else restoredCollectionChefs.delete(id);
  }
  collectionGeneration++;
  setCollectionAllStatus();
  renderCollectionExclusions(kind);
  if (kind === "equip") renderDefaultCollectionEquipment();
  byId("collection-board-status").textContent = "后续查询会使用更新后的排除名单，已锁队伍继续保留。";
  renderCollectionBoard();
}

function collectionExcludeButton({ chef }) {
  const { chefId, name } = chef;
  const excluded = excludedChefs.has(chefId) || (isBulkExcludedChef(chefId) && !restoredCollectionChefs.has(chefId));
  const label = excluded ? "取消排除" : "排除";
  const button = zoneButton(label, () => {
    const area = button.closest(".collection-zone")?.dataset.area;
    setCollectionExcluded("chef", chefId, !excluded);
    if (area) document.querySelector(`.collection-zone[data-area="${CSS.escape(area)}"] [data-exclude-chef="${chefId}"]`)?.focus();
  });
  button.className = "collection-chef-pin collection-chef-exclude";
  button.dataset.excludeChef = chefId;
  button.setAttribute("aria-label", label + name);
  button.disabled = collectionBusy || (!excluded && [...collectionPins.values()].some((members) => members.has(chefId)));
  return button;
}

function setCondimentSelection(area, index) {
  const key = collectionBoardKey("condiment", area);
  if (collectionBoards.get(key)?.locked) return;
  collectionGeneration++;
  setCollectionAllStatus();
  condimentSelections.set(area, index);
  if (!collectionPins.get(key)?.size) collectionBoards.delete(key);
  if (collectArea.value === area) {
    renderCollectionItems();
    resetCollectionResult();
  }
  renderCollectionBoard();
}

function viewCollectionZone(area) {
  collectArea.value = area;
  renderCollectionAreaControls(area);
  const result = collectionBoards.get(collectionBoardKey(collectMode(), area));
  if (!result) {
    resetCollectionResult();
    return;
  }
  collectionResult = result;
  showCollectionTeam();
}

function refreshCollectionForecasts() {
  setCollectionAllStatus();
  for (const result of collectionBoards.values()) {
    result.job.monthly = collectionHarvest.monthly;
    if (result.job.mode === "veg") result.job.season = collectionHarvest.season;
    result.summary = summarizeCollectionTeam(collectionCatalog, result.loadouts, result.job);
  }
  if (collectionResult) showCollectionTeam();
  renderCollectionBoard();
}

function toggleCollectionLock(result) {
  if (collectionBusy || !result.loadouts.length) return;
  const status = byId("collection-board-status");
  if (!result.locked) {
    const reserved = occupiedCollectionTeams(result);
    const collision = result.loadouts.find((entry) => (reserved.uniqueUsed & uniqueCollectionEquip(entry))
      || (!collectionChefLocked(result, entry) && (reserved.excluded.has(entry.chef.chefId) || excludedEquips.has(entry.equip?.equipId))));
    if (collision) {
      status.textContent = `${collision.chef.name}的配装或厨师已被排除或占用，请重新查询该区域再锁定。`;
      return;
    }
  }
  result.locked = !result.locked;
  status.textContent = result.locked ? `${result.job.area}已锁定，计算会保留队员和配装，可手动调整本队的装备。`
    : `${result.job.area}已解锁，单独锁定的队员仍会保留。`;
  renderCollectionBoard();
  if (collectArea.value === result.job.area && collectMode() === result.job.mode) renderCollectionItems();
  if (collectionResult === result) showCollectionTeam();
}

function collectionRemoveButton(result, entry, index) {
  const button = zoneButton("移除", () => removeCollectionChef(result, entry, index === undefined));
  const pinned = pinsForCollection(result.job)?.has(entry.chef.chefId);
  if (index !== undefined) button.id = `collection-remove-${index}`;
  button.className = "collection-chef-pin collection-chef-remove";
  button.setAttribute("aria-label", `移除${entry.chef.name}`);
  button.disabled = collectionBusy || Boolean(pinned);
  if (pinned) button.title = "先解锁厨师再移除";
  return button;
}

function removeCollectionChef(result, entry, fromCard) {
  if (collectionBusy || result.locked || pinsForCollection(result.job)?.has(entry.chef.chefId)) return;
  const index = result.loadouts.indexOf(entry);
  if (index === -1) return;
  const { area } = result.job;
  if (collectionResult !== result) viewCollectionZone(area);
  result.loadouts.splice(index, 1);
  updateCollectionLoadout();
  if (!result.batch) byId("collection-board-status").textContent = `已从${area}移除${entry.chef.name}。`;
  if (fromCard) {
    document.querySelector(`.collection-zone[data-area="${CSS.escape(area)}"] .collection-zone-actions button`)?.focus({ preventScroll: true });
    return;
  }
  const remaining = byId(`collection-remove-${Math.min(index, result.loadouts.length - 1)}`);
  (remaining && !remaining.disabled ? remaining : collectStatus).focus();
}

function collectionPinButton(result, entry) {
  const locked = Boolean(pinsForCollection(result.job)?.has(entry.chef.chefId));
  const action = locked ? "解锁" : "锁定";
  const button = zoneButton(action, () => toggleCollectionChef(result, entry));
  button.className = "collection-chef-pin";
  button.setAttribute("aria-label", `${action}${result.job.area}的${entry.chef.name}`);
  button.setAttribute("aria-pressed", String(locked));
  button.disabled = collectionBusy;
  return button;
}

function toggleCollectionChef(result, entry) {
  if (result.locked || collectionBusy) return;
  const key = collectionBoardKey(result.job.mode, result.job.area);
  const members = collectionPins.get(key) || new Map();
  const id = entry.chef.chefId;
  const unlock = members.has(id);
  const status = byId("collection-board-status");
  if (unlock) members.delete(id);
  else {
    const reserved = occupiedCollectionTeams(result);
    if (reserved.excluded.has(id) || excludedEquips.has(entry.equip?.equipId) || (reserved.uniqueUsed & uniqueCollectionEquip(entry))) {
      status.textContent = `${entry.chef.name}或其厨具已被排除或占用，请调整后再锁定。`;
      return;
    }
    members.set(id, entry);
  }
  if (members.size) collectionPins.set(key, members);
  else collectionPins.delete(key);
  status.textContent = unlock ? `${entry.chef.name}已解锁。`
    : `${entry.chef.name}已锁定在${result.job.area}。其余采集区域的计算会排除此厨师，本人的配装仍可手动调整。`;
  renderCollectionBoard();
  if (collectionResult === result) showCollectionTeam();
}

function signedPoints(value) {
  const rounded = Number(value.toFixed(2));
  return `${rounded >= 0 ? "+" : ""}${rounded}%`;
}

function yieldNumber(value) {
  return String(Number(value.toFixed(4)));
}

function renderJadeBaseTable() {
  byId("jade-base-rows").replaceChildren(...jadeStages.map((stage) => {
    const row = document.createElement("tr");
    const first = jadeYieldAt(stage, 1);
    const hourly = [1, 2, 3, 4, 5].map((people) => yieldNumber(jadeYieldAt(stage, people).hourly));
    row.append(...[stage, first.min, first.max, first.average, ...hourly].map(renderCell));
    return row;
  }));
}

function updateCollectionLoadout() {
  setCollectionAllStatus();
  collectionResult.edited = true;
  showCollectionTeam();
  if (collectionResult.batch) {
    const sameMode = [...collectionBoards.values()].filter((result) => result.job.mode === collectionResult.job.mode
      && (result.locked || result.batch === collectionResult.batch));
    const rate = sameMode.reduce((sum, result) => sum + (result.summary.yield?.hourly || 0), 0);
    const unit = collectionModes[collectionResult.job.mode].unit;
    byId("collection-board-status").textContent = "联合方案已手动调整。"
      + (unit ? `当前合计约 ${yieldNumber(rate)} ${unit}/小时。` : "");
  }
  renderCollectionBoard();
  refreshCollectionEditor();
}

function cloneCollectionLoadout(entry) {
  return {
    chef: entry.chef, equip: collectionCatalog.equips.get(entry.equip?.equipId) || null,
    ambers: entry.ambers.map((jade) => collectionCatalog.ambers.get(jade?.amberId)),
    level: entry.level, trained: entry.trained,
  };
}

function makeCollectionResult(job, team, context, batch) {
  const loadouts = team.map(cloneCollectionLoadout);
  const members = pinsForCollection(job);
  for (const entry of loadouts) {
    if (members?.has(entry.chef.chefId)) members.set(entry.chef.chefId, entry);
  }
  return { job, batch, ...context, loadouts, summary: summarizeCollectionTeam(collectionCatalog, loadouts, job) };
}

function syncCollectionArchiveTeams() {
  if (!collectionCatalog || collectSource.value !== "owned" || !currentArchive) return;
  const records = new Map(archiveRecords(currentArchive.chefs));
  const archiveGear = collectGear.value === "current";
  const teams = [...collectionBoards.values()].map((result) => {
    const config = { ...collectionSettings[result.job.mode], excludedEquips };
    const fallback = archiveGear ? preferredCollectionEquipment(collectionCatalog, result.job, config).defaultEquip : null;
    const members = result.loadouts.flatMap((entry) => {
      const fixed = collectionChefLocked(result, entry);
      const record = records.get(entry.chef.chefId);
      const owned = recordStatus(record?.got) === true;
      if (archiveGear && !owned && !fixed) return [];
      const applies = owned && (archiveGear || fixed || result.source === "owned");
      const equip = archiveGear && applies ? collectionArchiveEquipment(collectionCatalog, record, config) : entry.equip;
      return [{ entry, fixed, record, applies, equip }];
    });
    return { result, members, fallback };
  });
  let reserved = 0;
  for (const { members } of teams) {
    for (const member of members) if (member.fixed) reserved |= uniqueCollectionEquip(member);
  }
  for (const { result, members, fallback } of teams) {
    let used = members.reduce((mask, member) => mask | uniqueCollectionEquip(member), 0);
    let changed = members.length !== result.loadouts.length;
    if (changed) result.loadouts = members.map(({ entry }) => entry);
    for (const { entry, record, applies, fixed, equip } of members) {
      if (!applies) continue;
      const trained = recordStatus(record.ult) === true;
      const bit = collectionEquipBit(fallback?.equipId);
      const replacement = equip || (fallback && !(bit & (used | (fixed ? reserved : 0))) ? fallback : null);
      const chef = chefWithGatheringPoints(collectionCatalog.chefs.get(entry.chef.chefId) || entry.chef, record.gatherPoints);
      const pointsChanged = Object.keys(gatherFields).some((field) => chef[field] !== entry.chef[field]);
      if (entry.equip === replacement && entry.trained === trained && (trained || !entry.ambers.length) && !pointsChanged) continue;
      Object.assign(entry, { chef, equip: replacement, trained });
      if (!trained) Object.assign(entry, { ambers: [], level: 1 });
      used |= uniqueCollectionEquip(entry);
      if (fixed) reserved |= uniqueCollectionEquip(entry);
      changed = true;
    }
    if (changed) result.summary = summarizeCollectionTeam(collectionCatalog, result.loadouts, result.job);
  }
}

function collectionArchiveLockIssue(mode, area, joint, allJoint) {
  if (collectSource.value !== "owned") return "";
  const records = new Map(archiveRecords(currentArchive?.chefs));
  let reserved = 0;
  for (const result of collectionBoards.values()) {
    const sameMode = result.job.mode === mode;
    const inSearch = allJoint || (sameMode && (joint || result.job.area === area));
    for (const entry of result.summary.team) {
      if (!collectionChefLocked(result, entry)) continue;
      const bit = uniqueCollectionEquip(entry);
      if (reserved & bit) return "当前档案配装与其他锁定队伍占用了同一件唯一厨具，请先解锁冲突队员。";
      reserved |= bit;
      if (!inSearch) continue;
      if (recordStatus(records.get(entry.chef.chefId)?.got) !== true) {
        return `${result.job.area}锁定的${entry.chef.name}未在当前档案中拥有。请先解锁再查询。`;
      }
      if (entry.timeNeedsPoints && entry.points <= 0) {
        return `${result.job.area}锁定的${entry.chef.name}在当前档案配装下采集点不足。请先解锁或修改档案配装。`;
      }
    }
  }
  return "";
}

function collectionSearchJob(job, inventory) {
  return { job, config: { ...collectionSettings[job.mode], jadeGear: inventory.jadeGear, excludedEquips: inventory.equipmentFilter,
    pins: [...(pinsForCollection(job)?.values() || [])] } };
}

async function runCollectionSolver(options, generation, progress) {
  const { chefs, equips, ambers, amberSuits, disks, skills } = collectionCatalog;
  const data = { ...options, catalog: { chefs, equips, ambers, amberSuits, disks, skills },
    archive: { chefs: options.archive?.chefs } };
  // Browsers restrict worker scripts for pages opened directly from disk.
  if (location.protocol === "file:" || typeof Worker === "undefined") return solveCollectionJobs(data, progress);
  const worker = new Worker("./collection-worker.js");
  let monitor;
  try {
    return await new Promise((resolve, reject) => {
      monitor = setInterval(() => {
        if (generation !== collectionGeneration) resolve(null);
      }, 100);
      worker.onerror = (event) => reject(new Error(event.message));
      worker.onmessage = ({ data }) => {
        if (generation !== collectionGeneration) resolve(null);
        else if (data.error) reject(new Error(data.error));
        else if ("result" in data) resolve(data.result);
        else progress(data.step, data.area);
      };
      worker.postMessage(data);
    });
  } finally {
    clearInterval(monitor);
    worker.terminate();
  }
}

async function searchCollectionBoards(modes, inventory, occupied, budget, generation, showProgress) {
  const searches = [];
  const priorities = new Map();
  for (const mode of modes) {
    const settings = collectionSettings[mode];
    for (const area of Object.keys(collectionModes[mode].areas)) {
      const key = collectionBoardKey(mode, area);
      if (collectionBoards.get(key)?.locked) continue;
      searches.push(collectionSearchJob(currentCollectionJob(area, mode), inventory));
      if (settings.usePriorities) priorities.set(key, settings.priorities.get(area) ?? 1);
    }
  }
  let nextProgress = 0;
  const plan = await runCollectionSolver({ ...inventory, jobs: searches, occupied, joint: true, budget,
    priorities: priorities.size ? priorities : undefined }, generation, (step, name) => {
    if (generation !== collectionGeneration) return false;
    if (name || Date.now() >= nextProgress) {
      showProgress([step, name].filter(Boolean).join(" · "));
      nextProgress = Date.now() + 400;
    }
    return true;
  });
  if (!plan || generation !== collectionGeneration) return null;

  const batch = Symbol("collection-plan");
  const results = searches.map(({ job }) => {
    const key = collectionBoardKey(job.mode, job.area);
    const team = plan.teams.get(key);
    const members = team || [...(pinsForCollection(job)?.values() || [])];
    const { source, gear } = inventory;
    const context = { source, gear, settings: { ...collectionSettings[job.mode], jadeGear: inventory.jadeGear } };
    const result = makeCollectionResult(job, members, context, batch);
    result.pinsOnly = !team && members.length > 0;
    return [key, result];
  });
  for (const [key, result] of results) collectionBoards.set(key, result);
  return { plan, prioritized: priorities.size > 0 };
}

function collectionBoardTeams(mode) {
  return Object.keys(collectionModes[mode].areas).map((area) => collectionBoards.get(collectionBoardKey(mode, area)))
    .filter((result) => result?.loadouts.length && !result.pinsOnly);
}

function collectionBoardReport(mode, plan, prioritized) {
  const rules = collectionModes[mode];
  const areas = Object.keys(rules.areas);
  const all = collectionBoardTeams(mode);
  const totalRate = all.reduce((sum, result) => sum + (result.summary.yield?.hourly || 0), 0);
  const targeted = all.filter((result) => result.job.material);
  const bonusGoals = all.filter((result) => result.job.bonusObjective);
  const targetRate = targeted.reduce((sum, result) => sum + result.summary.goalRate, 0);
  const bonus = bonusGoals.reduce((sum, result) => sum + result.summary.goalRate, 0);
  const amount = rules.unit ? ` · 总时产约 ${yieldNumber(totalRate)} ${rules.unit}/小时` : "";
  const objective = (targeted.length ? ` · 优先食材合计 ${yieldNumber(targetRate)} ${rules.unit}/小时` : "")
    + (bonusGoals.length ? ` · 未指定食材的区域合计加成 ${signedPoints(bonus)}` : "");
  let confidence = "当前模型与配置下已证最优。";
  if (!plan.optimal && prioritized) {
    confidence = "限时搜索结束，当前优先级方案尚未证明最优。";
  } else if (!plan.optimal) {
    const locked = all.filter((result) => result.locked);
    const gap = collectionEfficiencyGap(plan.rank, plan.upper);
    const upper = plan.upper.coverage > plan.rank.coverage
      ? `候选方案覆盖上界 ${locked.length + plan.upper.coverage} 区。`
      : gap == null ? "" : `本次可调整区域的目标值距上界至多 ${gap.toFixed(2)}%。`;
    confidence = "限时搜索结束，当前方案尚未证明最优。" + upper;
  }
  const strategy = prioritized ? "已按区域优先级联合计算" : "联合配队完成";
  return `${strategy} · ${all.length} / ${areas.length} 区已配队${amount}${objective}。${confidence} 已检查 ${plan.examined} 个分支节点。`;
}

function collectionAllBoardReport(modes, plan, prioritized) {
  const coverage = modes.map((mode) => {
    const { label, areas } = collectionModes[mode];
    return `${label} ${collectionBoardTeams(mode).length}/${Object.keys(areas).length}`;
  });
  let result = "当前模型与配置下已证最优。";
  if (!plan.optimal) {
    const locked = modes.flatMap(collectionBoardTeams).filter((team) => team.locked).length;
    const gap = collectionEfficiencyGap(plan.rank, plan.upper);
    const bound = plan.upper.coverage > plan.rank.coverage ? `覆盖区域上界为 ${plan.upper.coverage + locked} 区。`
      : gap == null ? "" : `本次可调整区域的综合效率距上界至多 ${gap.toFixed(2)}%。`;
    result = "限时搜索结束，当前方案尚未证明最优。" + bound;
  }
  const priority = prioritized ? "已使用设定的区域优先级。" : "";
  return `全区域联合配队完成 · ${coverage.join(" · ")}。${priority}${result}切换采集类型可查看各区队伍。`;
}

async function runCollection(action, area = collectArea.value) {
  if (collectionBusy || !collectionCatalog || collectionState !== "ready") return;
  const mode = collectMode();
  const existing = collectionBoards.get(collectionBoardKey(mode, area));
  const allJoint = action === "all";
  const joint = allJoint || action === "joint";
  syncCollectionArchiveTeams();
  const lockIssue = collectionArchiveLockIssue(mode, area, joint, allJoint);
  if (lockIssue) {
    viewCollectionZone(area);
    byId("collection-board-status").textContent = lockIssue;
    renderCollectionBoard();
    return;
  }
  if (!joint && existing?.locked) {
    viewCollectionZone(area);
    renderCollectionBoard();
    return;
  }
  const source = collectSource.value;
  const gear = collectGear.value;
  const archive = currentArchive;
  const inventory = { source, gear, jadeGear: collectJadeGear.value, archive, equipmentFilter: new Set(excludedEquips) };
  const budget = Number(byId("collection-search-budget").value);
  collectionGeneration++;
  const status = byId("collection-board-status");
  collectionBusy = true;
  viewCollectionZone(area);
  const activeGeneration = collectionGeneration;
  setCollectionAllStatus(allJoint ? "正在为菜地、玉片和调料联合配队…" : "");
  if (allJoint) status.textContent = "";
  updateCollectionInputs();
  renderCollectionBoard();
  collectStatus.dataset.kind = "";
  collectStatus.textContent = "正在比较队伍…";
  collectionForm.setAttribute("aria-busy", "true");
  let resultArea;
  try {
    await new Promise((resolve) => setTimeout(resolve, 0));
    if (activeGeneration !== collectionGeneration) return;
    const occupied = occupiedCollectionTeams();
    if (joint) {
      const modes = allJoint ? Object.keys(collectionModes) : [mode];
      const reportProgress = allJoint ? (step) => setCollectionAllStatus(`全区域联合计算 · ${step}`)
        : (step) => { status.textContent = `${collectionModes[mode].label} · ${step}`; };
      const search = await searchCollectionBoards(modes, inventory, occupied, budget, activeGeneration, reportProgress);
      if (!search) return;
      const { plan, prioritized } = search;
      if (allJoint) setCollectionAllStatus(collectionAllBoardReport(modes, plan, prioritized));
      else status.textContent = collectionBoardReport(mode, plan, prioritized);
      resultArea = collectionBoards.get(collectionBoardKey(mode, area))?.loadouts.length ? area : collectionBoardTeams(mode)[0]?.job.area || area;
    } else {
      const job = currentCollectionJob(area, mode);
      const team = await runCollectionSolver({ ...inventory, jobs: [collectionSearchJob(job, inventory)], occupied },
        activeGeneration, () => activeGeneration === collectionGeneration);
      if (!team || activeGeneration !== collectionGeneration) return;
      const members = team.length ? team : [...(pinsForCollection(job)?.values() || [])];
      const context = { source, gear, settings: { ...collectionSettings[mode], jadeGear: inventory.jadeGear } };
      const result = makeCollectionResult(job, members, context);
      result.pinsOnly = !team.length && members.length > 0;
      collectionBoards.set(collectionBoardKey(mode, area), result);
      status.textContent = `${area}查询完成。可锁定队伍以保留厨师给该区域。`;
      resultArea = area;
    }
  } catch {
    if (allJoint) setCollectionAllStatus("全区域联合配队失败，请调整设置后重试。");
    collectionResult = null;
    renderEmptyCollectionTeam();
    collectStatus.textContent = "队伍计算失败，请调整设置后重试。";
    status.textContent = "";
  } finally {
    if (allJoint && activeGeneration !== collectionGeneration) setCollectionAllStatus("本次全区域联合计算已停止。");
    collectionBusy = false;
    collectionForm.removeAttribute("aria-busy");
    updateCollectionInputs();
    if (resultArea) viewCollectionZone(resultArea);
    else if (collectionResult) showCollectionTeam();
    renderCollectionBoard();
  }
}

collectionForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const action = event.submitter === collectJoint ? "joint" : "single";
  runCollection(action);
});

collectAllJoint.addEventListener("click", () => runCollection("all"));
byId("collection-cancel").addEventListener("click", () => {
  collectionGeneration++;
  collectStatus.textContent = byId("collection-board-status").textContent = "本次计算已停止。";
});
byId("collection-gain-exclude").addEventListener("click", () => {
  if (collectionBusy || !collectionCatalog) return;
  gainExclusionActive = !gainExclusionActive;
  renderCollectionGainExclusion();
  pruneRestoredCollectionChefs();
  renderCollectionExclusions("chef");
  const count = [...gainExcluded].filter((id) => !restoredCollectionChefs.has(id)).length;
  collectionSettingsChanged(gainExclusionActive ? `已排除 ${count} 位有采集产量加成的厨师，已锁队伍仍保留。` : "已撤销采集加成厨师批量排除。");
  renderCollectionBoard();
});
byId("collection-gift-exclude").addEventListener("click", () => toggleLimitedGiftExclusion("gift"));
byId("collection-paid-exclude").addEventListener("click", () => toggleLimitedGiftExclusion("paid"));
byId("collection-excluded-search").addEventListener("input", () => renderCollectionExclusions("chef"));
byId("collection-equip-excluded-search").addEventListener("input", () => renderCollectionExclusions("equip"));
byId("collection-retry").addEventListener("click", openCollection);
window.addEventListener("archivechange", () => {
  if (typeof restoreCollectionDraft === "function") collectionDraftReady = false;
  setCollectionAllStatus();
  collectionBoards.clear();
  collectionPins.clear();
  if (currentArchive) {
    collectSource.value = "owned";
  }
  updateCollectionInputs();
  resetCollectionResult();
  renderCollectionBoard();
  byId("collection-board-status").textContent = "";
  if (collectionState === "ready" && typeof restoreCollectionDraft === "function") restoreCollectionDraft();
});
window.addEventListener("loadoutchange", (event) => {
  collectionGeneration++;
  setCollectionAllStatus();
  for (const [key, result] of collectionBoards) {
    if (!result.locked && !collectionPins.get(key)?.size) collectionBoards.delete(key);
    else if (event.detail?.trainingChanged) {
      const { mode, area } = result.job;
      result.job.baseTrainingBonus = collectionBaseTrainingBonus(mode, area);
      result.job.trainingEffects = mode === "condiment" ? [] : gatheringTrainingEffects(collectionCatalog, collectionTrainingArchive(), collectTraining.value === "full");
      result.summary = summarizeCollectionTeam(collectionCatalog, result.loadouts, result.job);
    }
  }
  syncCollectionArchiveTeams();
  resetCollectionResult();
  renderCollectionBoard();
});
window.addEventListener("collectionview", openCollection);
bindCollectionSettings();
bindCollectionEditor();
renderJadeBaseTable();
renderCollectionMode();
updateCollectionInputs();
resetCollectionResult();
if (location.hash === "#collection") openCollection();
