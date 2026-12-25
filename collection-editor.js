"use strict";

const collectEditor = byId("collection-editor");
const collectEditorSearch = byId("collection-editor-search");
const collectEditorFields = byId("collection-editor-fields");
let collectionEdit;

function collectionAssetOptions(items, current, idKey, terms, labelFor) {
  return [
    new Option("未装备", "0"),
    ...[...items].flatMap((item) => {
      const label = labelFor(item);
      const id = item[idKey];
      if (current !== id && terms.length) {
        const effects = skillRecords(collectionCatalog, item.skill).map(({ desc }) => plainDescription(desc)).join(" ");
        const searchable = normalizedText(`${label} ${id} ${item.galleryId ?? ""} ${effects}`);
        if (!terms.every((term) => searchable.includes(term))) return [];
      }
      return [new Option(label, String(id))];
    }),
  ];
}

function collectionJadesByRelevance(job) {
  const matchingTypes = new Set(job.keys.flatMap((key) => {
    const types = Object.keys(collectionStatFields).filter((type) => collectionStatFields[type] === key);
    if (job.mode === "veg") types.push(gatheringMaterialEffects[key]);
    return types;
  }));
  if (job.mode === "condiment") matchingTypes.add("Condiment_Gain");
  return [...collectionCatalog.ambers.values()].map((jade) => {
    const suit = collectionCatalog.amberSuits.get(jade.amberSuitId);
    const effects = [...skillEntries(collectionCatalog, jade.skill), ...skillEntries(collectionCatalog, suit?.skill)];
    const rank = effects.some(({ type, value }) => matchingTypes.has(type) && value > 0) ? 2
      : effects.some(({ type, value }) => (type === "Material_Gain" || type === "ChanceAdd") && value > 0) ? 1 : 0;
    return { jade, rank };
  }).sort((left, right) => right.rank - left.rank).map(({ jade }) => jade);
}

function addCollectionEditorField(label, key, options, selected, onChange) {
  const field = document.createElement("label");
  field.textContent = label;
  const select = document.createElement("select");
  select.id = `collection-editor-${key}`;
  select.replaceChildren(...options);
  select.value = String(selected);
  select.addEventListener("change", () => onChange(Number(select.value)));
  field.append(select);
  collectEditorFields.append(field);
}

function replacementChefs(index) {
  const result = collectionResult;
  const occupied = occupiedCollectionTeams(result);
  const others = result.summary.team.filter((_, member) => member !== index);
  reserveCollectionTeam(occupied, others);
  for (const other of collectionBoards.values()) {
    if (result !== other && result.batch && other.batch === result.batch) reserveCollectionTeam(occupied, other.loadouts);
  }
  occupied.excluded.add(result.loadouts[index].chef.chefId);
  const job = result.job.mode === "condiment" ? result.job : result.summary.activeJob;
  const people = result.loadouts.length;
  const fixedPoints = others.reduce((sum, entry) => sum + entry.points + people * entry.teamAura, 0);
  const candidateRate = collectionCandidateRate(job, people, others);
  const stockLimits = remainingCollectionEquipment(result, [result.loadouts[index]]);
  const liveGear = !stockLimits && collectGear.value === "current";
  const source = liveGear ? "owned" : result.source === "owned" && !collectionHasOwnedChefs() ? "all" : result.source;
  const gear = liveGear ? "current" : source === "all" && result.gear === "current" ? "preview" : result.gear;
  const candidates = collectionCandidates(collectionCatalog, job, source, gear, currentArchive, {
    ...result.settings, ...(liveGear ? collectionSettings[job.mode] : {}), excludedEquips, allowUnmatched: true,
    ...(stockLimits ? { stockLimits, ...(job.mode === "veg" ? { regionalIds: regionalEquipmentIds(job, regionalEquipment) } : {}) } : {}),
  });
  const compare = (left, right) => Number(right.entry.eligible) - Number(left.entry.eligible)
    || Math.min(right.points, job.target) - Math.min(left.points, job.target)
    || right.rate - left.rate || collectionAffinity(right.entry, job) - collectionAffinity(left.entry, job)
    || (job.mode === "condiment" && left.points >= job.target && right.points >= job.target ? left.points - right.points : right.points - left.points);
  return candidates.filter((group) => !occupied.excluded.has(group[0].chef.chefId))
    .flatMap((group) => {
      const options = group.filter((entry) => !(occupied.uniqueUsed & uniqueCollectionEquip(entry))).map((entry) => {
        const points = fixedPoints + entry.points + people * entry.teamAura;
        const rate = candidateRate(entry, points);
        return { entry, points, rate };
      });
      const best = options.sort(compare)[0];
      return best ? [best] : [];
    }).sort(compare);
}

