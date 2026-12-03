"use strict";

const diskColors = { 0: "万能", 1: "红", 2: "绿", 3: "蓝" };
const gatherFields = { meat: "肉", fish: "鱼", veg: "菜", creation: "面" };
const vegAreas = {
  "牧场": ["meat"], "鸡舍": ["meat"], "猪圈": ["meat"], "菜棚": ["veg"],
  "菜地": ["veg"], "森林": ["veg"], "作坊": ["creation"], "池塘": ["fish"],
};
const gatheringMaterialEffects = { meat: "Material_Meat", fish: "Material_Fish", veg: "Material_Vegetable", creation: "Material_Creation" };
const jadeAreas = {
  "藏心亭": ["meat", "veg"],
  "朝阴山": ["meat", "creation"],
  "北冥城": ["fish", "creation"],
  "清空谷": ["meat", "fish"],
  "还寒洞": ["veg", "creation"],
  "永昼宫": ["fish", "veg"],
};
const jadeAreaTitleTones = {
  "藏心亭": "pink", "朝阴山": "black", "北冥城": "yellow",
  "清空谷": "green", "还寒洞": "blue", "永昼宫": "red",
};
const condimentAreas = {
  "伊尹阁": ["stirfry", ["醋", "蚝油", "苦瓜", "豆瓣", "盐", "味精", "西芹"]],
  "彭铿阁": ["boil", ["酸菜", "红枣", "菊花", "泡椒", "酱油", "罗勒", "卤水"]],
  "庖丁阁": ["knife", ["山楂", "甘草", "杏仁", "芥末", "椒盐", "香茅", "香菜"]],
  "膳祖阁": ["fry", ["乌梅", "蜂蜜", "碱", "花椒", "芝士", "芝麻", "蒜"]],
  "易牙阁": ["bake", ["柠檬", "冰糖", "丁香", "胡椒", "孜然", "紫苏", "香叶"]],
  "樊正阁": ["steam", ["酸角", "红糖", "陈皮", "生姜", "豆豉", "鱼露", "料酒"]],
};
const condimentFlavors = ["Sour", "Sweet", "Bitter", "Spicy", "Salty", "Tasty"];
const condimentStages = [360, 720, 1080];
const condimentTarget = condimentStages.at(-1);
const maxGatheringPoints = 9999;

function collectionChefSources({ origin }) {
  return String(origin || "").split(/<br\s*\/?\s*>|[\r\n、，,；;｜|]+/i).map((source) => source.trim()).filter(Boolean);
}

function isPaidOnlyCollectionChef(chef) {
  const sources = collectionChefSources(chef);
  return sources.length > 0 && sources.every((source) => source === "限时礼包");
}

function collectionChefOriginStyle(chef) {
  const sources = collectionChefSources(chef);
  if (!sources.includes("限时礼包")) return "";
  if (sources.every((source) => source === "限时礼包")) return "gift";
  return sources.some((source) => /池|集市|^(魔幻喵食城|新春潮玩汇)$/.test(source)) ? "obtainable" : "";
}
const uniqueCollectionEquipIds = [841, 1088];
const allCollectionUniqueEquips = (1 << uniqueCollectionEquipIds.length) - 1;
const collectionStatFields = {
  Meat: "meat", Fish: "fish", Vegetable: "veg", Creation: "creation",
  ...Object.fromEntries(condimentFlavors.map((type) => [type, type.toLowerCase()])),
};

function collectionBoardKey(mode, area) {
  return mode + ":" + area;
}

function diskLayout(disk) {
  return Array.isArray(disk?.info) ? [...disk.info, 0] : [];
}

function collectionEquipBit(equipId) {
  const index = uniqueCollectionEquipIds.indexOf(recordId(equipId));
  return index < 0 ? 0 : 1 << index;
}

function collectionUniqueEquipMask(settings) {
  return settings?.uniqueEquipMask ?? (settings?.uniqueEquipment === false ? 0 : allCollectionUniqueEquips);
}

function uniqueCollectionEquip(entry) {
  return collectionEquipBit(entry.equip?.equipId);
}

