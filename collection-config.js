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
const collectModePriority = byId("collection-mode-priority");
const collectAllStatus = byId("collection-all-status");
const collectUsePriorities = byId("collection-use-priorities");
const collectStatus = byId("collection-status");
const collectDefaultEquip = byId("collection-default-equip");
const collectFillEquip = byId("collection-fill-equip");
const collectEquipPickers = [[collectDefaultEquip, "defaultEquip", "自动选配"], [collectFillEquip, "fillEquip", "不启用"]];
const collectLabActive = byId("collection-lab-active");
const labTeams = Array.from({ length: 6 }, () => Array(5).fill(0));
const defaultVegPriorities = ["池塘", "牧场", "菜地", "猪圈", "作坊", "森林", "鸡舍", "菜棚"];
const collectUniqueEquipment = byId("collection-unique-equipment");
const collectUniqueNone = byId("collection-unique-none");
const collectUniqueOptions = [...collectUniqueEquipment.querySelectorAll("input")];
const collectSeason = byId("collection-season");
const collectMonthly = byId("collection-monthly");
const collectHarvestLevel = byId("collection-harvest-level");
const collectCondimentPool = byId("collection-condiment-pool");
const collectBulkSize = byId("collection-bulk-size");
const collectBulkTarget = byId("collection-bulk-target");
const collectAreaSetupList = byId("collection-area-setup-list");

const collectionModes = {
  veg: { label: "菜地区", areas: vegAreas, people: 4, target: 0, unit: "份" },
  jade: { label: "玉片区", areas: jadeAreas, people: 4, target: 60, unit: "片" },
  condiment: { label: "调料区", areas: condimentAreas, people: 5, target: condimentTarget, unit: "份" },
};
const collectionSettings = Object.fromEntries(Object.keys(collectionModes).map((mode) => [mode, {
  areaPeople: new Map(), areaTargets: new Map(), priorities: new Map(),
}]));
let regionalEquipment = emptyRegionalEquipment();

function emptyRegionalEquipment() {
  return { byCategory: { meat: [], fish: [], veg: [], creation: [] }, byArea: {} };
}

function regionalEquipmentPicker(label, selectedIds, setChecked) {
  const box = document.createElement("fieldset");
  box.className = "regional-equipment-picker";
  const title = document.createElement("legend");
  title.textContent = label;
  const search = document.createElement("input");
  search.type = "search";
  search.placeholder = "搜索厨具名称或编号";
  search.setAttribute("aria-label", label + "搜索厨具");
  const list = document.createElement("div");
  list.className = "regional-equipment-choices";
  const status = document.createElement("small");
  const stock = accountEquipmentStock();
  const render = () => {
    const selected = new Set(selectedIds());
    const term = normalizedText(search.value).trim();
    const equips = [...collectionCatalog.equips.values()].filter(({ name, equipId }) =>
      term ? normalizedText(`${name} ${equipId}`).includes(term) : selected.has(equipId) || stock.get(equipId) > 0);
    const config = { ...collectionSettings.veg, excludedEquips };
    status.textContent = [...selected].some((id) => stock.get(id) > 0 && allowedCollectionEquipment(id, config))
      ? `已选 ${selected.size} 件候选厨具` : "当前无可用候选厨具，允许空手计算。";
    list.replaceChildren(...equips.map(({ name, equipId }) => {
      const row = document.createElement("label");
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = selected.has(equipId);
      input.addEventListener("change", (event) => {
        event.stopPropagation();
        setChecked(equipId, input.checked);
        const focusId = equipId;
        render();
        list.querySelector(`[data-equip-id="${focusId}"]`)?.focus();
        collectionSettingsChanged("已更新区域厨具名单。");
      });
      input.dataset.equipId = equipId;
      row.append(input, `${name} · 库存 ${stock.get(equipId) || 0}`);
      return row;
    }));
  };
  search.addEventListener("input", render);
  box.append(title, search, status, list);
  render();
  return box;
}