function renderCollectionEditorFields() {
  const { index, type } = collectionEdit;
  const entry = collectionResult.loadouts[index];
  const terms = normalizedText(collectEditorSearch.value).trim().split(/\s+/).filter(Boolean);
  collectEditorFields.replaceChildren();
  if (type === "jade" && !entry.trained) {
    const link = document.createElement("a");
    link.href = "#chefs";
    link.textContent = "前往厨师档案";
    link.addEventListener("click", () => collectEditor.close());
    collectEditorFields.append(link);
    return;
  }
  if (type === "chef") {
    const candidates = collectionEdit.candidates.filter(({ entry }) => {
      const text = normalizedText(`${entry.chef.name} ${entry.chef.chefId} ${entry.chef.galleryId ?? ""}`);
      return terms.every((term) => text.includes(term));
    });
    const options = [
      new Option(candidates.length ? "选择新厨师" : "没有可用的厨师", "0"),
      ...candidates.map(({ entry, points }) => new Option(`${entry.chef.name} · 换后 ${points} 点`, String(entry.chef.chefId))),
    ];
    addCollectionEditorField("替换为", "chef", options, 0, (id) => {
      const next = candidates.find(({ entry }) => entry.chef.chefId === id);
      if (!next) return;
      collectionResult.loadouts[index] = cloneCollectionLoadout(next.entry);
      updateCollectionLoadout();
      collectEditor.close();
    });
    return;
  }
  if (type === "equip") {
    const holderFor = (id) => collectionEquipBit(id) && collectionResult.loadouts.find((item, other) =>
      index !== other && item.equip?.equipId === id);
    let reserved = occupiedCollectionTeams(collectionResult).uniqueUsed;
    if (collectionResult.batch) for (const result of collectionBoards.values()) {
      if (result !== collectionResult && result.batch === collectionResult.batch) {
        for (const item of result.loadouts) reserved |= uniqueCollectionEquip(item);
      }
    }
    const stock = remainingCollectionEquipment(collectionResult, [entry]);
    const blocked = (id) => (reserved & collectionEquipBit(id))
      || (holderFor(id) && collectionChefLocked(collectionResult, holderFor(id)))
      || (id && stock && (stock.get(id) || 0) + Number(Boolean(holderFor(id))) <= 0);
    const equipment = [...collectionCatalog.equips.values()].filter((equip) => equip === entry.equip || !excludedEquips.has(equip.equipId));
    const options = collectionAssetOptions(equipment, entry.equip?.equipId, "equipId", terms, (equip) => {
      const holder = holderFor(equip.equipId);
      return equip.name + (blocked(equip.equipId) ? "（库存不足或已占用）" : holder ? `（从${holder.chef.name}移来）` : "");
    });
    for (const option of options) if (blocked(Number(option.value))) option.disabled = true;
    addCollectionEditorField("厨具", "equip", options, entry.equip?.equipId ?? 0, (id) => {
      if (excludedEquips.has(id) || blocked(id)) return;
      const holder = holderFor(id);
      const equip = collectionCatalog.equips.get(id) || null;
      if (!canEditCollectionPoints(entry, { equip }) || (holder && !canEditCollectionPoints(holder, { equip: null }))) return;
      if (holder) holder.equip = null;
      entry.equip = equip;
      updateCollectionLoadout();
    });
    return;
  }

  const disk = collectionCatalog.disks.get(recordId(entry.chef.disk));
  const levels = Array.from({ length: Math.max(disk.maxLevel, entry.level) }, (_, offset) => new Option(`${offset + 1} 级`, String(offset + 1)));
  addCollectionEditorField("心法盘等级", "level", levels, entry.level, (level) => {
    if (!canEditCollectionPoints(entry, { level })) return;
    entry.level = level;
    updateCollectionLoadout();
  });
  diskLayout(disk).forEach((color, slot) => {
    const candidates = collectionEdit.jades.filter((jade) => color === 0 || jade.type === color);
    const current = entry.ambers[slot]?.amberId;
    const options = collectionAssetOptions(candidates, current, "amberId", terms, (jade) => {
      const suit = collectionCatalog.amberSuits.get(jade.amberSuitId);
      return `${jade.name} · ${diskColors[jade.type]}${suit ? " · " + suit.name : ""}`;
    });
    addCollectionEditorField(`第 ${slot + 1} 孔 · ${color ? diskColors[color] + "孔" : "万能孔"}`, `slot-${slot}`, options, current ?? 0, (id) => {
      const ambers = [...entry.ambers];
      ambers[slot] = collectionCatalog.ambers.get(id);
      if (!canEditCollectionPoints(entry, { ambers })) return;
      entry.ambers = ambers;
      updateCollectionLoadout();
    });
  });
}

