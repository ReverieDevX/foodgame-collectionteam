"use strict";

const collectPlanFile = byId("collection-plan-file");
const savedCollectionPlanSelect = byId("collection-saved-plan");
const collectionPlanFormat = "baochao-collection-plan";
const collectionPlanVersion = 3;
const savedCollectionPlanLimit = 20;
let collectionDraftReady = false;
let collectionDefaultPlan;
const collectionDraftKey = () => "baochao-collection-draft-v1:" + (activeAccountProfile()?.id || "guest");
const savedCollectionPlansKey = () => "baochao-collection-saves-v1:" + (activeAccountProfile()?.id || "guest");

function collectionPlanFeedback(message, kind = "") {
  const status = byId("collection-plan-status");
  status.hidden = !message;
  status.dataset.kind = kind;
  status.textContent = message;
}

function collectionPlanSettings(settings) {
  return {
    equip150: Boolean(settings.equip150),
    ...(settings.jadeGear ? { jadeGear: settings.jadeGear } : {}),
    defaultEquip: settings.defaultEquip || settings.shoes || 0,
    fillEquip: settings.fillEquip || 0,
    uniqueEquipMask: collectionUniqueEquipMask(settings),
  };
}

function collectionPlanGatheringPoints(chef) {
  const base = collectionCatalog.chefs.get(chef.chefId);
  return Object.fromEntries(Object.keys(gatherFields).filter((field) => chef[field] !== base?.[field])
    .map((field) => [field, chef[field]]));
}

function exportCollectionPlan() {
  const batches = new Map();
  const teams = [...collectionBoards.values()].map((result) => {
    const { job, batch } = result;
    if (batch && !batches.has(batch)) batches.set(batch, batches.size + 1);
    return {
      mode: job.mode, area: job.area, people: job.people, target: job.target,
      item: job.mode === "condiment" ? condimentAreas[job.area][1].indexOf(job.item) : 0,
      material: job.material || "", baseTrainingBonus: job.baseTrainingBonus || 0,
      source: result.source, gear: result.gear, settings: collectionPlanSettings(result.settings),
      batch: batches.get(batch) || 0, locked: Boolean(result.locked),
      edited: Boolean(result.edited), pinsOnly: Boolean(result.pinsOnly),
      ...(result.unassigned && !result.edited ? { unassigned: result.unassigned } : {}),
      members: result.loadouts.map((entry) => ({
        chef: entry.chef.chefId, equip: entry.equip?.equipId || 0, level: entry.level,
        ambers: Array.from(entry.ambers, (amber) => amber?.amberId || 0),
        gatherPoints: collectionPlanGatheringPoints(entry.chef),
        trained: Boolean(entry.trained), pinned: Boolean(pinsForCollection(job)?.has(entry.chef.chefId)),
      })),
    };
  });
  return {
    format: collectionPlanFormat, version: collectionPlanVersion,
    regionalEquipment: structuredClone(regionalEquipment),
    harvest: { ...collectionHarvest },
    view: { mode: collectMode(), area: collectArea.value, source: collectSource.value, gear: collectGear.value, jadeGear: collectJadeGear.value, training: collectTraining.value,
      budget: Number(byId("collection-search-budget").value), modePriority: collectModePriority.value },
    modes: Object.fromEntries(Object.entries(collectionModes).map(([mode, rules]) => {
      const settings = collectionSettings[mode];
      return [mode, {
        people: rules.people, target: rules.target, areaTargets: Object.fromEntries(settings.areaTargets),
        areaPeople: Object.fromEntries(settings.areaPeople),
        priorities: Object.fromEntries(settings.priorities), usePriorities: Boolean(settings.usePriorities),
        ...collectionPlanSettings(settings),
      }];
    })),
    condiments: Object.fromEntries(condimentSelections),
    vegMaterials: Object.fromEntries(vegMaterialSelections),
    exclusions: { chefs: [...excludedChefs], restoredChefs: [...restoredCollectionChefs],
      labActive: collectLabActive.checked, labTeams: labTeams.map((team) => [...team]),
      equips: [...excludedEquips], gifts: giftExclusionActive,
      paid: paidExclusionActive, gains: gainExclusionActive },
    teams,
  };
}

