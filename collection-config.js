"use strict";

const collectionForm = byId("collection-form");
const collectArea = byId("collection-area");
const collectItem = byId("collection-item");
const collectSize = byId("collection-size");
const collectTarget = byId("collection-target");
const collectSource = byId("collection-source");
const collectGear = byId("collection-gear");
const collectJadeGear = byId("collection-jade-gear");
const collectTraining = byId("collection-training");
const collectRun = byId("collection-run");
const collectJoint = byId("collection-joint");
const collectAllJoint = byId("collection-all-joint");
const collectAllStatus = byId("collection-all-status");
const collectUsePriorities = byId("collection-use-priorities");
const collectStatus = byId("collection-status");
const collectDefaultEquip = byId("collection-default-equip");
const collectUniqueEquipment = byId("collection-unique-equipment");
const collectUniqueNone = byId("collection-unique-none");
const collectUniqueOptions = [...collectUniqueEquipment.querySelectorAll("input")];
const collectDefaultEquipSearch = byId("collection-default-equip-search");
const collectSeason = byId("collection-season");
const collectMonthly = byId("collection-monthly");
const collectBulkSize = byId("collection-bulk-size");
const collectBulkTarget = byId("collection-bulk-target");
const collectAreaSetupList = byId("collection-area-setup-list");

const collectionModes = {
  veg: { label: "菜地区", areas: vegAreas, people: 4, target: 0, unit: "份" },
  jade: { label: "玉片区", areas: jadeAreas, people: 4, target: 60, unit: "片" },
  condiment: { label: "调料区", areas: condimentAreas, people: 5, target: condimentTarget },
};
const collectionSettings = Object.fromEntries(Object.keys(collectionModes).map((mode) => [mode, {
  areaPeople: new Map(), areaTargets: new Map(), priorities: new Map(),
}]));
const collectionHarvest = { season: true, monthly: false };
const vegMaterialSelections = new Map();
const condimentSelections = new Map([
  ["伊尹阁", 4], ["彭铿阁", 3], ["庖丁阁", 0], ["膳祖阁", 1], ["易牙阁", 2], ["樊正阁", 5],
]);

function collectMode() {
  return collectionForm.elements["collection-mode"].value;
}

function findVegMap(area) {
  return collectionCatalog?.source.maps?.find((map) => map.name === area);
}

function collectionAreaSettings(mode, area) {
  const rules = collectionModes[mode];
  const settings = collectionSettings[mode];
  return {
    people: settings.areaPeople.get(area) ?? rules.people,
    target: mode === "condiment" ? condimentTarget : settings.areaTargets.get(area) ?? rules.target,
  };
}

function collectionBaseTrainingBonus(mode, area) {
  if (mode !== "veg" || !collectionCatalog) return 0;
  const full = collectTraining.value === "full";
  const { gathering } = summarizeBaseTraining(collectionCatalog, full ? null : collectionTrainingArchive(), full);
  return gathering[vegAreas[area]?.[0]] || 0;
}

function collectionTrainingArchive() {
  return activeAccountProfile()?.archive || currentArchive;
}

function currentCollectionJob(area = collectArea.value, mode = collectMode()) {
  const { people, target } = collectionAreaSettings(mode, area);
  const map = mode === "veg" ? findVegMap(area) : null;
  const bonuses = { ...collectionHarvest, baseTrainingBonus: collectionBaseTrainingBonus(mode, area),
    bonusObjective: mode === "veg" && !vegMaterialSelections.get(area),
    trainingEffects: mode === "condiment" ? [] : gatheringTrainingEffects(collectionCatalog, collectionTrainingArchive(), collectTraining.value === "full") };
  return collectionJob(mode, area, condimentSelections.get(area) ?? 0, target, people, map, bonuses,
    mode === "veg" ? vegMaterialSelections.get(area) : "");
}

function collectionTargetStages(mode, area) {
  if (mode === "jade") return jadeStages;
  if (mode === "condiment") return condimentStages;
  return [...new Set((findVegMap(area)?.materials || []).map(({ skill }) => skill))].sort((left, right) => left - right);
}

function collectionNumberOptions(numbers, unit, optional = true) {
  const options = numbers.map((value) => new Option(`${value} ${unit}`, String(value)));
  if (optional) options.unshift(new Option("不要求", "0"));
  return options;
}

function collectionTargetOptions(mode, area) {
  return mode === "condiment" ? collectionNumberOptions([condimentTarget], "点", false)
    : collectionNumberOptions(collectionTargetStages(mode, area), "点");
}

function renderCollectionAreaControls(area = collectArea.value) {
  const mode = collectMode();
  const { people, target } = collectionAreaSettings(mode, area);
  collectSize.value = String(people);
  collectTarget.replaceChildren(...collectionTargetOptions(mode, area));
  collectTarget.disabled = mode === "condiment";
  collectTarget.value = String(target);
  renderCollectionItems();
}