function renderRegionalEquipment() {
  const panel = byId("collection-regional-equipment");
  panel.hidden = collectGear.value !== "regional" || collectMode() !== "veg" || !collectionCatalog;
  if (panel.hidden) return;
  const stock = accountEquipmentStock();
  const note = document.createElement("p");
  note.textContent = "已知库存来自导入时已装备的厨具。可补录账号的实际总数。区域允许空手，联合计算共用库存。";
  const inventory = document.createElement("details");
  const inventoryTitle = document.createElement("summary");
  inventoryTitle.textContent = "已知库存与补录";
  inventory.open = panel.querySelector("details")?.open || false;
  const items = [...collectionCatalog.equips.values()];
  const search = document.createElement("input");
  search.type = "search";
  search.placeholder = "搜索库存厨具";
  search.setAttribute("aria-label", "搜索库存厨具");
  const select = document.createElement("select");
  select.setAttribute("aria-label", "编辑库存的厨具");
  const count = document.createElement("input");
  count.type = "number";
  count.min = "0";
  count.step = "1";
  count.setAttribute("aria-label", "该厨具库存总数");
  const countLabel = document.createElement("label");
  countLabel.append("库存总数 ", count);
  const profile = currentArchiveIsDemo ? null : activeAccountProfile();
  const updateCount = () => {
    count.value = String(stock.get(Number(select.value)) || 0);
    count.max = collectionEquipBit(select.value) ? "1" : "9999";
    count.disabled = !profile || !select.value;
  };
  const filter = () => {
    const term = normalizedText(search.value).trim();
    select.replaceChildren(new Option("选择厨具", ""), ...items.filter(({ name, equipId }) =>
      term ? normalizedText(`${name} ${equipId}`).includes(term) : stock.has(equipId))
      .map(({ name, equipId }) => new Option(name, String(equipId))));
    updateCount();
  };
  search.addEventListener("input", filter);
  select.addEventListener("change", updateCount);
  const save = zoneButton("保存库存", () => {
    if (!profile || !select.value || !count.value || !count.checkValidity()) return;
    setAccountEquipmentStock(Number(select.value), Number(count.value));
    changed("已保存账号厨具库存。");
  });
  const reset = zoneButton("恢复导入数量", () => {
    if (!profile || !select.value) return;
    setAccountEquipmentStock(Number(select.value), undefined);
    changed("已恢复该厨具的导入数量。");
  });
  save.disabled = reset.disabled = !profile;
  const changed = (message) => {
    renderRegionalEquipment();
    renderCollectionAreaSetup("veg");
    collectionSettingsChanged(message);
  };
  filter();
  inventory.append(inventoryTitle, search, select, countLabel, save, reset);
  if (!profile) {
    const hint = document.createElement("p");
    hint.textContent = "请先在账号档案选择或导入账号，再补录库存。";
    inventory.append(hint);
  }
  const categories = document.createElement("div");
  categories.className = "regional-equipment-categories";
  for (const [field, caption] of Object.entries(gatherFields)) {
    const box = regionalEquipmentPicker(caption + "类共用", () => regionalEquipment.byCategory[field], (id, checked) => {
      const ids = regionalEquipment.byCategory[field].filter((item) => item !== id);
      regionalEquipment.byCategory[field] = checked ? [...ids, id] : ids;
      renderCollectionAreaSetup("veg");
    });
    box.append(zoneButton("推荐仓库厨具", () => {
      const recommended = items.filter(({ equipId, skill }) => stock.get(equipId) > 0
        && allowedCollectionEquipment(equipId, { ...collectionSettings.veg, excludedEquips })
        && skillEntries(collectionCatalog, skill).some(({ type, value }) => value > 0
          && (collectionStatFields[type] === field || type === "Material_Gain" || type === gatheringMaterialEffects[field])));
      regionalEquipment.byCategory[field] = [...new Set([...regionalEquipment.byCategory[field], ...recommended.map(({ equipId }) => equipId)])];
      changed("已将匹配的仓库厨具加入分类名单。");
    }));
    categories.append(box);
  }
  panel.replaceChildren(note, inventory, categories);
}
const collectionHarvest = { season: true, monthly: false, level: defaultHarvestLevel, poolMode: "highest" };
const vegMaterialSelections = new Map();
const condimentSelections = new Map([
  ["伊尹阁", 4], ["彭铿阁", 3], ["庖丁阁", 0], ["膳祖阁", 1], ["易牙阁", 2], ["樊正阁", 5],
]);

function collectMode() {
  return collectionForm.elements["collection-mode"].value;
}

function findVegMap(area) {
  return Object.hasOwn(harvestData.gardens, area) ? harvestData.gardens[area] : undefined;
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
    bonusObjective: false,
    trainingEffects: mode === "condiment" ? [] : gatheringTrainingEffects(collectionCatalog, collectionTrainingArchive(), collectTraining.value === "full") };
  return collectionJob(mode, area, condimentSelections.get(area) ?? 0, target, people, map, bonuses,
    mode === "veg" ? vegMaterialSelections.get(area) : "");
}