function checkCollectionPlan(condition, message = "方案文件中的设置或队伍格式无效。") {
  if (!condition) throw new Error(message);
}

function collectionPlanInteger(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max;
}

function collectionPlanRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function collectionPlanArea(mode, area) {
  return typeof mode === "string" && typeof area === "string"
    && Object.hasOwn(collectionModes, mode) && Object.hasOwn(collectionModes[mode].areas, area);
}

function collectionPlanTarget(mode, area, target) {
  return target === 0 || collectionTargetStages(mode, area).includes(target);
}

function checkCollectionPlanEquipment(settings) {
  checkCollectionPlan(collectionPlanRecord(settings) && [0, 64, 65].includes(settings.shoes ?? 0) && typeof settings.equip150 === "boolean");
  const { defaultEquip, jadeGear } = collectionPlanSettings(settings);
  checkCollectionPlan(settings.uniqueEquipment === undefined || typeof settings.uniqueEquipment === "boolean");
  checkCollectionPlan(settings.uniqueEquipMask === undefined || collectionPlanInteger(settings.uniqueEquipMask, 0, allCollectionUniqueEquips));
  checkCollectionPlan(jadeGear === undefined || ["current", "preview", "none"].includes(jadeGear));
  checkCollectionPlan(defaultEquip === 0 || collectionCatalog.equips.has(defaultEquip), "方案里的默认厨具已不在当前图鉴中。");
  checkCollectionPlan(!settings.fillEquip || collectionCatalog.equips.has(settings.fillEquip), "方案里的补配厨具已不在当前图鉴中。");
}

function checkCollectionPlanSource(view) {
  checkCollectionPlan(["owned", "all"].includes(view.source) && ["current", "preview", "none", "regional"].includes(view.gear));
}

function readRegionalEquipment(value) {
  if (value === undefined) return emptyRegionalEquipment();
  const ids = (list) => Array.isArray(list) && list.every((id) => Number.isSafeInteger(id) && id > 0);
  checkCollectionPlan(collectionPlanRecord(value?.byCategory) && collectionPlanRecord(value?.byArea)
    && Object.keys(gatherFields).every((field) => ids(value.byCategory[field]))
    && Object.entries(value.byArea).every(([area, custom]) => Object.hasOwn(vegAreas, area)
      && collectionPlanRecord(custom) && typeof custom.enabled === "boolean" && ids(custom.add) && ids(custom.remove)),
    "区域厨具名单格式无效。");
  return structuredClone(value);
}