function renderCollectionItems() {
  const condiment = collectMode() === "condiment";
  byId("collection-item-label").hidden = !condiment;
  collectItem.disabled = !condiment || Boolean(collectionBoards.get(collectionBoardKey("condiment", collectArea.value))?.locked);
  if (!condiment) return;
  const area = collectArea.value;
  const [technique, items] = condimentAreas[area];
  collectItem.replaceChildren(...items.map((name, index) => {
    const flavor = flavorNames[condimentFlavors[index]];
    const type = flavor ? techniqueNames[technique] + flavor : "单加" + techniqueNames[technique];
    return new Option(`${name}（${type}）`, String(index));
  }));
  collectItem.value = String(condimentSelections.get(area) ?? 0);
}

const collectionSizes = [1, 2, 3, 4, 5];

function renderCollectionAreaSetup(mode) {
  const areas = Object.keys(collectionModes[mode].areas);
  const common = collectionTargetStages(mode, areas[0]).filter((stage) => areas.every((area) =>
    collectionTargetStages(mode, area).includes(stage)));
  collectBulkSize.replaceChildren(new Option("保留现状", ""), ...collectionNumberOptions(collectionSizes, "人"));
  collectBulkTarget.replaceChildren(new Option("保留现状", ""), ...collectionNumberOptions(common, "点"));
  if (mode === "veg") collectBulkTarget.add(new Option("满采集点", "max"));
  collectBulkTarget.parentElement.hidden = mode === "condiment";
  collectAreaSetupList.replaceChildren(...areas.map((area) => {
    const { people, target } = collectionAreaSettings(mode, area);
    const row = document.createElement("div");
    row.className = "collection-area-setting";
    row.dataset.area = area;
    const name = document.createElement("strong");
    name.textContent = area;
    row.append(name);
    for (const [field, caption, value, options] of [
      ["areaPeople", "人数", people, collectionNumberOptions(collectionSizes, "人")],
      ["areaTargets", "采集点", target, collectionTargetOptions(mode, area)],
    ]) {
      const label = document.createElement("label");
      const select = document.createElement("select");
      select.dataset.setting = field;
      select.setAttribute("aria-label", area + caption);
      select.disabled = mode === "condiment" && field === "areaTargets";
      select.replaceChildren(...options);
      select.value = String(value);
      label.append(caption, select);
      row.append(label);
    }
    return row;
  }));
  byId("collection-setup-note").textContent = mode === "veg"
    ? "选择「满采集点」会为各地点分别设定最高档位。已锁队伍沿用原编队。"
    : mode === "condiment" ? "调料区固定以 1080 点为目标。已锁队伍沿用原编队。"
      : "单区查询和联合计算都使用这里的人数与采集点。已锁队伍沿用原编队。";
}

function renderDefaultCollectionEquipment() {
  const settings = collectionSettings[collectMode()];
  const selected = settings.defaultEquip || 0;
  const mask = collectionUniqueEquipMask(settings);
  for (const input of collectUniqueOptions) input.checked = Boolean(mask & collectionEquipBit(input.value));
  collectUniqueNone.setAttribute("aria-pressed", String(!mask));
  const search = normalizedText(collectDefaultEquipSearch.value).trim();
  const items = [...(collectionCatalog?.equips.values() || [])].filter((item) => item.equipId === selected
    || normalizedText(`${item.name} ${item.equipId} ${item.galleryId ?? ""}`).includes(search));
  collectDefaultEquip.replaceChildren(new Option("自动选配", "0"), ...items.map((item) => {
    const excluded = excludedEquips.has(item.equipId);
    const uniqueBit = collectionEquipBit(item.equipId);
    const uniqueDisabled = uniqueBit && !(mask & uniqueBit);
    const option = new Option(item.name + (excluded ? "（已排除）" : uniqueDisabled ? "（唯一厨具已关闭）" : ""), String(item.equipId));
    option.disabled = excluded || uniqueDisabled;
    return option;
  }));
  collectDefaultEquip.value = String(selected);
}

function renderCollectionPriorities(mode) {
  const settings = collectionSettings[mode];
  const areas = Object.keys(collectionModes[mode].areas);
  collectUsePriorities.checked = Boolean(settings.usePriorities);
  byId("collection-priority-panel").hidden = !settings.usePriorities;
  byId("collection-area-priorities").replaceChildren(...areas.map((area) => {
    const label = document.createElement("label");
    const select = document.createElement("select");
    select.dataset.area = area;
    select.setAttribute("aria-label", area + "优先级");
    select.replaceChildren(...areas.map((_, index) => new Option(String(index + 1), String(index + 1))));
    select.value = String(settings.priorities.get(area) ?? 1);
    label.append(area, select);
    return label;
  }));
}