function collectionTargetStages(mode, area) {
  if (mode === "jade") return harvestData.jade[area]?.stages.map(([points]) => points) ?? jadeStages;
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
  const regional = mode === "veg" && collectGear.value === "regional" && collectionCatalog;
  const stock = regional ? accountEquipmentStock() : null;
  const expanded = new Set([...collectAreaSetupList.querySelectorAll("details[open]")].map((item) => item.dataset.area));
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
    if (regional) {
      const details = document.createElement("details");
      details.dataset.area = area;
      details.className = "regional-area-equipment";
      details.open = expanded.has(area);
      const heading = document.createElement("summary");
      heading.textContent = "自定义厨具";
      const enabled = document.createElement("input");
      enabled.type = "checkbox";
      const label = document.createElement("label");
      label.append(enabled, "启用地区自定义");
      const custom = regionalEquipment.byArea[area] || { enabled: false, add: [], remove: [] };
      enabled.checked = custom.enabled;
      const job = { area, keys: vegAreas[area] };
      const status = document.createElement("small");
      const updateStatus = () => {
        const count = regionalEquipmentIds(job, regionalEquipment).filter((id) =>
          stock.get(id) > 0 && allowedCollectionEquipment(id, { ...collectionSettings.veg, excludedEquips })).length;
        status.textContent = count ? `候选厨具 ${count} 种` : "无候选厨具，允许空手";
      };
      const picker = regionalEquipmentPicker(area + "候选厨具", () => regionalEquipmentIds(job, regionalEquipment), (id, checked) => {
        const inherited = regionalEquipment.byCategory[job.keys[0]].includes(id);
        custom.add = custom.add.filter((item) => item !== id);
        custom.remove = custom.remove.filter((item) => item !== id);
        if (checked && !inherited) custom.add.push(id);
        if (!checked && inherited) custom.remove.push(id);
        updateStatus();
      });
      picker.disabled = !custom.enabled;
      enabled.addEventListener("change", (event) => {
        event.stopPropagation();
        custom.enabled = enabled.checked;
        regionalEquipment.byArea[area] = custom;
        picker.disabled = !custom.enabled;
        updateStatus();
        collectionSettingsChanged("已更新区域厨具继承设置。");
      });
      const reset = zoneButton("恢复分类名单", () => {
        delete regionalEquipment.byArea[area];
        renderCollectionAreaSetup("veg");
        collectionSettingsChanged("已恢复分类名单。");
      });
      details.append(heading, label, reset, picker);
      updateStatus();
      row.append(status, details);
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
  const mask = collectionUniqueEquipMask(settings);
  for (const input of collectUniqueOptions) input.checked = Boolean(mask & collectionEquipBit(input.value));
  collectUniqueNone.setAttribute("aria-pressed", String(!mask));
  for (const [select, field, empty] of collectEquipPickers) {
    const selected = settings[field] || 0;
    const picker = select.closest("details");
    picker.hidden = collectGear.value === "regional" || (field === "fillEquip" && collectMode() !== "veg");
    picker.querySelector("summary span").textContent = collectionCatalog?.equips.get(selected)?.name || empty;
    const search = normalizedText(byId(select.id + "-search").value).trim();
    const items = [...(collectionCatalog?.equips.values() || [])].filter((item) =>
      normalizedText(`${item.name} ${item.equipId} ${item.galleryId ?? ""}`).includes(search));
    select.replaceChildren(new Option(empty, "0"), ...items.map((item) => {
      const disabled = !allowedCollectionEquipment(item.equipId, { ...settings, excludedEquips });
      const option = new Option(item.name + (disabled ? "（不可用）" : ""), String(item.equipId));
      option.disabled = disabled;
      return option;
    }));
    select.value = String(selected);
  }
  byId("collection-config-note").hidden = collectGear.value === "regional";
  renderRegionalEquipment();
}

function collectionAreaPriority(mode, area, custom = collectionSettings[mode].usePriorities) {
  const defaultPriority = mode === "veg" ? defaultVegPriorities.indexOf(area) + 1 : 1;
  return (custom ? collectionSettings[mode].priorities.get(area) : undefined) ?? defaultPriority;
}

function renderCollectionPriorityOrder(mode) {
  const rank = (area) => collectionAreaPriority(mode, area);
  const areas = Object.keys(collectionModes[mode].areas).sort((a, b) => rank(a) - rank(b));
  byId("collection-priority-order").textContent = "当前优先级 " + areas.map((area, index) =>
    (index ? (rank(areas[index - 1]) === rank(area) ? " ≥ " : " ＞ ") : "") + (area === "池塘" ? "鱼塘" : area)).join("");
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
    select.value = String(collectionAreaPriority(mode, area, true));
    label.append(area, select);
    return label;
  }));
  renderCollectionPriorityOrder(mode);
}