function readCollectionPlan(data) {
  checkCollectionPlan(data?.format === collectionPlanFormat && [1, 2, collectionPlanVersion].includes(data.version), "请选择本站导出的采集方案 JSON 文件。");
  const legacy = data.version === 1;
  const harvest = legacy ? { season: false, monthly: false } : data.harvest;
  checkCollectionPlan(collectionPlanRecord(harvest) && typeof harvest.season === "boolean" && typeof harvest.monthly === "boolean");
  const level = harvest.level ?? defaultHarvestLevel;
  checkCollectionPlan(collectionPlanInteger(level, 1, 5));
  const poolMode = harvest.poolMode ?? "highest";
  checkCollectionPlan(["highest", "cumulative"].includes(poolMode));
  const bonusOptions = { season: harvest.season, monthly: harvest.monthly, level, poolMode };
  const { view, modes, condiments, exclusions, teams, vegMaterials = {} } = data;
  checkCollectionPlan(collectionPlanRecord(view) && collectionPlanArea(view.mode, view.area)
    && [0, 1000, 5000, 20000, 8500, 28000].includes(view.budget));
  checkCollectionPlanSource(view);
  checkCollectionPlan(["current", "preview", "none"].includes(view.jadeGear ?? view.gear)
    && ["full", "mine"].includes(view.training ?? "full"));
  checkCollectionPlan(view.modePriority === undefined
    || [...collectModePriority.options].some(({ value }) => value === view.modePriority));
  checkCollectionPlan(collectionPlanRecord(modes) && collectionPlanRecord(condiments) && collectionPlanRecord(exclusions));
  for (const [mode, rules] of Object.entries(collectionModes)) {
    const settings = modes[mode];
    checkCollectionPlanEquipment(settings);
    checkCollectionPlan(collectionPlanInteger(settings.people, 0, 5) && collectionPlanTarget(mode, "", settings.target)
      && typeof settings.usePriorities === "boolean" && collectionPlanRecord(settings.areaTargets) && collectionPlanRecord(settings.priorities));
    checkCollectionPlan(Object.entries(settings.areaTargets).every(([area, target]) =>
      collectionPlanArea(mode, area) && collectionPlanTarget(mode, area, target)));
    checkCollectionPlan(legacy || collectionPlanRecord(settings.areaPeople));
    checkCollectionPlan(Object.entries(settings.areaPeople || {}).every(([area, people]) =>
      collectionPlanArea(mode, area) && collectionPlanInteger(people, 0, 5)));
    checkCollectionPlan(Object.entries(settings.priorities).every(([area, priority]) =>
      collectionPlanArea(mode, area) && collectionPlanInteger(priority, 1, Object.keys(rules.areas).length)));
  }
  for (const [area, [, choices]] of Object.entries(condimentAreas)) {
    checkCollectionPlan(collectionPlanInteger(condiments[area], 0, choices.length - 1));
  }
  checkCollectionPlan(collectionPlanRecord(vegMaterials) && Object.entries(vegMaterials).every(([area, material]) =>
    collectionPlanArea("veg", area) && findVegMap(area)?.materials.some(({ name }) => name === material)));
  const restoredChefs = exclusions.restoredChefs ?? [];
  const savedLabTeams = exclusions.labTeams ?? [];
  checkCollectionPlan(typeof (exclusions.labActive ?? false) === "boolean" && Array.isArray(savedLabTeams)
    && (exclusions.labTeams === undefined || savedLabTeams.length === labTeams.length)
    && savedLabTeams.every((team) => Array.isArray(team) && team.length === 5 && team.every((id) => id === 0 || collectionCatalog.chefs.has(id))));
  checkCollectionPlan(Array.isArray(exclusions.chefs) && exclusions.chefs.every((id) => collectionCatalog.chefs.has(id))
    && Array.isArray(restoredChefs) && restoredChefs.every((id) => collectionCatalog.chefs.has(id))
    && Array.isArray(exclusions.equips) && exclusions.equips.every((id) => collectionCatalog.equips.has(id))
    && typeof exclusions.gifts === "boolean" && typeof (exclusions.gains ?? false) === "boolean"
    && typeof (exclusions.paid ?? false) === "boolean", "排除名单含有当前图鉴无法识别的记录。");

  const maxTeams = Object.values(collectionModes).reduce((count, rules) => count + Object.keys(rules.areas).length, 0);
  checkCollectionPlan(Array.isArray(teams) && teams.length <= maxTeams);
  const results = new Map();
  const pins = new Map();
  const batches = new Map();
  const locked = { excluded: new Set(), uniqueUsed: 0 };
  for (const team of teams) {
    checkCollectionPlan(collectionPlanRecord(team) && collectionPlanArea(team.mode, team.area));
    const { mode, area, people, target, item, source, gear, settings, material = "", baseTrainingBonus = 0, unassigned } = team;
    const key = collectionBoardKey(mode, area);
    const map = mode === "veg" ? findVegMap(area) : null;
    checkCollectionPlan(!results.has(key) && collectionPlanInteger(people, 0, 5) && collectionPlanTarget(mode, area, target)
      && collectionPlanInteger(item, 0, mode === "condiment" ? condimentAreas[area][1].length - 1 : 0)
      && collectionPlanInteger(team.batch, 0, maxTeams) && Array.isArray(team.members) && team.members.length <= 5
      && ["locked", "edited", "pinsOnly"].every((flag) => typeof team[flag] === "boolean"));
    checkCollectionPlanSource(team);
    checkCollectionPlanEquipment(settings);
    if (unassigned !== undefined) {
      checkCollectionPlan(collectionPlanRecord(unassigned) && (
        unassigned.reason === "stopped"
        || (unassigned.reason === "allocation" && typeof unassigned.optimal === "boolean")
        || (unassigned.reason === "requirements" && Number.isFinite(unassigned.points)
          && collectionPlanInteger(unassigned.people, 0, 5))));
    }
    checkCollectionPlan(material === "" || map?.materials.some(({ name }) => name === material));
    checkCollectionPlan(Number.isFinite(baseTrainingBonus) && baseTrainingBonus >= 0 && baseTrainingBonus <= 10000
      && (mode === "veg" || baseTrainingBonus === 0));
    const job = collectionJob(mode, area, item, mode === "condiment" ? condimentTarget : target, people, map,
      { ...bonusOptions, baseTrainingBonus, bonusObjective: false,
        trainingEffects: mode === "condiment" ? [] : gatheringTrainingEffects(collectionCatalog, collectionTrainingArchive(), view.training !== "mine") }, material);
    const fixed = new Map();
    const occupied = { excluded: new Set(), uniqueUsed: 0 };
    const loadouts = team.members.map((member) => {
      checkCollectionPlan(collectionPlanRecord(member));
      const catalogChef = collectionCatalog.chefs.get(member.chef);
      const equip = member.equip === 0 ? null : collectionCatalog.equips.get(member.equip);
      checkCollectionPlan(catalogChef && (equip || member.equip === 0), `${area}的厨师或厨具已不在当前图鉴中。`);
      const { gatherPoints = {} } = member;
      checkCollectionPlan(collectionPlanRecord(gatherPoints) && Object.entries(gatherPoints).every(([field, value]) =>
        Object.hasOwn(gatherFields, field) && collectionPlanInteger(value, 0, maxGatheringPoints)), `${area}的基础采集点无效。`);
      const chef = chefWithGatheringPoints(catalogChef, gatherPoints);
      const disk = collectionCatalog.disks.get(recordId(chef.disk));
      const layout = diskLayout(disk);
      checkCollectionPlan(Array.isArray(member.ambers) && member.ambers.length <= layout.length
        && collectionPlanInteger(member.level, 1, Math.max(100, disk?.maxLevel ?? 1))
        && typeof member.trained === "boolean" && typeof member.pinned === "boolean", `${area}的遗玉孔位或盘级无效。`);
      const ambers = member.ambers.map((id, slot) => {
        if (id === 0) return undefined;
        const jade = collectionCatalog.ambers.get(id);
        checkCollectionPlan(jade && (layout[slot] === 0 || jade.type === layout[slot]), `${area}的遗玉或孔位颜色与当前图鉴不符。`);
        return jade;
      });
      const entry = { chef, equip, ambers, level: member.level, trained: member.trained };
      checkCollectionPlan(!occupied.excluded.has(chef.chefId) && !(occupied.uniqueUsed & uniqueCollectionEquip(entry)), `${area}重复使用了厨师或唯一厨具。`);
      reserveCollectionTeam(occupied, [entry]);
      if (team.locked || member.pinned) {
        checkCollectionPlan(!locked.excluded.has(chef.chefId) && !(locked.uniqueUsed & uniqueCollectionEquip(entry)), "不同区域锁定了同一位厨师或同一件唯一厨具。");
        reserveCollectionTeam(locked, [entry]);
      }
      if (member.pinned) fixed.set(chef.chefId, entry);
      return entry;
    });
    checkCollectionPlan(!team.locked || loadouts.length > 0);
    if (fixed.size) pins.set(key, fixed);
    if (team.batch && !batches.has(team.batch)) batches.set(team.batch, Symbol("collection-plan"));
    results.set(key, {
      job, source, gear, settings: collectionPlanSettings(settings), batch: batches.get(team.batch),
      locked: team.locked, edited: team.edited, pinsOnly: team.pinsOnly, unassigned,
      loadouts, summary: summarizeCollectionTeam(collectionCatalog, loadouts, job),
    });
  }
  return { view, modes, condiments, exclusions, results, pins, harvest: bonusOptions, vegMaterials,
    regionalEquipment: readRegionalEquipment(data.regionalEquipment) };
}

