"use strict";

const jadeStages = [...new Set(Object.values(harvestData.jade).flatMap(({ stages }) => stages.map(([points]) => points)))].sort((a, b) => a - b);
const defaultHarvestLevel = 5;
const harvestSeasonDays = 7;
const harvestSeasonCycleDays = 4 * harvestSeasonDays;

function jadeYieldAt(area, points, level = defaultHarvestLevel, elapsed) {
  const map = harvestData.jade[area];
  const index = map?.stages.findLastIndex(([threshold]) => threshold <= points) ?? -1;
  if (index < 0 || !map.time[level - 1]) return null;
  const [stage, cycle] = map.stages[index];
  const next = map.stages[index + 1];
  const seconds = Math.min(elapsed ?? map.time[level - 1], map.time[level - 1]);
  const average = Math.floor(seconds / cycle);
  const interpolatedCycle = stage === points ? cycle : next
    ? cycle + (next[1] - cycle) * (points - stage) / (next[0] - stage) : null;
  const hours = seconds / 3600;
  return { name: map.name, stage, cycle, hours, average, displayed: average, timed: true,
    cases: [{ progress: seconds / cycle, days: harvestSeasonCycleDays, unitSeconds: cycle, offset: 0 }], min: average, max: average,
    hourly: hours ? average / hours : 0, theoreticalHourly: 3600 / cycle,
    interpolated: interpolatedCycle ? Math.floor(seconds / interpolatedCycle) : null };
}

function vegYieldAt(map, points, people, season = false, level = defaultHarvestLevel, timeReduction = 0, elapsed) {
  if (map?.cooldown) {
    const slot = level - 1;
    const seconds = Math.min(elapsed ?? map.time[slot], map.time[slot]);
    const hours = seconds / 3600;
    if (seconds < 0 || !Number.isFinite(seconds)) return null;
    const materials = map.materials.filter(({ skill, unlock }) => points >= skill && level >= unlock)
      .map(({ name, cycle, seasons }) => {
        const offsets = seasons[slot];
        const scenarios = season === true ? offsets : [offsets[season - 1] || 0];
        const cases = scenarios.map((offset, index) => {
          const unitSeconds = collectionHours(cycle[slot] - offset, timeReduction);
          return { season: season === true ? index + 1 : (season || 0), offset, unitSeconds, progress: seconds / unitSeconds,
            days: season === true ? harvestSeasonDays : harvestSeasonCycleDays };
        });
        return { name, cycle: cycle[slot], displayed: Math.floor(seconds / cycle[slot]), cases };
      });
    return materials.length ? { hours, materials, timed: true, cooldown: map.cooldown[slot] } : null;
  }
  const slot = people - 1;
  const hours = (map?.time?.[slot] || 0) / 3600;
  if (!hours) return null;
  const materials = (map.materials || []).filter((item) => points >= item.skill && item.quantity?.[slot]).map((item) => {
    const [min, max] = item.quantity[slot];
    const seasonBonus = season ? Number(item.season?.[slot]) || 0 : 0;
    return { name: item.name, min, max, seasonBonus };
  });
  return materials.length ? { hours, materials } : null;
}

function collectionYieldAt(job, points, people, timeReduction = 0) {
  if (!people) return null;
  if (job.mode === "veg") return vegYieldAt(job.map, points, people, job.season, job.level, timeReduction, job.elapsed);
  return job.mode === "jade" ? jadeYieldAt(job.area, points, job.level, job.elapsed) : null;
}

function timedHarvestQuantity(progress, bonus, monthly, yongzhengBonus = 0) {
  return harvestSettlement(progress, bonus, monthly, yongzhengBonus).quantity;
}

function harvestSettlement(progress, bonus, monthly, yongzhengBonus = 0) {
  const amount = harvestSkillAmount(progress, bonus);
  const afterSkill = Math.floor(amount + Number.EPSILON * amount);
  const afterYongzheng = Math.floor(afterSkill * (100 + yongzhengBonus) / 100);
  const quantity = Math.floor(harvestMonthlyAmount(afterYongzheng, monthly));
  return { afterSkill, afterYongzheng, quantity };
}

function timedHarvestScenarios(item, bonuses, monthly, outcomes) {
  return item.cases.flatMap((season) => outcomes.map(({ bonus: critical, probability }) => ({
    ...season, critical, probability,
    ...harvestSettlement(season.progress, (bonuses.material || 0) + critical, monthly, bonuses.yongzhengBonus),
  })));
}

function timedHarvestAverage(scenarios) {
  return scenarios.reduce((total, { days, probability, quantity }) =>
    total + days / harvestSeasonCycleDays * probability * quantity, 0);
}