function renderCollectionMode() {
  const mode = collectMode();
  const veg = mode === "veg";
  const condiment = mode === "condiment";
  const rules = collectionModes[mode];
  const settings = collectionSettings[mode];
  byId("jade-base-table").hidden = mode !== "jade";
  byId("collection-food-guide").hidden = !veg;
  byId("collection-food-guide-link").hidden = !veg;
  collectJoint.textContent = veg ? "八区联合计算" : "六区联合计算";
  byId("collection-config-title").textContent = rules.label + "配置";
  byId("collection-board-title").textContent = veg ? "八区队伍" : "六区队伍";
  byId("collection-equip150-label").hidden = !condiment;
  byId("collection-equip150").checked = Boolean(settings.equip150);
  collectSeason.closest("label").hidden = !veg;
  collectSeason.checked = collectionHarvest.season;
  collectMonthly.checked = collectionHarvest.monthly;
  byId("collection-method").textContent = condiment
    ? "调料按档位和折算加成比较，月卡单独标示。"
    : veg
      ? "季节循环按 28 天估算，每个区域 7 天有加成。各情况分别向上取整，再按暴击概率和季节天数加权。"
      : "各暴击情况分别计算产量，月卡作为最后一层加成，再按概率加权。";
  collectArea.replaceChildren(...Object.entries(rules.areas).map(([name, config]) => {
    const label = condiment ? techniqueNames[config[0]] : config.map((key) => gatherFields[key]).join("＋");
    return new Option(`${name} · ${label}`, name);
  }));
  collectSize.replaceChildren(...collectionNumberOptions(collectionSizes, "人"));
  renderCollectionAreaControls();
  renderCollectionAreaSetup(mode);
  renderDefaultCollectionEquipment();
  renderCollectionPriorities(mode);
  renderCollectionBoard();
}

function collectionHasOwnedChefs() {
  return Array.isArray(currentArchive?.chefs) && currentArchive.chefs.some((record) => recordStatus(record?.got) === true);
}

function updateCollectionInputs() {
  const owned = collectionHasOwnedChefs();
  collectSource.querySelector('[value="owned"]').disabled = !owned;
  if (collectSource.value === "owned" && !owned) collectSource.value = "all";
  collectGear.querySelector('[value="current"]').disabled = collectSource.value !== "owned";
  if (collectGear.value === "current" && collectSource.value !== "owned") collectGear.value = "preview";
  collectJadeGear.querySelector('[value="current"]').disabled = collectSource.value !== "owned";
  if (collectJadeGear.value === "current" && collectSource.value !== "owned") collectJadeGear.value = "preview";
  const score = collectMode() === "veg" ? "总采集加成或优先食材时产" : collectMode() === "condiment" ? "折算加成" : "玉片时产";
  const note = `单区查询优先满足人数和档位，再比较${score}。条件不足时显示接近的队伍。`;
  const source = collectJadeGear.value === "preview"
    ? "已修炼厨师的遗玉按满盘级和突破试配，同时比较套装与散件。"
    : collectJadeGear.value === "current" ? "遗玉沿用厨师档案。缺失的盘级按 1 级。" : "";
  const simulation = collectSource.value === "all" ? " 全图鉴厨师按已修炼计算。" : currentArchiveIsDemo ? " 当前为模拟档案。" : "";
  const archiveGear = collectGear.value === "current" ? " 查询时按当前档案同步已锁厨师的厨具。" : "";
  byId("collection-input-note").textContent = `${note} ${source}${simulation}${archiveGear}`;
  collectRun.disabled = collectJoint.disabled = collectAllJoint.disabled = collectionBusy || collectionState !== "ready";
  byId("collection-cancel").hidden = !collectionBusy;
  collectDefaultEquip.disabled = collectDefaultEquipSearch.disabled = collectionState !== "ready";
  byId("collection-plan-import").disabled = byId("collection-plan-export").disabled = byId("collection-plan-export-image").disabled
    = byId("collection-plan-save").disabled = collectRun.disabled;
  byId("collection-gift-exclude").disabled = byId("collection-gain-exclude").disabled = collectRun.disabled;
  byId("collection-paid-exclude").disabled = collectRun.disabled;
  if (typeof updateSavedCollectionPlanControls === "function") updateSavedCollectionPlanControls();
  byId("collection-retry").hidden = collectionState !== "error";
}

function collectionSettingsChanged(message) {
  collectionGeneration++;
  if (message) setCollectionAllStatus();
  byId("collection-board-status").textContent = message;
  if (collectionBusy) collectStatus.textContent = "设置已更改，可重新查询。";
  saveCollectionDraft();
}