function applyCollectionPlan(plan) {
  regionalEquipment = plan.regionalEquipment;
  setCollectionAllStatus();
  resetCollectionResult();
  collectionBoards.clear();
  collectionPins.clear();
  collapsedCollectionZones.clear();
  excludedChefs.clear();
  restoredCollectionChefs.clear();
  excludedEquips.clear();
  for (const [key, result] of plan.results) collectionBoards.set(key, result);
  for (const [key, members] of plan.pins) collectionPins.set(key, members);
  for (const id of plan.exclusions.chefs) excludedChefs.add(id);
  for (const id of plan.exclusions.restoredChefs ?? []) restoredCollectionChefs.add(id);
  for (const id of plan.exclusions.equips) excludedEquips.add(id);
  giftExclusionActive = plan.exclusions.gifts;
  paidExclusionActive = Boolean(plan.exclusions.paid);
  gainExclusionActive = Boolean(plan.exclusions.gains);
  collectLabActive.checked = Boolean(plan.exclusions.labActive);
  for (const [index, team] of labTeams.entries()) team.splice(0, 5, ...(plan.exclusions.labTeams?.[index] || Array(5).fill(0)));
  renderCollectionLab();
  renderLimitedGiftChefs();
  renderLimitedGiftChefs("paid");
  renderCollectionGainExclusion();
  pruneRestoredCollectionChefs();
  Object.assign(collectionHarvest, plan.harvest);
  for (const [mode, rules] of Object.entries(collectionModes)) {
    const saved = plan.modes[mode];
    rules.people = saved.people;
    rules.target = mode === "condiment" ? condimentTarget : saved.target;
    collectionSettings[mode] = {
      ...collectionPlanSettings(saved), usePriorities: saved.usePriorities,
      areaPeople: new Map(Object.entries(saved.areaPeople || {})),
      areaTargets: new Map(mode === "condiment" ? [] : Object.entries(saved.areaTargets)),
      priorities: new Map(Object.entries(saved.priorities)),
    };
  }
  for (const area of condimentSelections.keys()) condimentSelections.set(area, plan.condiments[area]);
  vegMaterialSelections.clear();
  for (const [area, material] of Object.entries(plan.vegMaterials)) vegMaterialSelections.set(area, material);
  const { mode, area, source, gear, budget } = plan.view;
  for (const radio of collectionForm.elements["collection-mode"]) radio.checked = radio.value === mode;
  collectSource.value = source;
  collectGear.value = gear;
  collectJadeGear.value = plan.view.jadeGear ?? gear;
  collectTraining.value = plan.view.training ?? "full";
  collectModePriority.value = plan.view.modePriority ?? collectModePriority.options[0].value;
  byId("collection-search-budget").value = String(({ 8500: 1000, 28000: 5000 })[budget] ?? budget);
  byId("collection-board-status").textContent = "";
  renderCollectionMode();
  updateCollectionInputs();
  syncCollectionArchiveTeams();
  viewCollectionZone(area);
  renderCollectionBoard();
  renderCollectionExclusions("chef");
  renderCollectionExclusions("equip");
}