function canEditCollectionPoints(entry, changes) {
  const job = collectionResult.job;
  const evaluate = (loadout) => collectionMetric(collectionCatalog, entry.chef, loadout, job).hasRequiredPoints;
  if (evaluate({ ...entry, ...changes }) || !evaluate(entry)) return true;
  renderCollectionEditorFields();
  byId("collection-editor-live").textContent = `${entry.chef.name}调整后会缺少本区采集点，已保留原配装。`;
  return false;
}

function collectionEditorSummary() {
  const result = collectionResult.summary;
  const stats = [`队伍 ${result.points} 点`, `期望采集加成 ${signedPoints(result.bonuses.score)}`];
  const estimate = result.yield;
  if (estimate) {
    const unit = collectionModes[collectionResult.job.mode].unit;
    stats.push(`单次 ${yieldNumber(estimate.minimum)}–${yieldNumber(estimate.maximum)} ${unit}`,
      `平均 ${yieldNumber(estimate.average)} ${unit}`, `每小时 ${yieldNumber(estimate.hourly)} ${unit}`);
  }
  byId("collection-editor-live").textContent = stats.join(" · ");
}

function collectionEditButton(result, index, type, compact = false) {
  const chef = result.loadouts[index].chef;
  const labels = { chef: ["更换", "更换厨师"], equip: ["厨具", "调整厨具"], jade: ["遗玉", "调整遗玉及盘级"] };
  const [shortLabel, fullLabel] = labels[type];
  const button = zoneButton(compact ? shortLabel : fullLabel, () => {
    if (collectionBusy) return;
    if (collectionResult !== result) viewCollectionZone(result.job.area);
    openCollectionEditor(index, type, button.id);
  });
  button.id = compact ? `collection-zone-edit-${result.job.area}-${type}-${chef.chefId}` : `collection-edit-${type}-${index}`;
  button.className = compact ? "collection-chef-pin" : "guide-name collection-result-edit";
  button.setAttribute("aria-label", `${chef.name}${fullLabel}`);
  const untrained = type === "jade" && !result.loadouts[index].trained;
  button.disabled = collectionBusy;
  if (untrained) button.title = "该厨师尚未修炼，心法盘未解锁";
  return button;
}

function openCollectionEditor(index, type, triggerId) {
  collectionEdit = { index, type, triggerId };
  const { chef, trained } = collectionResult.loadouts[index];
  if (type === "chef") collectionEdit.candidates = replacementChefs(index);
  if (type === "jade" && trained) collectionEdit.jades = collectionJadesByRelevance(collectionResult.job);
  const title = { chef: "更换厨师", equip: "厨具", jade: "遗玉及盘级" };
  byId("collection-editor-title").textContent = `${chef.name} · ${title[type]}`;
  byId("collection-editor-note").textContent = type === "equip"
    ? "更换后队伍会立即重算。唯一厨具可从未锁定的队友转给当前厨师。"
    : type === "chef" ? "换人会沿用本次查询的厨师范围和配装方式，并立即计算整队。"
      : trained ? `适合${collectionResult.job.area}的遗玉排在前面。为万能孔装玉时按已突破计算。`
        : "当前档案将这位厨师标记为未修炼。请在厨师档案确认修炼状态，再调整遗玉和盘级。";
  collectEditorSearch.value = "";
  collectEditorSearch.disabled = type === "jade" && !trained;
  byId("collection-editor-search-label").textContent = { chef: "搜索厨师", equip: "搜索厨具", jade: "搜索遗玉" }[type];
  collectEditorSearch.placeholder = { chef: "输入厨师姓名或编号", equip: "输入厨具名称、编号或效果", jade: "输入遗玉名称、套装或效果" }[type];
  renderCollectionEditorFields();
  collectionEditorSummary();
  collectEditor.showModal();
  (collectEditorSearch.disabled ? collectEditorFields.querySelector("a") : collectEditorSearch)?.focus();
}

function refreshCollectionEditor() {
  if (!collectEditor.open) return;
  collectionEditorSummary();
  if (collectionEdit.type === "equip") {
    renderCollectionEditorFields();
    byId("collection-editor-equip").focus();
  }
}

function bindCollectionEditor() {
  collectEditorSearch.addEventListener("input", renderCollectionEditorFields);
  byId("collection-editor-done").addEventListener("click", () => collectEditor.close());
  collectEditor.addEventListener("close", () => {
    const edit = collectionEdit;
    if (!edit) return;
    const trigger = byId(edit.triggerId) || byId(`collection-edit-${edit.type}-${edit.index}`);
    (trigger || collectStatus).focus({ preventScroll: true });
  });
}
