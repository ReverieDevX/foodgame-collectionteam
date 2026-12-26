"use strict";

function allowedCollectionEquipment(equipId, config) {
  const bit = collectionEquipBit(equipId);
  return !config.excludedEquips?.has(equipId) && (!bit || Boolean(collectionUniqueEquipMask(config) & bit));
}

function collectionArchiveEquipment(catalog, record, config) {
  const id = recordId(record?.equip);
  return id && allowedCollectionEquipment(id, config) ? catalog.equips.get(id) || null : null;
}

function preferredCollectionEquipment(catalog, job, config) {
  const defaultEquip = allowedCollectionEquipment(config.defaultEquip, config) && catalog.equips.get(config.defaultEquip);
  if (defaultEquip) return { defaultEquip };
  const fillEquip = job.mode === "veg" && allowedCollectionEquipment(config.fillEquip, config) && catalog.equips.get(config.fillEquip);
  if (fillEquip) return { fillEquip };
  const flavor = job.mode === "condiment" && job.keys.length === 1 ? job.keys[0] : null;
  const flavorEquip = config.equip150 && flavor ? [...catalog.equips.values()].find((equip) => allowedCollectionEquipment(equip.equipId, config) && skillEntries(catalog, equip.skill).some((effect) =>
    collectionStatFields[effect.type] === flavor && effect.condition === "Self" && effect.cal === "Abs"
    && effect.value >= 150 && !effect.conditionType && !effect.tag
  )) : null;
  return { flavorEquip };
}

function configuredCollectionEquipment(catalog, preferred, current) {
  if (!preferred.fillEquip) return preferred.defaultEquip || null;
  const hasYield = skillEntries(catalog, current?.skill).some(({ type, value }) =>
    value > 0 && (type === "Material_Gain" || Object.values(gatheringMaterialEffects).includes(type)));
  return hasYield ? current : preferred.fillEquip;
}

function trialEquipmentChoices(catalog, job, preferred, config) {
  if (preferred.defaultEquip) {
    const unique = uniqueCollectionEquipIds.filter((id) => id !== preferred.defaultEquip.equipId && allowedCollectionEquipment(id, config))
      .map((id) => catalog.equips.get(id)).filter(Boolean);
    return [preferred.defaultEquip, ...unique, ...(collectionEquipBit(preferred.defaultEquip.equipId) ? [null] : [])];
  }
  const categories = new Map([[0, [null]]]);
  for (const equip of catalog.equips.values()) {
    if (!allowedCollectionEquipment(equip.equipId, config)) continue;
    const bit = uniqueCollectionEquip({ equip });
    if (!categories.has(bit)) categories.set(bit, []);
    categories.get(bit).push(equip);
  }
  const choices = [...categories.values()].flatMap((items) => {
    const equivalents = new Map();
    for (const item of items) {
      const key = JSON.stringify(trialEffectsKey(catalog, item, job));
      if (!equivalents.has(key)) equivalents.set(key, item);
    }
    return [...equivalents.values()];
  });
  if (preferred.flavorEquip && !choices.includes(preferred.flavorEquip)) choices.push(preferred.flavorEquip);
  return choices;
}

function trialAssetEffectApplies(effect, job) {
  if (effect.conditionType) return false;
  const stat = collectionStatFields[effect.type];
  if (effect.condition === "Partial") return job.mode !== "condiment" && !effect.tag
    && effect.cal === "Abs" && job.keys.includes(stat);
  if (effect.condition !== "Self") return false;
  if (stat) return job.keys.includes(stat) || (job.mode === "jade" && Object.hasOwn(gatherFields, stat));
  if (effect.type === "Condiment_Gain") return job.mode === "condiment"
    && (!effect.rarity || effect.rarity === condimentStages.indexOf(job.target) + 1);
  return ["Material_Gain", "ChanceAdd", "AmberDiskLevel", "ExploreTime"].includes(effect.type)
    || (job.mode === "veg" && effect.type === gatheringMaterialEffects[job.keys[0]]);
}

// Equal effect lists are interchangeable under the current skill model, including
// equipment amplification, conditional tags and disk-level growth.
function trialEffectsKey(catalog, item, job, growth = 0) {
  return skillEntries(catalog, item?.skill).filter((effect) => trialAssetEffectApplies(effect, job))
    .map(({ type, condition, cal, tag, rarity, chance, value }) =>
      JSON.stringify([type, condition, cal, tag, rarity, chance, value, growth])).sort();
}