function condimentForecast(area, stats, bonuses, { elapsed, monthly, poolMode = "highest", drawsPerCycle = 1 } = {}) {
  const map = harvestData.condiments[area];
  const seconds = Math.min(elapsed ?? map.time, map.time);
  const cycles = Math.floor(seconds / map.cycle);
  const progress = seconds / map.cycle * drawsPerCycle;
  const outcomes = harvestCriticalOutcomes(bonuses.criticalTerms || []);
  const pool = { cases: [{ progress, days: harvestSeasonCycleDays }] };
  const draws = timedHarvestAverage(timedHarvestScenarios(pool, bonuses, monthly, outcomes));
  const technique = stats[map.technique] || 0;
  const stages = Object.fromEntries(Object.entries(map.flavors).map(([flavor, thresholds]) =>
    [flavor, thresholds.findLast((threshold) => threshold <= (stats[flavor] || 0)) ?? 0]));
  const items = new Map();
  let weight = 0;
  for (const [id, name, rarity, rawWeight, techniqueMin, flavor, flavorMin] of map.drops) {
    if (technique < techniqueMin || (flavor && (poolMode === "cumulative"
      ? (stats[flavor] || 0) < flavorMin : stages[flavor] !== flavorMin))) continue;
    if (!items.has(id)) items.set(id, { id, name, rarity, weight: 0 });
    items.get(id).weight += rawWeight;
    weight += rawWeight;
  }
  const hours = seconds / 3600;
  const materials = [...items.values()].map((item) => {
    const probability = weight ? item.weight / weight : 0;
    const bonus = (bonuses.condimentGeneral || 0) + (bonuses.condimentByRarity?.[item.rarity] || 0);
    const scenarios = timedHarvestScenarios(pool, { ...bonuses, material: (bonuses.material || 0) + bonus }, monthly, outcomes);
    const average = probability * timedHarvestAverage(scenarios);
    return { ...item, scenarios, probability, average, hourly: hours ? average / hours : 0 };
  });
  const average = materials.reduce((total, item) => total + item.average, 0);
  return { hours, average, hourly: hours ? average / hours : 0, cycles, displayed: cycles * drawsPerCycle, draws, weight, materials, stages, technique,
    techniqueStage: map.techniqueStages.findLast((threshold) => threshold <= technique) ?? 0 };
}

function harvestSkillAmount(base, bonus) {
  return Math.max(0, base * (100 + bonus) / 100);
}

function harvestSkillQuantity(base, bonus) {
  return Math.ceil(harvestSkillAmount(base, bonus) - 1e-9);
}

function harvestMonthlyAmount(quantity, monthly) {
  return monthly ? quantity * 11 / 10 : quantity;
}

function harvestMonthlyQuantity(quantity, monthly) {
  return monthly ? Math.ceil(harvestMonthlyAmount(quantity, monthly)) : quantity;
}

function roundedHarvestQuantity(base, bonus, monthly) {
  return harvestMonthlyQuantity(harvestSkillQuantity(base, bonus), monthly);
}

function harvestRangeAverage({ min, max }, bonus, monthly) {
  return (roundedHarvestQuantity(min, bonus, monthly) + roundedHarvestQuantity(max, bonus, monthly)) / 2;
}

function harvestCriticalStep(outcomes, chance, value) {
  const hit = chance / 100;
  const next = new Map();
  for (const { bonus, probability } of outcomes) {
    if (hit < 1) next.set(bonus, (next.get(bonus) || 0) + probability * (1 - hit));
    const triggered = Number((bonus + value).toFixed(10));
    next.set(triggered, (next.get(triggered) || 0) + probability * hit);
  }
  return [...next].map(([bonus, probability]) => ({ bonus, probability }));
}

function harvestCriticalSignature(terms) {
  return terms.filter(({ chance, value }) => chance > 0 && value !== 0)
    .map(({ chance, value }) => `${chance}:${value}`).sort().join(",");
}

function harvestCriticalOutcomes(terms) {
  return harvestCriticalOutcomesForKey(harvestCriticalSignature(terms), new Map());
}

function harvestCriticalOutcomesForKey(key, cache) {
  if (!key) return [{ bonus: 0, probability: 1 }];
  if (cache.has(key)) return cache.get(key);
  const separator = key.lastIndexOf(",");
  const [chance, value] = key.slice(separator + 1).split(":").map(Number);
  const prior = harvestCriticalOutcomesForKey(separator < 0 ? "" : key.slice(0, separator), cache);
  const outcomes = harvestCriticalStep(prior, chance, value);
  if (cache.size >= 24000) cache.delete(cache.keys().next().value);
  cache.set(key, outcomes);
  return outcomes;
}

function harvestSeasonOutcomes({ min, max, seasonBonus }) {
  if (!seasonBonus) return [{ min, max, addition: 0, days: harvestSeasonCycleDays }];
  return [
    { min, max, addition: 0, days: harvestSeasonCycleDays - harvestSeasonDays },
    { min: min + seasonBonus, max: max + seasonBonus, addition: seasonBonus, days: harvestSeasonDays },
  ];
}