function setCollectionAreaSetting(area, field, value) {
  if (field === "areaTargets" && collectMode() === "condiment") return;
  collectionSettings[collectMode()][field].set(area, value);
  const row = collectAreaSetupList.querySelector(`[data-area="${CSS.escape(area)}"] [data-setting="${field}"]`);
  if (row) row.value = String(value);
  if (collectArea.value === area) {
    (field === "areaPeople" ? collectSize : collectTarget).value = String(value);
    if (!collectionResult) renderEmptyCollectionTeam();
  }
}

function handleCollectionSettingsChange(event) {
  const input = event.target;
  const settings = collectionSettings[collectMode()];
  const status = "已更新计算条件，下次查询时使用。";
  if (input === collectArea || input.name === "collection-mode") {
    collectionSettingsChanged("");
    if (input.name === "collection-mode") renderCollectionMode();
    viewCollectionZone(collectArea.value);
  } else if (input === collectSeason || input === collectMonthly) {
    collectionHarvest.season = collectSeason.checked;
    collectionHarvest.monthly = collectMonthly.checked;
    collectionSettingsChanged("已按新加成重算现有队伍的估算。");
    refreshCollectionForecasts();
  } else if (input === collectSize || input === collectTarget || input.dataset.setting) {
    const field = input.dataset.setting || (input === collectSize ? "areaPeople" : "areaTargets");
    setCollectionAreaSetting(input.closest(".collection-area-setting")?.dataset.area || collectArea.value, field, Number(input.value));
    collectionSettingsChanged(status);
  } else if (input === collectItem) {
    collectionSettingsChanged(status);
    setCondimentSelection(collectArea.value, Number(input.value));
  } else if (input === collectUsePriorities || input.closest("#collection-area-priorities")) {
    if (input === collectUsePriorities) {
      settings.usePriorities = input.checked;
      byId("collection-priority-panel").hidden = !input.checked;
    } else settings.priorities.set(input.dataset.area, Number(input.value));
    collectionSettingsChanged(status);
  } else if (input === collectSource || input === collectGear || input === collectJadeGear || input === collectTraining || input === collectDefaultEquip
    || collectUniqueOptions.includes(input) || ["collection-equip150", "collection-search-budget"].includes(input.id)) {
    if (input === collectSource && input.value === "owned") collectGear.value = "current";
    if (input === collectTraining && collectionCatalog) {
      for (const result of collectionBoards.values()) {
        const { mode, area } = result.job;
        result.job.baseTrainingBonus = collectionBaseTrainingBonus(mode, area);
        result.job.trainingEffects = mode === "condiment" ? [] : gatheringTrainingEffects(collectionCatalog, collectionTrainingArchive(), collectTraining.value === "full");
      }
      refreshCollectionForecasts();
    }
    if (input === collectDefaultEquip) settings.defaultEquip = Number(input.value);
    if (collectUniqueOptions.includes(input)) {
      settings.uniqueEquipMask = collectUniqueOptions.reduce((mask, option) => mask | (option.checked ? collectionEquipBit(option.value) : 0), 0);
      renderDefaultCollectionEquipment();
    }
    if (input.id === "collection-equip150") settings.equip150 = input.checked;
    updateCollectionInputs();
    if (input === collectSource || input === collectGear) {
      syncCollectionArchiveTeams();
      viewCollectionZone(collectArea.value);
      renderCollectionBoard();
    }
    collectionSettingsChanged(status);
  }
}

function bindCollectionSettings() {
  collectUniqueNone.addEventListener("click", () => {
    collectionSettings[collectMode()].uniqueEquipMask = 0;
    renderDefaultCollectionEquipment();
    collectionSettingsChanged("已关闭唯一厨具，下次查询时使用。");
  });
  collectDefaultEquipSearch.addEventListener("input", renderDefaultCollectionEquipment);
  collectionForm.addEventListener("change", handleCollectionSettingsChange);
  byId("collection-bulk-apply").addEventListener("click", () => {
    if (collectBulkSize.value === "" && collectBulkTarget.value === "") return;
    for (const area of Object.keys(collectionModes[collectMode()].areas)) {
      if (collectBulkSize.value !== "") setCollectionAreaSetting(area, "areaPeople", Number(collectBulkSize.value));
      if (collectBulkTarget.value !== "") {
        const target = collectBulkTarget.value === "max" ? Math.max(0, ...collectionTargetStages(collectMode(), area)) : Number(collectBulkTarget.value);
        setCollectionAreaSetting(area, "areaTargets", target);
      }
    }
    collectionSettingsChanged("已将所选条件应用到当前采集组的全部区域。");
  });
}