function skillRecords(catalog, ids) {
  return (Array.isArray(ids) ? ids : [ids]).map((id) => catalog.skills.get(recordId(id))).filter(Boolean);
}

const collectionSkillCache = new WeakMap();
function skillEntries(catalog, ids) {
  return skillRecords(catalog, ids).flatMap((skill) => {
    if (collectionSkillCache.has(skill)) return collectionSkillCache.get(skill);
    // The public data supplies the yield values separately from their probability.
    const probabilities = [...String(skill.desc).matchAll(/(\d+(?:\.\d+)?)%\s*(?:的)?(?:概率|几率)(?=[^\d]*(?:额外获得|素材获得))/g)]
      .map(([_, value]) => Number(value));
    let materialIndex = 0;
    const entries = (skill.effect || []).map((effect) => ({
      ...effect,
      chance: effect.type === "Material_Gain" ? probabilities[materialIndex++] ?? null : null,
    }));
    collectionSkillCache.set(skill, entries);
    return entries;
  });
}

function equippedSuits(catalog, ambers) {
  const counts = new Map();
  for (const amber of ambers) {
    if (amber?.itemType !== 88 || !amber.amberSuitId) continue;
    counts.set(amber.amberSuitId, (counts.get(amber.amberSuitId) || 0) + 1);
  }
  return [...counts].flatMap(([id, count]) => {
    const suit = catalog.amberSuits.get(id);
    return suit && count >= suit.requireNum ? [suit] : [];
  });
}

function archiveLevel(record) {
  return recordId(record?.dlv ?? record?.diskLevel);
}

function archiveJades(catalog, record) {
  return (Array.isArray(record?.ambers) ? record.ambers : []).map((value) => catalog.ambers.get(recordId(value)));
}

function chefWithGatheringPoints(chef, points) {
  if (!points) return chef;
  const overrides = Object.entries(gatherFields).filter(([field]) => Number.isInteger(points[field])
    && points[field] >= 0 && points[field] <= maxGatheringPoints).map(([field]) => [field, points[field]]);
  return overrides.length ? { ...chef, ...Object.fromEntries(overrides) } : chef;
}

function jadeDescription(catalog, amber, level) {
  const skill = skillRecords(catalog, amber.skill);
  const base = skill[0]?.effect?.[0]?.value;
  if (Number.isFinite(base) && amber.desc?.includes("_")) {
    const adjusted = base + (level - 1) * (amber.amplification || 0);
    return plainDescription(amber.desc.replaceAll("_", String(Number(adjusted.toFixed(4)))));
  }
  return plainDescription(amber.desc) || skill.map(({ desc }) => plainDescription(desc)).filter(Boolean).join(" · ");
}

function baseLoadoutEffects(catalog, chef, loadout, suits = equippedSuits(catalog, loadout.ambers)) {
  const innate = skillEntries(catalog, chef.skill);
  const learned = loadout.trained ? skillEntries(catalog, (Array.isArray(chef.ultimateSkillList)
    ? chef.ultimateSkillList : [chef.ultimateSkillList]).filter((id) => id !== 1230)) : [];
  const appliesToSelf = (effect) => effect.condition === "Self" && isSimpleEffect(effect, chef);
  const boosts = learned.filter((effect) => effect.type === "MutiEquipmentSkill" && appliesToSelf(effect));
  const equipmentEffects = skillEntries(catalog, loadout.equip?.skill).map((effect) => ({
    ...effect, value: applyStatEffects(effect.value, boosts), fromEquipment: true,
  }));
  return [...innate, ...learned, ...equipmentEffects, ...suits.flatMap((suit) => skillEntries(catalog, suit.skill))];
}

function effectiveDiskLevel(chef, level, effects) {
  const bonusLevel = effects
    .filter((effect) => effect.type === "AmberDiskLevel" && effect.condition === "Self" && isSimpleEffect(effect, chef))
    .reduce((total, effect) => total + effect.value, 0);
  return Math.max(1, level + bonusLevel);
}