function restoreCollectionDraft() {
  collectionDraftReady = false;
  collectionDefaultPlan ??= exportCollectionPlan();
  renderSavedCollectionPlans();
  try {
    const saved = localStorage.getItem(collectionDraftKey());
    if (saved) {
      applyCollectionPlan(readCollectionPlan(JSON.parse(saved)));
      collectionPlanFeedback("已恢复上次的采集草稿。");
    } else {
      const view = { ...collectionDefaultPlan.view, source: collectionHasOwnedChefs() ? "owned" : "all" };
      applyCollectionPlan(readCollectionPlan({ ...collectionDefaultPlan, view }));
      collectionPlanFeedback("");
    }
  } catch {
    collectionPlanFeedback("上次的采集方案无法恢复。仍可导入 JSON 方案。", "error");
    return;
  }
  collectionDraftReady = true;
}

function saveCollectionDraft() {
  if (collectionState !== "ready" || collectionBusy || !collectionDraftReady) return;
  try {
    localStorage.setItem(collectionDraftKey(), JSON.stringify(exportCollectionPlan()));
  } catch {
    collectionPlanFeedback("浏览器无法保存采集方案，可使用「导出方案」保存 JSON。", "error");
  }
}

function readSavedCollectionPlans() {
  const saved = JSON.parse(localStorage.getItem(savedCollectionPlansKey()) ?? "[]");
  checkCollectionPlan(Array.isArray(saved), "无法读取已保存的方案。");
  return saved.map((entry, index) => {
    if (!entry) return null;
    return typeof entry.name === "string" && entry.plan ? entry : { name: `方案 ${index + 1}`, plan: entry };
  });
}