function expectedHarvestInSeason(range, fixedBonus, monthly, outcomes) {
  return outcomes.reduce((total, { bonus, probability }) =>
    total + probability * harvestRangeAverage(range, fixedBonus + bonus, monthly), 0);
}

function expectedHarvestAverage(range, fixedBonus, monthly, outcomes) {
  if (!range.seasonBonus) return expectedHarvestInSeason(range, fixedBonus, monthly, outcomes);
  return harvestSeasonOutcomes(range).reduce((total, season) =>
    total + season.days / harvestSeasonCycleDays * expectedHarvestInSeason(season, fixedBonus, monthly, outcomes), 0);
}

function harvestRateEnvelope(job, count) {

  const training = job.baseTrainingBonus || 0;
  const rates = new Map();
  const limit = job.mode === "jade" ? jadeStages.at(-1) : Math.max(0, ...(job.map?.materials || []).map((item) => item.skill));
  return (points, mean, timeReduction = 0, yongzhengBonus = 0) => {
    const stagePoints = Math.min(points, limit);
    if (!rates.has(stagePoints)) {
      const base = collectionYieldAt(job, stagePoints, count);
      const materials = base?.materials ? base.materials.filter(({ name }) => !job.material || name === job.material) : base ? [base] : [];
      let amount = 0, unclamped = true;
      for (const range of materials) {
        if (range.cases) {
          amount += range.cases.reduce((total, item) => total + item.progress * item.days / harvestSeasonCycleDays, 0);
          continue;
        }
        for (const season of harvestSeasonOutcomes(range)) {
          unclamped &&= season.min >= 0 && season.max >= 0;
          amount += (season.min + season.max) / 2 * season.days / harvestSeasonCycleDays;
        }
      }
      const monthly = job.monthly ? 1.1 : 1;
      const slope = base?.hours ? amount * monthly / base.hours : 0;
      // Each rounding-up step adds at most one unit per material and trip.
      const rounding = base?.hours && !base.timed ? materials.length * (job.monthly ? 2.1 : 1) / base.hours : 0;
      rates.set(stagePoints, { slope, rounding, unclamped });
    }
    const { slope, rounding, unclamped } = rates.get(stagePoints);
    const rate = (slope * (1 + (training + mean) / 100) * (1 + yongzhengBonus / 100) + rounding)
      / collectionHours(1, timeReduction);
    return unclamped ? rate + 1e-8 * Math.max(1, rate) : Infinity;
  };
}

function collectionYieldPeriods(hourly) {
  return [hourly, hourly * 24, hourly * 24 * 35];
}

function collectionHours(baseHours, timeReduction = 0) {
  return baseHours * Math.max(0.01, 1 - timeReduction / 100);
}

function collectionRate(job, points, people, bonuses, knownOutcomes) {
  if (job.mode === "condiment") {
    const map = harvestData.condiments[job.area];
    const seconds = Math.min(job.elapsed ?? map.time, map.time);
    const progress = seconds / map.cycle * (job.drawsPerCycle ?? 1);
    const outcomes = knownOutcomes ?? harvestCriticalOutcomes(bonuses.criticalTerms || []);
    const fixed = (bonuses.material || 0) + (bonuses.condiment || 0);
    return outcomes.reduce((sum, { probability, bonus }) => sum + probability *
      timedHarvestQuantity(progress, fixed + bonus, job.monthly, bonuses.yongzhengBonus), 0);
  }
  if (job.bonusObjective) return bonuses.score;
  const base = collectionYieldAt(job, points, people, bonuses.timeReduction);
  if (!base?.hours) return 0;

  const outcomes = knownOutcomes ?? harvestCriticalOutcomes(bonuses.criticalTerms || []);
  const items = !base.materials ? [base] : job.material ? base.materials.filter(({ name }) => name === job.material) : base.materials;
  if (base.timed) return items.reduce((total, item) =>
    total + timedHarvestAverage(timedHarvestScenarios(item, bonuses, job.monthly, outcomes)), 0) / base.hours;
  return items.reduce((total, item) =>
    total + expectedHarvestAverage(item, bonuses.material, job.monthly, outcomes), 0) / collectionHours(base.hours, bonuses.timeReduction);
}