function effectsForLoadout(catalog, chef, loadout, suits) {
  const effects = baseLoadoutEffects(catalog, chef, loadout, suits);
  const diskLevel = effectiveDiskLevel(chef, loadout.level, effects);
  for (const amber of loadout.ambers) {
    if (!amber) continue;
    for (const effect of skillEntries(catalog, amber.skill)) {
      effects.push({ ...effect, value: effect.value + (diskLevel - 1) * (amber.amplification || 0) });
    }
  }
  return effects;
}

function isSimpleEffect(effect, chef) {
  return !effect.conditionType && (!effect.tag || (chef.tags || []).includes(effect.tag));
}

function applyStatEffects(value, effects) {
  let flat = 0;
  let percent = 0;
  for (const effect of effects) {
    if (effect.cal === "Abs") flat += effect.value;
    if (effect.cal === "Percent") percent += effect.value;
  }
  return (Number(value || 0) + flat) * (1 + percent / 100);
}

function materialScore(effects, job) {
  const boost = effects.filter(({ type }) => type === "ChanceAdd").reduce((sum, effect) => sum + effect.value, 0);
  let material = 0;
  let condiment = 0;
  const chefCritical = { chance: 0, gain: 0, terms: [] };
  const equipmentCritical = { chance: 0, gain: 0, terms: [] };
  const rarity = condimentStages.indexOf(job.target) + 1;
  for (const effect of effects) {
    if (effect.type === "Condiment_Gain" && job.mode === "condiment" && (!effect.rarity || effect.rarity === rarity)) {
      condiment += effect.value;
    }
    const targetedFood = job.mode === "veg" && effect.type === gatheringMaterialEffects[job.keys?.[0]];
    if (effect.type !== "Material_Gain" && !targetedFood) continue;
    if (effect.chance == null) {
      material += effect.value;
      continue;
    }
    const group = effect.fromEquipment ? equipmentCritical : chefCritical;
    const chance = Math.min(100, Math.max(0, effect.chance + boost));
    group.chance += effect.chance;
    group.gain += effect.value * chance / 100;
    if (chance > 0) group.terms.push({ chance, value: effect.value });
  }
  const { gain: critical, terms: criticalTerms } = equipmentCritical.chance > chefCritical.chance
    ? equipmentCritical : chefCritical;
  return { material, critical, criticalTerms, condiment, score: material + critical + condiment };
}

function collectionJob(mode, area, itemIndex, target, people, map, harvest = {}, materialName = "") {
  const { season, ...bonuses } = harvest;
  if (mode !== "condiment") {
    const keys = mode === "jade" ? jadeAreas[area] : vegAreas[area];
    const material = map?.materials.find(({ name }) => name === materialName);
    return { ...bonuses, ...(mode === "veg" ? { season } : {}), mode, area, keys, target: Math.max(target, material?.skill ?? 0), people, map,
      material: material?.name ?? "", label: keys.map((key) => gatherFields[key]).join("＋") };
  }
  const [technique, items] = condimentAreas[area];
  const flavor = condimentFlavors[itemIndex];
  const keys = flavor ? [flavor.toLowerCase()] : condimentFlavors.map((key) => key.toLowerCase());
  return {
    ...bonuses, mode, area, keys, technique, item: items[itemIndex], target, people,
    label: flavor ? flavorNames[flavor] + "味" : "最高口味",
  };
}

function pointsFor(stats, job) {
  const values = job.keys.map((key) => stats[key] || 0);
  return job.mode === "condiment" ? Math.max(...values) : values.reduce((sum, value) => sum + value, 0);
}

function collectionGlobalEffects(chef, job) {
  const identities = [chef.chefId, chef.baseChefId].map(recordId);
  return (job.trainingEffects || []).filter(({ ids, tag }) => ids.length
    ? ids.some((id) => identities.includes(id)) : !tag || chef.tags?.includes(tag))
    .map(({ type, value, cal }) => ({ type, value, cal, condition: "Self" }));
}