function updateSavedCollectionPlanControls() {
  const count = savedCollectionPlanSelect.options.length - 1;
  savedCollectionPlanSelect.disabled = collectRun.disabled || !count;
  for (const action of ["load", "rename", "replace", "delete"]) {
    byId(`collection-plan-${action}`).disabled = savedCollectionPlanSelect.disabled || !savedCollectionPlanSelect.value;
  }
  const save = byId("collection-plan-save");
  save.disabled = collectRun.disabled || count >= savedCollectionPlanLimit;
  save.textContent = `保存新方案（${count}/${savedCollectionPlanLimit}）`;
}

function renderSavedCollectionPlans(plans, selection = "") {
  savedCollectionPlanSelect.replaceChildren(new Option("选择已保存方案", ""));
  try {
    (plans ?? readSavedCollectionPlans()).forEach((entry, index) => {
      if (entry) savedCollectionPlanSelect.add(new Option(entry.name, String(index + 1)));
    });
    savedCollectionPlanSelect.value = String(selection);
  } catch {
    collectionPlanFeedback("无法读取此浏览器的方案存档，可使用 JSON 导入。", "error");
  }
  updateSavedCollectionPlanControls();
}

savedCollectionPlanSelect.addEventListener("change", updateSavedCollectionPlanControls);

byId("collection-plan-save").addEventListener("click", () => {
  if (collectionBusy || collectionState !== "ready") return;
  try {
    const plans = readSavedCollectionPlans();
    checkCollectionPlan(plans.filter(Boolean).length < savedCollectionPlanLimit, "存档已满，请覆盖或删除一份已有方案。");
    const vacant = plans.indexOf(null);
    const index = vacant < 0 ? plans.length : vacant;
    const name = `方案 ${index + 1}`;
    plans[index] = { name, plan: exportCollectionPlan() };
    localStorage.setItem(savedCollectionPlansKey(), JSON.stringify(plans));
    renderSavedCollectionPlans(plans, index + 1);
    collectionPlanFeedback(`已保存为「${name}」。`, "success");
  } catch {
    collectionPlanFeedback("浏览器无法保存采集方案，可使用「导出方案」保存 JSON。", "error");
  }
});