function priorityHarvestCalculation(job, points, people, bonuses) {
  if (!job.material) return null;
  const collection = collectionYieldAt(job, points, people, bonuses.timeReduction);
  const item = collection?.materials?.find(({ name }) => name === job.material);
  if (!item) return null;
  const outcomes = harvestCriticalOutcomes(bonuses.criticalTerms).sort((left, right) => left.bonus - right.bonus);
  if (collection.timed) {
    const scenarios = timedHarvestScenarios(item, bonuses, job.monthly, outcomes);
    return { timed: true, cycle: item.cycle, hours: collection.hours, scenarios, average: timedHarvestAverage(scenarios) };
  }
  const seasons = harvestSeasonOutcomes(item).map((season) => {
    const afterSeason = [season.min, season.max];
    const scenarios = outcomes.map(({ bonus, probability }) => {
      const totalBonus = bonuses.material + bonus;
      const beforeSkillRounding = afterSeason.map((quantity) => harvestSkillAmount(quantity, totalBonus));
      const afterSkill = afterSeason.map((quantity) => harvestSkillQuantity(quantity, totalBonus));
      const beforeMonthlyRounding = afterSkill.map((quantity) => harvestMonthlyAmount(quantity, job.monthly));
      const final = afterSkill.map((quantity) => harvestMonthlyQuantity(quantity, job.monthly));
      return { bonus, probability, totalBonus, beforeSkillRounding, afterSkill, beforeMonthlyRounding, final,
        average: (final[0] + final[1]) / 2 };
    });
    return { addition: season.addition, days: season.days, afterSeason, scenarios,
      average: expectedHarvestInSeason(season, bonuses.material, job.monthly, outcomes) };
  });
  return { base: [item.min, item.max], seasons,
    average: expectedHarvestAverage(item, bonuses.material, job.monthly, outcomes) };
}

function collectionGoalRate(job, forecast, bonus) {
  if (job.mode === "condiment" || job.bonusObjective) return bonus;
  if (job.material) return forecast?.materials.find(({ name }) => name === job.material)?.hourly ?? 0;
  return forecast?.hourly ?? 0;
}

function collectionForecast(job, points, people, bonuses) {
  if (job.mode === "condiment") return people ? condimentForecast(job.area, bonuses.stats || {}, bonuses, job) : null;
  const base = collectionYieldAt(job, points, people, bonuses.timeReduction);
  if (!base) return null;
  if (job.mode === "jade") {
    const scenarios = timedHarvestScenarios(base, bonuses, job.monthly, harvestCriticalOutcomes(bonuses.criticalTerms || []));
    const average = timedHarvestAverage(scenarios);
    const quantities = scenarios.map(({ quantity }) => quantity);
    return { ...base, scenarios, average, hourly: base.hours ? average / base.hours : 0,
      minimum: Math.min(...quantities), maximum: Math.max(...quantities) };
  }
  const outcomes = harvestCriticalOutcomes(bonuses.criticalTerms || []);
  if (base.timed) {
    const materials = base.materials.map((item) => {
      const scenarios = timedHarvestScenarios(item, bonuses, job.monthly, outcomes);
      const quantities = scenarios.map(({ quantity }) => quantity);
      const average = timedHarvestAverage(scenarios);
      return { name: item.name, cycle: item.cycle, displayed: item.displayed, scenarios, minimum: Math.min(...quantities), maximum: Math.max(...quantities),
        average, hourly: base.hours ? average / base.hours : 0 };
    });
    // Match each material to the same season index and team proc outcome in the total range.
    const totals = base.materials[0].cases.flatMap((_, index) => outcomes.map(({ bonus }) =>
      base.materials.reduce((total, item) => total +
        timedHarvestQuantity(item.cases[index].progress, bonuses.material + bonus, job.monthly, bonuses.yongzhengBonus), 0)));
    const average = materials.reduce((total, item) => total + item.average, 0);
    return { hours: base.hours, displayed: materials.reduce((sum, item) => sum + item.displayed, 0), average, hourly: base.hours ? average / base.hours : 0,
      minimum: Math.min(...totals), maximum: Math.max(...totals), cooldown: base.cooldown, materials };
  }
  const minBonus = bonuses.material + Math.min(...outcomes.map(({ bonus }) => bonus));
  const maxBonus = bonuses.material + Math.max(...outcomes.map(({ bonus }) => bonus));
  const predict = (item) => {
    const average = expectedHarvestAverage(item, bonuses.material, job.monthly, outcomes);
    return {
      name: item.name, seasonBonus: item.seasonBonus || 0,
      minimum: roundedHarvestQuantity(item.min + Math.min(0, item.seasonBonus || 0), minBonus, job.monthly),
      maximum: roundedHarvestQuantity(item.max + Math.max(0, item.seasonBonus || 0), maxBonus, job.monthly),
      average, hourly: average / collectionHours(base.hours, bonuses.timeReduction),
    };
  };
  if (!base.materials) return predict(base);
  const materials = base.materials.map(predict);
  const totals = { minimum: 0, maximum: 0, average: 0, seasonBonus: 0 };
  const fields = Object.keys(totals);
  for (const item of materials) {
    for (const key of fields) totals[key] += item[key];
  }
  return { ...totals, hourly: totals.average / collectionHours(base.hours, bonuses.timeReduction), materials };
}