function collectionMetricsForEffects(chef, effects, job) {
  const personal = effects.filter((effect) => effect.condition === "Self" && isSimpleEffect(effect, chef));
  const fields = job.mode === "jade" ? Object.keys(gatherFields) : job.keys;
  const stats = Object.fromEntries(fields.map((key) => [
    key, Math.ceil(applyStatEffects(chef[key], personal.filter((effect) => collectionStatFields[effect.type] === key)) - 1e-8),
  ]));
  const points = pointsFor(stats, job);
  const bestGather = Object.keys(gatherFields).sort((left, right) => (stats[right] || 0) - (stats[left] || 0)).slice(0, 2);
  const timeEffect = personal.filter(({ type, cal, value }) => type === "ExploreTime" && cal === "Percent" && value < 0);
  const eligible = (job.mode === "condiment" || !timeEffect.length || points > 0)
    && (job.mode !== "jade" || (points > 0 && job.keys.every((key) => bestGather.includes(key))));
  const timeReduction = job.mode !== "condiment" && points > 0 ? timeEffect.reduce((sum, effect) => sum - effect.value, 0) : 0;
  // The reference applies participating chefs' unconditioned gathering auras to every team member.
  const teamAura = job.mode !== "condiment" ? effects.filter((effect) =>
    effect.condition === "Partial" && !effect.conditionType && !effect.tag && effect.cal === "Abs"
      && job.keys.includes(collectionStatFields[effect.type])
  ).reduce((sum, effect) => sum + effect.value, 0) : 0;
  return { stats, points, teamAura, timeReduction, timeNeedsPoints: Boolean(timeEffect.length && job.mode !== "condiment"), eligible, ...materialScore(personal, job) };
}

function collectionMetric(catalog, chef, loadout, job) {
  if (!loadout.trained && loadout.ambers.length) loadout = { ...loadout, ambers: [], level: 1 };
  const suits = equippedSuits(catalog, loadout.ambers);
  const effects = effectsForLoadout(catalog, chef, loadout, suits);
  if (job.trainingEffects?.length) effects.push(...collectionGlobalEffects(chef, job));
  return { ...loadout, chef, suits, ...collectionMetricsForEffects(chef, effects, job) };
}

function collectionSuitDelta(catalog, entry, job) {
  const baseline = collectionMetricsForEffects(entry.chef, [...effectsForLoadout(catalog, entry.chef, entry, []), ...collectionGlobalEffects(entry.chef, job)], job);
  return {
    points: entry.points - baseline.points,
    material: entry.material - baseline.material,
    critical: entry.critical - baseline.critical,
    condiment: entry.condiment - baseline.condiment,
  };
}

function collectionBonuses(team, baseTraining = 0) {
  let material = baseTraining;
  let score = baseTraining;
  const criticalTerms = [];
  for (const entry of team) {
    material += entry.material;
    score += entry.score;
    criticalTerms.push(...entry.criticalTerms);
  }
  return { material, score, criticalTerms, timeReduction: team.reduce((sum, entry) => sum + (entry.timeReduction || 0), 0) };
}

function summarizeCollectionTeam(catalog, loadouts, job) {
  let team = loadouts.map((entry) => collectionMetric(catalog, entry.chef, entry, job));
  const aura = team.reduce((total, entry) => total + entry.teamAura, 0);
  const points = team.reduce((total, entry) => total + entry.points + aura, 0);
  const stages = job.mode === "jade" ? jadeStages : job.mode === "veg"
    ? (job.map?.materials || []).map((item) => item.skill) : condimentStages;
  const stage = Math.max(0, ...stages.filter((value) => points >= value));
  const activeJob = job.mode === "condiment" ? { ...job, target: job.target ? Math.min(job.target, stage) : stage } : job;
  if (activeJob.target !== job.target) {
    team = team.map((entry) => collectionMetric(catalog, entry.chef, entry, activeJob));
  }
  const baseTraining = job.baseTrainingBonus || 0;
  const bonuses = collectionBonuses(team, baseTraining);
  const forecast = collectionForecast(job, points, team.length, bonuses);
  return { team, points, aura, stage, activeJob, bonuses, baseTraining, yield: forecast,
    goalRate: collectionGoalRate(job, forecast, bonuses.score) };
}