byId("collection-plan-load").addEventListener("click", () => {
  const number = Number(savedCollectionPlanSelect.value);
  if (!number || collectionBusy || collectionState !== "ready") return;
  try {
    const entry = readSavedCollectionPlans()[number - 1];
    checkCollectionPlan(entry, "此方案已被删除。");
    const plan = readCollectionPlan(entry.plan);
    applyCollectionPlan(plan);
    collectionDraftReady = true;
    saveCollectionDraft();
    collectionPlanFeedback(`已加载「${entry.name}」，恢复队伍、锁定和配队设置。`, "success");
  } catch (error) {
    collectionPlanFeedback(`方案 ${number} 加载失败。${error.message}`, "error");
  }
});

for (const action of ["rename", "replace", "delete"]) {
  byId(`collection-plan-${action}`).addEventListener("click", () => {
    const number = Number(savedCollectionPlanSelect.value);
    if (!number || collectionBusy || collectionState !== "ready") return;
    try {
      const plans = readSavedCollectionPlans();
      const entry = plans[number - 1];
      checkCollectionPlan(entry, "此方案已被删除。");
      let message;
      if (action === "rename") {
        const name = window.prompt("请输入方案名称", entry.name)?.trim();
        if (!name) return;
        checkCollectionPlan(name.length <= 40, "方案名称最多 40 个字。");
        entry.name = name;
        message = `已重命名为「${name}」。`;
      } else if (action === "replace") {
        if (!window.confirm(`用当前队伍和配队设置覆盖「${entry.name}」？`)) return;
        entry.plan = exportCollectionPlan();
        message = `已覆盖「${entry.name}」。`;
      } else {
        if (!window.confirm(`删除「${entry.name}」？`)) return;
        plans[number - 1] = null;
        message = `已删除「${entry.name}」。`;
      }
      localStorage.setItem(savedCollectionPlansKey(), JSON.stringify(plans));
      renderSavedCollectionPlans(plans, action === "delete" ? "" : number);
      collectionPlanFeedback(message, "success");
    } catch (error) {
      collectionPlanFeedback(error.message, "error");
    }
  });
}

function downloadCollectionFile(file, name) {
  const url = URL.createObjectURL(file);
  const download = document.createElement("a");
  download.href = url;
  download.download = name;
  download.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

byId("collection-plan-export").addEventListener("click", () => {
  const body = JSON.stringify(exportCollectionPlan(), null, 2);
  downloadCollectionFile(new Blob([body], { type: "application/json" }), "爆炒江湖-采集方案.json");
  collectionPlanFeedback("已发起方案文件下载。");
});

byId("collection-plan-import").addEventListener("click", () => collectPlanFile.click());
collectPlanFile.addEventListener("change", async () => {
  const file = collectPlanFile.files[0];
  collectPlanFile.value = "";
  if (!file || collectionState !== "ready" || collectionBusy) return;
  try {
    checkCollectionPlan(file.size <= 1024 * 1024, "方案文件超过 1 MB，请选择本站导出的 JSON 文件。");
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch {
      throw new Error("无法读取 JSON，请选择完整的采集方案文件。");
    }
    if (collectionBusy) {
      collectionPlanFeedback("请等当前配队计算完成后再导入。", "error");
      return;
    }
    const plan = readCollectionPlan(data);
    if (collectionBoards.size && !window.confirm("导入会替换当前各区队伍、锁定和配队设置。是否继续？")) return;
    applyCollectionPlan(plan);
    saveCollectionDraft();
    const count = [...plan.results.values()].filter(({ loadouts }) => loadouts.length).length;
    const sourceNote = plan.view.source === "owned" && !collectionHasOwnedChefs() ? "当前未载入游戏档案，后续查询会使用全图鉴。" : "";
    collectionPlanFeedback(`已导入方案，恢复 ${count} 支队伍及配队设置。${sourceNote}`);
  } catch (error) {
    collectionPlanFeedback(error.message, "error");
  }
});