function collectionLabExcluded() {
  return new Set(collectLabActive.checked ? labTeams.flat().filter(Boolean) : []);
}

function renderCollectionLab() {
  const container = byId("collection-lab-teams");
  container.hidden = !collectLabActive.checked;
  const chefs = [...(collectionCatalog?.chefs.values() || [])];
  byId("collection-lab-chefs").replaceChildren(...chefs.map(({ name, chefId }) => new Option(name, name + " #" + chefId)));
  container.replaceChildren(...labTeams.map((team, pot) => {
    const row = document.createElement("fieldset");
    const title = document.createElement("legend");
    title.textContent = `研发锅 ${pot + 1}`;
    row.append(title);
    team.forEach((id, slot) => {
      const input = document.createElement("input");
      input.type = "text";
      input.setAttribute("list", "collection-lab-chefs");
      input.setAttribute("aria-label", `研发锅 ${pot + 1} 厨师 ${slot + 1}`);
      input.placeholder = "搜索厨师";
      const label = (value) => collectionCatalog?.chefs.get(value)?.name || "";
      input.value = label(id);
      input.addEventListener("change", () => {
        const query = normalizedText(input.value).trim();
        const chef = chefs.find(({ name, chefId }) => normalizedText(name) === query || String(chefId) === query || normalizedText(name + " #" + chefId) === query);
        if (query && (!chef || (chef.chefId !== team[slot] && labTeams.some((members) => members.includes(chef.chefId))))) {
          input.value = label(team[slot]);
          collectionSettingsChanged(chef ? "该厨师已经在实验室名单里。" : "请选择匹配的厨师，或输入准确姓名或编号。");
          return;
        }
        team[slot] = chef?.chefId || 0;
        input.value = label(team[slot]);
        renderCollectionExclusions("chef");
        collectionSettingsChanged("已更新实验室排除名单。");
        renderCollectionBoard();
      });
      row.append(input);
    });
    return row;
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

  collectHarvestLevel.closest("label").hidden = !veg;
  collectCondimentPool.closest("label").hidden = !condiment;
  collectHarvestLevel.value = String(collectionHarvest.level);
  collectCondimentPool.value = collectionHarvest.poolMode;
  collectSeason.checked = collectionHarvest.season;
  collectMonthly.checked = collectionHarvest.monthly;
  byId("collection-method").textContent = condiment
    ? "调料按所选入池模式试算，每周期模拟抽取一次。队伍达标后比较目标品质的结算抽数，掉落期望按各品质抽数乘对应概率。"
    : veg
      ? "菜园按地点等级、采集点和测试服 1.24 的食材耗时试算。季节循环按四季各 7 天加权。"
      : "玉片按测试服 1.24 点数低档估算满仓产量。时产相同时优先匹配基础采集属性。";
  collectArea.replaceChildren(...Object.entries(rules.areas).map(([name, config]) => {
    const label = condiment ? techniqueNames[config[0]] : config.map((key) => gatherFields[key]).join("＋");
    return new Option(`${condiment ? harvestData.condiments[name].name : name} · ${label}`, name);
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
  const source = collectJadeGear.value === "preview"
    ? "已修炼厨师的遗玉按满盘级和突破试配，同时比较套装与散件。"
    : collectJadeGear.value === "current" ? "查询时按当前档案同步遗玉与盘级，缺失的盘级按 1 级。" : "";
  const simulation = collectSource.value === "all" ? " 全图鉴厨师按已修炼计算。" : currentArchiveIsDemo ? " 当前为模拟档案。" : "";
  const archiveGear = collectGear.value === "current" ? " 查询时按当前档案同步已锁厨师的厨具。" : "";
  const lockNote = collectGear.value !== "current" || collectJadeGear.value !== "current"
    ? " 图鉴试配和不计配装仅应用于新选配装，已锁配装保留。" : "";
  byId("collection-input-note").textContent = `${source}${simulation}${archiveGear}${lockNote}`.trim();
  collectRun.disabled = collectJoint.disabled = collectAllJoint.disabled = collectionBusy || collectionState !== "ready";
  byId("collection-cancel").hidden = !collectionBusy;
  for (const [select] of collectEquipPickers) select.disabled = byId(select.id + "-search").disabled = collectionState !== "ready";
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
  } else if (input === collectSeason || input === collectMonthly || input === collectHarvestLevel || input === collectCondimentPool) {
    collectionHarvest.season = collectSeason.checked;
    collectionHarvest.monthly = collectMonthly.checked;
    collectionHarvest.level = Number(collectHarvestLevel.value);
    collectionHarvest.poolMode = collectCondimentPool.value;
    collectionSettingsChanged("已按新条件重算现有队伍的估算。");
    refreshCollectionForecasts();
  } else if (input === collectSize || input === collectTarget || input.dataset.setting) {
    const field = input.dataset.setting || (input === collectSize ? "areaPeople" : "areaTargets");
    setCollectionAreaSetting(input.closest(".collection-area-setting")?.dataset.area || collectArea.value, field, Number(input.value));
    collectionSettingsChanged(status);
  } else if (input === collectItem) {
    collectionSettingsChanged(status);
    setCondimentSelection(collectArea.value, Number(input.value));
  } else if (input === collectModePriority) {
    collectionSettingsChanged("已更新全区域联合计算的类型优先级。");
  } else if (input === collectUsePriorities || input.closest("#collection-area-priorities")) {
    if (input === collectUsePriorities) {
      settings.usePriorities = input.checked;
      byId("collection-priority-panel").hidden = !input.checked;
    } else settings.priorities.set(input.dataset.area, Number(input.value));
    renderCollectionPriorityOrder(collectMode());
    collectionSettingsChanged(status);
  } else if (input === collectSource || input === collectGear || input === collectJadeGear || input === collectTraining || input === collectDefaultEquip || input === collectFillEquip
    || collectUniqueOptions.includes(input) || ["collection-equip150", "collection-search-budget"].includes(input.id)) {
    if (input === collectSource && input.value === "owned" && collectGear.value !== "regional") collectGear.value = "current";
    if (input === collectTraining && collectionCatalog) {
      for (const result of collectionBoards.values()) {
        const { mode, area } = result.job;
        result.job.baseTrainingBonus = collectionBaseTrainingBonus(mode, area);
        result.job.trainingEffects = mode === "condiment" ? [] : gatheringTrainingEffects(collectionCatalog, collectionTrainingArchive(), collectTraining.value === "full");
      }
      refreshCollectionForecasts();
    }
    const picker = collectEquipPickers.find(([select]) => select === input);
    if (picker) {
      settings[picker[1]] = Number(input.value);
      byId(input.id + "-search").value = "";
      const panel = input.closest("details");
      panel.open = false;
      panel.querySelector("summary").focus();
      renderDefaultCollectionEquipment();
    }
    if (collectUniqueOptions.includes(input)) {
      settings.uniqueEquipMask = collectUniqueOptions.reduce((mask, option) => mask | (option.checked ? collectionEquipBit(option.value) : 0), 0);
      renderDefaultCollectionEquipment();
    }
    if (input.id === "collection-equip150") settings.equip150 = input.checked;
    updateCollectionInputs();
    if (input === collectSource || input === collectGear || input === collectJadeGear) {
      syncCollectionArchiveTeams();
      if (input === collectGear || input === collectSource) {
        if (input === collectGear && collectGear.value === "regional" && collectMode() === "veg") {
          byId("collection-config-title").closest("details").open = true;
        }
        renderDefaultCollectionEquipment();
        renderCollectionAreaSetup(collectMode());
      }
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
  for (const [select] of collectEquipPickers) {
    const search = byId(select.id + "-search");
    search.addEventListener("input", renderDefaultCollectionEquipment);
    select.closest("details").addEventListener("toggle", () => {
      if (select.closest("details").open) search.focus();
    });
    search.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        select.focus();
      }
    });
  }
  document.addEventListener("click", (event) => {
    for (const [select] of collectEquipPickers) {
      const picker = select.closest("details");
      if (!picker.contains(event.target)) picker.open = false;
    }
  });
  collectLabActive.addEventListener("change", () => {
    renderCollectionLab();
    renderCollectionExclusions("chef");
    collectionSettingsChanged("已更新实验室排除设置。");
    renderCollectionBoard();
  });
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