function trialTemplates(catalog, job, equips) {
  const parts = [null, ...catalog.ambers.values()].map((item) => ({
    item, effects: trialEffectsKey(catalog, item, job, item?.amplification || 0),
    suit: item?.itemType === 88 ? catalog.amberSuits.get(item.amberSuitId) : null,
  }));
  const cache = new Map();
  // With exclusively flat point skills, increasing target stats (and decreasing
  // off-target jade stats) preserves eligibility and attainable yield for every
  // chef. If future data introduces percentages, fall back to effect equivalence.
  const fields = job.mode === "jade" ? Object.keys(gatherFields) : job.keys;
  const flatStats = [...catalog.skills.values()].every((skill) => (skill.effect || []).every((effect) =>
    !fields.includes(collectionStatFields[effect.type]) || effect.cal !== "Percent"));
  const parsed = new Map();
  function pruneLayouts(layouts) {
    if (!flatStats) return layouts;
    const fronts = new Map();
    for (const layout of layouts) {
      const values = new Array(fields.length * 2).fill(0);
      const special = [];
      const setEffects = [...layout.counts.keys()].flatMap((id) => trialEffectsKey(catalog, catalog.amberSuits.get(id), job)).sort();
      for (const key of layout.effects) {
        if (!parsed.has(key)) parsed.set(key, JSON.parse(key));
        const [type, condition, cal, tag, , , value, growth] = parsed.get(key);
        const index = fields.indexOf(collectionStatFields[type]);
        if (index < 0 || condition !== "Self" || cal !== "Abs" || tag) {
          special.push(key);
          continue;
        }
        const sign = job.keys.includes(fields[index]) ? 1 : -1;
        values[index * 2] += sign * value;
        values[index * 2 + 1] += sign * growth;
      }
      const key = JSON.stringify([layout.counts.size, setEffects, special.sort()]);
      const front = fronts.get(key) || [];
      if (front.some((other) => other.values.every((value, i) => value >= values[i]))) continue;
      fronts.set(key, [...front.filter((other) => !values.every((value, i) => value >= other.values[i])), { values, layout }]);
    }
    return [...fronts.values()].flatMap((front) => front.map(({ layout }) => layout));
  }
  return (disk) => {
    const slots = diskLayout(disk);
    const level = disk?.maxLevel || 1;
    const layoutKey = [level, ...slots].join(",");
    if (cache.has(layoutKey)) return cache.get(layoutKey);
    let layouts = [{ ambers: [], effects: [], counts: new Map() }];
    for (const [index, color] of slots.entries()) {
      const remaining = slots.length - index - 1;
      const choices = new Map();
      for (const part of parts) {
        if (color && part.item && color !== part.item.type) continue;
        const key = JSON.stringify([part.suit?.suitId, part.effects]);
        if (!choices.has(key)) choices.set(key, part);
      }
      const next = new Map();
      for (const layout of layouts) {
        for (const part of choices.values()) {
          const counts = new Map(layout.counts);
          if (part.suit) {
            const id = part.suit.suitId;
            counts.set(id, Math.min(part.suit.requireNum, (counts.get(id) || 0) + 1));
          }
          // An incomplete set that cannot activate in the remaining slots has no effect.
          for (const [id, count] of counts) {
            if (count + remaining < catalog.amberSuits.get(id).requireNum) counts.delete(id);
          }
          const effects = layout.effects.concat(part.effects).sort();
          let sets;
          if (remaining) {
            sets = [...counts].sort(([a], [b]) => a - b);
          } else {
            // Identity no longer matters after the last slot. Keep the number
            // of completed sets (tie-break) and all effects they grant.
            sets = [...counts.keys()].map((id) => trialEffectsKey(catalog, catalog.amberSuits.get(id), job)).sort();
          }
          const key = JSON.stringify([effects, sets]);
          if (!next.has(key)) next.set(key, { ambers: [...layout.ambers, part.item], effects, counts });
        }
      }
      layouts = [...next.values()];
    }
    const variants = pruneLayouts(layouts).flatMap(({ ambers }) => equips.map((equip) => ({ equip, ambers, level })));
    cache.set(layoutKey, variants);
    return variants;
  };
}

function collectionChefOptions(catalog, chef, loadouts, trained, job, allowUnmatched) {
  const fronts = new Map();
  const dominates = (a, b) => a.points >= b.points && a.teamAura >= b.teamAura && a.timeReduction >= b.timeReduction
    && a.suits.length >= b.suits.length && (job.mode === "condiment" ? a.score >= b.score : a.material >= b.material);
  for (const loadout of loadouts) {
    const entry = collectionMetric(catalog, chef, { ...loadout, trained }, job);
    if (!entry.hasRequiredPoints || (!entry.eligible && !allowUnmatched)) continue;
    const key = [entry.eligible, uniqueCollectionEquip(entry), entry.timeReduction > 0, collectionCriticalKey(entry),
      job.stockAware ? entry.equip?.equipId : 0].join("|");
    const frontier = fronts.get(key) || [];
    if (frontier.some((other) => dominates(other, entry))) continue;
    fronts.set(key, [...frontier.filter((other) => !dominates(entry, other)), entry]);
  }
  return [...fronts.values()].flat();
}

