"use strict";

const jadeYieldRanges = [
  [2, 5], [6, 11], [11, 16], [17, 22], [23, 28], [29, 35], [35, 42], [42, 48], [49, 55],
  [55, 60], [60, 64], [64, 70], [70, 75], [75, 81], [81, 87], [87, 92], [92, 97], [97, 102],
  [102, 106], [106, 111], [111, 116], [116, 121], [121, 125], [125, 130], [130, 134], [134, 139], [139, 144],
];
const jadeStages = jadeYieldRanges.map((_, index) => (index + 1) * 15);
const harvestSeasonDays = 7;
const harvestSeasonCycleDays = 4 * harvestSeasonDays;

function jadeYieldAt(points, people) {
  const range = jadeYieldRanges[Math.min(jadeYieldRanges.length, Math.floor(points / 15)) - 1];
  if (!range || people < 1 || people > 5) return null;
  const [min, max] = range;
  const average = (min + max) / 2;
  const hours = people * 2;
  return { min, max, average, hours, hourly: average / hours };
}

function vegYieldAt(map, points, people, season = false) {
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

function collectionYieldAt(job, points, people) {
  if (job.mode === "veg") return vegYieldAt(job.map, points, people, job.season);
  return job.mode === "jade" ? jadeYieldAt(points, people) : null;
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
  return (points, mean, timeReduction = 0) => {
    const stagePoints = Math.min(points, limit);
    if (!rates.has(stagePoints)) {
      const base = collectionYieldAt(job, stagePoints, count);
      const materials = base?.materials ? base.materials.filter(({ name }) => !job.material || name === job.material) : base ? [base] : [];
      let amount = 0, unclamped = true;
      for (const range of materials) {
        for (const season of harvestSeasonOutcomes(range)) {
          unclamped &&= season.min >= 0 && season.max >= 0;
          amount += (season.min + season.max) / 2 * season.days / harvestSeasonCycleDays;
        }
      }
      const monthly = job.monthly ? 1.1 : 1;
      const slope = base ? amount * monthly / base.hours : 0;
      // Each rounding-up step adds at most one unit per material and trip.
      const rounding = base ? materials.length * (job.monthly ? 2.1 : 1) / base.hours : 0;
      rates.set(stagePoints, { slope, rounding, unclamped });
    }
    const { slope, rounding, unclamped } = rates.get(stagePoints);
    const rate = (slope * (1 + (training + mean) / 100) + rounding) / collectionHours(1, timeReduction);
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
  if (job.mode === "condiment" || job.bonusObjective) return bonuses.score;
  const base = collectionYieldAt(job, points, people);
  if (!base) return 0;
  const outcomes = knownOutcomes ?? harvestCriticalOutcomes(bonuses.criticalTerms);
  const items = !base.materials ? [base] : job.material ? base.materials.filter(({ name }) => name === job.material) : base.materials;
  return items.reduce((total, item) =>
    total + expectedHarvestAverage(item, bonuses.material, job.monthly, outcomes), 0) / collectionHours(base.hours, bonuses.timeReduction);
}

function priorityHarvestCalculation(job, points, people, bonuses) {
  if (!job.material) return null;
  const collection = collectionYieldAt(job, points, people);
  const item = collection?.materials?.find(({ name }) => name === job.material);
  if (!item) return null;
  const outcomes = harvestCriticalOutcomes(bonuses.criticalTerms).sort((left, right) => left.bonus - right.bonus);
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
  const base = collectionYieldAt(job, points, people);
  if (!base) return null;
  const outcomes = harvestCriticalOutcomes(bonuses.criticalTerms);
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
