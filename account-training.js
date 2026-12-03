"use strict";

function chefTrainingSkills(catalog, chef) {
  return skillRecords(catalog, chef?.ultimateSkillList);
}

function summarizeBaseTraining(catalog, archive, fullTraining = false) {
  const technique = Object.fromEntries(Object.keys(techniqueNames).map((key) => [key, 0]));
  const all = { all: 0, male: 0, female: 0 };
  const limits = Array(5).fill(0);
  const prices = Array(5).fill(0);
  const gathering = Object.fromEntries(Object.keys(gatherFields).map((key) => [key, 0]));
  const sources = { team: [], personal: [], other: [] };
  const records = new Map(archiveRecords(archive?.chefs));
  let trained = 0;
  for (const chef of catalog.chefs.values()) {
    const record = records.get(chef.chefId);
    if (fullTraining ? record?.fullUlt === false
      : recordStatus(record?.got) !== true || recordStatus(record?.ult) !== true) continue;
    const skills = chefTrainingSkills(catalog, chef);
    if (skills.length) trained++;
    for (const skill of skills) {
      const entry = [chef.name, plainDescription(skill.desc)];
      const effects = skill.effect || [];
      if (effects.some(({ condition }) => condition === "Partial" || condition === "Next")) sources.team.push(entry);
      if (effects.some(({ condition }) => condition === "Self")) sources.personal.push(entry);
      const global = effects.filter(({ condition }) => condition === "Global");
      if (skill.isGlobalQuanJiFa && global.length && !global[0].conditionType) {
        const { tag, value } = global[0];
        all[tag === 1 ? "male" : tag === 2 ? "female" : "all"] += Number(value) || 0;
        continue;
      }
      let other = false;
      for (const { type, value, cal, rarity, conditionType, tag } of global) {
        const amount = Number(value) || 0;
        const key = type.toLowerCase();
        const material = Object.keys(gatheringMaterialEffects).find((field) => gatheringMaterialEffects[field] === type);
        if (conditionType || tag) other = true;
        else if (Object.hasOwn(technique, key) && cal === "Abs") technique[key] += amount;
        else if (material && cal === "Percent") gathering[material] += amount;
        else if (rarity >= 1 && rarity <= 5 && type === "MaxEquipLimit" && cal === "Abs") limits[rarity - 1] += amount;
        else if (rarity >= 1 && rarity <= 5 && type === "UseAll" && cal === "Percent") prices[rarity - 1] += amount;
        else other = true;
      }
      if (other) sources.other.push(entry);
    }
  }
  const mastered = archiveRecords(archive?.recipes).filter(([, record]) =>
    recordStatus(record.got) === true && recordStatus(record.ex) === true).length;
  return { technique, all, limits, prices, gathering, sources, trained, mastered };
}

function gatheringTrainingEffects(catalog, archive, full) {
  if (!catalog) return [];
  const records = new Map(archiveRecords(archive?.chefs));
  const owned = new Set();
  for (const chef of catalog.chefs.values()) {
    if (full || recordStatus(records.get(chef.chefId)?.got) === true) {
      for (const id of [chef.chefId, chef.baseChefId].map(recordId).filter(Boolean)) owned.add(id);
    }
  }
  const result = [];
  const applied = new Set();
  for (const chef of catalog.chefs.values()) {
    const record = records.get(chef.chefId);
    if (!full && !(recordStatus(record?.got) === true && recordStatus(record?.ult) === true)) continue;
    for (const skill of chefTrainingSkills(catalog, chef)) {
      if (applied.has(skill.skillId)) continue;
      applied.add(skill.skillId);
      for (const effect of skill.effect || []) {
        if (effect.condition !== "Global" || effect.cal !== "Abs" || !Object.hasOwn(gatherFields, collectionStatFields[effect.type])) continue;
        const ids = (effect.conditionValueList || []).map(recordId).filter(Boolean);
        if (effect.conditionType && !(effect.conditionType === "SwordsUnited" && ids.length && ids.every((id) => owned.has(id)))) continue;
        result.push({ type: effect.type, value: Number(effect.value), cal: effect.cal, tag: effect.tag || 0, ids });
      }
    }
  }
  return result;
}

function trainingRows(title, rows) {
  const section = document.createElement("section");
  const heading = document.createElement("h3");
  heading.textContent = title;
  const list = document.createElement("dl");
  for (const [label, value] of rows) {
    const item = document.createElement("div");
    const term = document.createElement("dt");
    const definition = document.createElement("dd");
    term.textContent = label;
    definition.textContent = value;
    item.append(term, definition);
    list.append(item);
  }
  section.append(heading, list);
  return section;
}

function renderAccountTraining(archive, catalog) {
  const status = byId("account-training-status");
  const groups = byId("account-training-groups");
  groups.hidden = !archive || !catalog;
  byId("training-collect-note").hidden = groups.hidden;
  if (groups.hidden) {
    status.textContent = archive ? "加载图鉴后即可按已修炼厨师统计基修。"
      : "导入档案后按已修炼厨师统计，也可以读取图鉴试算。";
    groups.replaceChildren();
    return;
  }
  const full = archive.fullTraining === true;
  const { technique, all, limits, prices, gathering, sources, trained, mastered } = summarizeBaseTraining(catalog, archive, full);
  status.textContent = `${full ? "全修炼模式" : "按档案修炼"} · 已修炼厨师 ${trained} 位 · 已专精菜谱 ${mastered} 道`;
  groups.replaceChildren(
    trainingRows("采集基修", Object.entries(gatherFields).map(([key, label]) => [`${label}类采集`, `+${gathering[key]}%`])),
    trainingRows("技法", Object.entries(techniqueNames).map(([key, label]) => [label, `+${technique[key]}`])),
    trainingRows("全技法", [["全体厨师", `+${all.all}`], ["男厨师", `+${all.male}`], ["女厨师", `+${all.female}`]]),
    trainingRows("菜谱上限", limits.map((value, index) => [`${index + 1} 星`, `+${value}`])),
    trainingRows("菜谱售价", prices.map((value, index) => [`${index + 1} 星`, `+${value}%`])),
    ...[["上场类修炼", sources.team], ["个人类修炼", sources.personal], ["其他全局修炼", sources.other]].map(([title, entries]) => {
      const details = document.createElement("details");
      const heading = document.createElement("summary");
      heading.textContent = `${title}（${entries.length} 项）`;
      const list = document.createElement("ul");
      for (const [name, desc] of entries) {
        const item = document.createElement("li");
        item.textContent = `${name} · ${desc}`;
        list.append(item);
      }
      details.append(heading, list);
      return details;
    }),
  );
}