function collectionCandidates(catalog, job, source, gear, archive, config = {}) {
  const stockAware = Boolean(config.stockLimits);
  if (stockAware) job = { ...job, stockAware };
  const records = new Map(archiveRecords(archive?.chefs));
  const pinned = new Map((config.pins || []).map((entry) => [entry.chef.chefId, entry]));
  const preferred = stockAware || gear === "none" ? {} : preferredCollectionEquipment(catalog, job, config);
  const jadeGear = config.jadeGear || gear;
  const stockChoices = stockAware ? [null, ...(config.regionalIds ?? [...config.stockLimits.keys()])
    .filter((id) => config.stockLimits.get(id) > 0 && allowedCollectionEquipment(id, config))
    .map((id) => catalog.equips.get(id)).filter((equip) => equip && trialEffectsKey(catalog, equip, job).length)] : null;
  const trialEquips = stockChoices || (gear === "preview" && !preferred.fillEquip ? trialEquipmentChoices(catalog, job, preferred, config) : null);
  const dualTrial = Boolean(trialEquips && jadeGear === "preview" && !preferred.fillEquip);
  const trial = jadeGear === "preview" ? trialTemplates(catalog, job, dualTrial ? trialEquips : [null]) : null;
  const configuredChoices = new Map();
  const previewCache = new Map();
  const groups = [];
  for (const catalogChef of catalog.chefs.values()) {
    const pinnedLoadout = pinned.get(catalogChef.chefId);
    if (pinnedLoadout) {
      const entry = collectionMetric(catalog, pinnedLoadout.chef, pinnedLoadout, job);
      if (entry.hasRequiredPoints) groups.push([entry]);
      continue;
    }
    const record = records.get(catalogChef.chefId);
    if (source === "owned" && recordStatus(record?.got) !== true) continue;
    const chef = source === "owned" ? chefWithGatheringPoints(catalogChef, record?.gatherPoints) : catalogChef;
    const disk = catalog.disks.get(recordId(chef.disk));
    const trained = source === "all" || recordStatus(record?.ult) === true;
    const bare = { equip: null, ambers: [], level: 1 };
    const equipped = record && {
      equip: collectionArchiveEquipment(catalog, record, config),
      ambers: trained ? archiveJades(catalog, record) : [], level: (trained && archiveLevel(record)) || 1,
    };
    const loadouts = [];
    if (dualTrial && trained) {
      const fields = job.mode === "jade" ? Object.keys(gatherFields) : job.keys;
      const relevant = (ids) => skillEntries(catalog, ids).filter((effect) =>
        trialAssetEffectApplies(effect, job) || effect.type === "MutiEquipmentSkill");
      const key = JSON.stringify([diskLayout(disk), disk?.maxLevel, fields.map((field) => chef[field] || 0), chef.chefId === yongzhengChefId,
        chef.tags || [], collectionGlobalEffects(chef, job), relevant(chef.skill), relevant(trained && chef.ultimateSkillList)]);
      if (!previewCache.has(key)) {
        previewCache.set(key, collectionChefOptions(catalog, chef, trial(disk), trained, job, config.allowUnmatched));
      }
      const affinity = collectionAffinity({ chef: catalogChef }, job);
      const candidates = previewCache.get(key).map((entry) => ({ ...entry, chef, trained, affinity }));
      if (!stockAware && !preferred.defaultEquip && source === "owned" && equipped) {
        const entry = collectionMetric(catalog, chef, { ...equipped, trained }, job);
        if (entry.hasRequiredPoints && (entry.eligible || config.allowUnmatched)) candidates.push(entry);
      }
      if (candidates.length) groups.push(candidates);
      continue;
    } else {
      const current = equipped || bare;
      const baseline = configuredCollectionEquipment(catalog, preferred, current.equip);
      if (baseline && !configuredChoices.has(baseline.equipId)) configuredChoices.set(baseline.equipId,
        trialEquipmentChoices(catalog, job, { defaultEquip: baseline }, config));
      const equips = stockChoices || (gear === "none" ? [null] : baseline ? configuredChoices.get(baseline.equipId)
        : gear === "preview" ? trialEquips : current.equip ? [current.equip] : [null, ...(preferred.flavorEquip ? [preferred.flavorEquip] : [])]);
      const jades = !trained ? [bare] : jadeGear === "preview" ? trial(disk) : [jadeGear === "current" ? current : bare];
      for (const jade of jades) for (const item of equips) {
        loadouts.push({ ambers: jade.ambers, level: jade.level, equip: item });
      }
    }
    const candidates = collectionChefOptions(catalog, chef, loadouts, trained, job, config.allowUnmatched);
    if (candidates.length) groups.push(candidates);
  }
  return groups;
}
