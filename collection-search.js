"use strict";

const collectionCriticalKeys = new WeakMap();

function collectionCriticalKey(entry) {
  if (!collectionCriticalKeys.has(entry)) {
    collectionCriticalKeys.set(entry, harvestCriticalSignature(entry.criticalTerms));
  }
  return collectionCriticalKeys.get(entry);
}

function collectionCandidateRate(job, people, others = []) {
  if (job.mode === "condiment" || job.bonusObjective) {
    const fixedScore = others.reduce((total, entry) => total + entry.score, job.baseTrainingBonus || 0);
    return (entry) => fixedScore + entry.score;
  }
  const cache = new Map();
  return (entry, points) => {
    const key = `${points}|${entry.material}|${entry.timeReduction || 0}|${collectionCriticalKey(entry)}`;
    if (!cache.has(key)) {
      cache.set(key, collectionRate(job, points, people, collectionBonuses([...others, entry], job.baseTrainingBonus)));
    }
    return cache.get(key);
  };
}

// If k distinct optional chefs can replace an option on a k-person team, at
// least one of them is free. Rebuild this filter after every regional ban.
function teamSizeOptions(groups, count, required, harvest, pointLimit = Infinity) {
  const categories = new Map();
  const retained = new Map(groups.map((group) => [group[0].chef.chefId, []]));
  for (const group of groups) {
    for (const entry of group) {
      const id = entry.chef.chefId;
      const option = { entry, id, points: entry.points + count * entry.teamAura, unique: uniqueCollectionEquip(entry),
        time: harvest ? entry.timeReduction || 0 : 0, critical: harvest ? collectionCriticalKey(entry) : "", suits: entry.suits.length,
        gain: harvest ? entry.material : entry.score };
      if (required.has(id)) {
        retained.get(id).push(option);
        continue;
      }
      // Couple matched independent procs with the same uniform draw. Higher
      // chances and gains then dominate in every outcome, including rounding.
      option.procs = harvest ? entry.criticalTerms.filter(({ value }) => value !== 0)
        .slice().sort((a, b) => b.chance - a.chance || b.value - a.value) : [];
      const negative = option.procs.some(({ value }) => value < 0);
      const key = [option.unique, option.time, negative ? option.critical : ""].join("|");
      if (!categories.has(key)) categories.set(key, []);
      categories.get(key).push(option);
    }
  }
  for (const category of categories.values()) {
    // At the final usable stage, extra points cannot unlock any more yield.
    category.sort((a, b) => Math.min(b.points, pointLimit) - Math.min(a.points, pointLimit) || b.gain - a.gain
      || b.suits - a.suits || b.procs.length - a.procs.length || b.points - a.points || a.id - b.id);
    const frontier = [];
    for (const option of category) {
      const alternatives = new Set();
      let interchangeable = false;
      for (const other of frontier) {
        if (other.gain < option.gain || (count === 1 && other.suits < option.suits)) continue;
        if (other.critical === option.critical || (other.procs.length >= option.procs.length &&
          option.procs.every(({ chance, value }, i) => other.procs[i].chance >= chance && other.procs[i].value >= value))) {
          if (other.id === option.id) { interchangeable = true; break; }
          alternatives.add(other.id);
        }
        if (alternatives.size >= count) break;
      }
      if (interchangeable || alternatives.size >= count) continue;
      frontier.push(option);
      retained.get(option.id).push(option);
    }
  }
  return [...retained.values()].filter((group) => group.length);
}

// A team with at least as many points and as much fixed gain dominates even
// after adding future teammates, provided its other state coordinates match.
function pruneCollectionStates(row, preferSuits) {
  const gains = new Map();
  const ordered = [...row].sort((a, b) => b[1].points - a[1].points || b[1].gain - a[1].gain);
  for (const [key, state] of ordered) {
    const category = [state.unique, state.time, state.critical, preferSuits ? state.suits : 0].join("|");
    if (gains.has(category) && gains.get(category) >= state.gain) row.delete(key);
    else gains.set(category, state.gain);
  }
}

function nonnegativeHarvestBonuses(job, groups) {
  return (job.baseTrainingBonus || 0) >= 0 && groups.every((group) => group.every((entry) =>
    (entry.timeReduction || 0) >= 0 && entry.material >= 0 && entry.criticalTerms.every(({ value }) => value >= 0)));
}

function harvestCompletionBound(job, count, groups, forced) {
  const training = job.baseTrainingBonus || 0;
  let incumbent = null;
  for (const field of ["mean", "points", "time"]) {
    const ordered = groups.map((group) => [...group].sort((a, b) => b[field] - a[field]));
    const optional = ordered.slice(forced).sort((a, b) => b[0][field] - a[0][field]);
    const team = [];
    let unique = 0, points = 0;
    for (const group of [...ordered.slice(0, forced), ...optional]) {
      const option = group.find((entry) => !(unique & entry.unique));
      if (!option) continue;
      unique |= option.unique;
      points += option.points;
      team.push(option.entry);
      if (team.length === count) break;
    }
    if (team.length !== count || !ordered.slice(0, forced).every((group) => team.some((entry) =>
      entry.chef.chefId === group[0].entry.chef.chefId))) continue;
    const progress = Math.min(points, job.target);
    const rate = collectionRate(job, points, count, collectionBonuses(team, training));
    if (!incumbent || (progress - incumbent.progress || rate - incumbent.rate) > 0) incumbent = { progress, rate };
  }
  if (!incumbent || !incumbent.rate) return null;

  // Independently maximize points and mean bonus over distinct remaining chefs.
  // This relaxes gear conflicts and permits separate completions for each bound.
  const suffix = (field) => {
    const result = new Array(groups.length + 1);
    result[groups.length] = [0, ...new Array(count).fill(-Infinity)];
    for (let index = groups.length - 1; index >= 0; index--) {
      const value = groups[index].reduce((max, option) => Math.max(max, option[field]), -Infinity);
      const next = result[index + 1];
      result[index] = next.map((skip, size) => size ? Math.max(skip, value + next[size - 1]) : 0);
    }
    return result;
  };
  const pointBounds = suffix("points");
  const meanBounds = suffix("mean");
  const timeBounds = suffix("time");
  const upperRate = harvestRateEnvelope(job, count);
  return (index, missing, points, mean, time) => {
    const upperPoints = points + pointBounds[index][missing];
    const progress = Math.min(upperPoints, job.target);
    if (progress !== incumbent.progress) return progress > incumbent.progress;
    return upperRate(upperPoints, mean + meanBounds[index][missing], time + timeBounds[index][missing]) >= incumbent.rate;
  };
}

// Compare only states with identical random effects. A larger fixed bonus then
// dominates for every possible future teammate and both rounding operations.
function collectionTeamStates(groups, count, required, harvest, limit, boundedJobs) {
  const forced = groups.filter((group) => required.has(group[0].chef.chefId));
  if (forced.length !== required.size) return new Map();
  const ordered = [...forced, ...groups.filter((group) => !required.has(group[0].chef.chefId))];
  const nonnegative = groups.every((group) => group.every((entry) => entry.points + count * entry.teamAura >= 0));
  const integerPoints = nonnegative && Number.isSafeInteger(limit) && groups.every((group) =>
    group.every((entry) => Number.isSafeInteger(entry.points + count * entry.teamAura)));
  // Keep a separate tie-break frontier for the single-chef suit preference.
  const preferSuits = count === 1;
  const rows = Array.from({ length: count + 1 }, () => new Map());
  rows[0].set(0, { points: 0, gain: 0, mean: 0, unique: 0, time: 0, suits: 0, critical: 0 });
  const signatures = [""];
  const signatureIds = new Map([["", 0]]);
  const merges = [];
  const signatureId = (key) => {
    if (!signatureIds.has(key)) {
      signatureIds.set(key, signatures.length);
      signatures.push(key);
    }
    return signatureIds.get(key);
  };
  const optionsByChef = teamSizeOptions(ordered, count, required, harvest, nonnegative ? limit : Infinity);
  const suitCount = preferSuits ? 1 + optionsByChef.reduce((max, group) =>
    Math.max(max, ...group.map(({ suits }) => suits)), 0) : 1;
  const pointCount = limit + 1;
  for (const group of optionsByChef) for (const option of group) option.criticalId = signatureId(option.critical);
  if (harvest) {
    for (const group of optionsByChef) for (const option of group) {
      option.mean = option.entry.criticalTerms.reduce((gain, { chance, value }) => gain + chance / 100 * value, option.gain);
    }
  }
  const bounds = count > 1 && boundedJobs?.length
    ? boundedJobs.map((job) => nonnegativeHarvestBonuses(job, groups)
      ? harvestCompletionBound(job, count, optionsByChef, forced.length) : null) : [];
  const canImprove = bounds.length === 1 ? bounds[0] : bounds.length && bounds.every(Boolean)
    ? (index, missing, points, mean, time) => bounds.some((bound) => bound(index, missing, points, mean, time)) : null;
  for (const [index, options] of optionsByChef.entries()) {
    for (let size = Math.min(count, index + 1); size > 0; size--) {
      for (const previous of rows[size - 1].values()) {
        for (const option of options) {
          if (previous.unique & option.unique) continue;
          const points = previous.points + option.points;
          const mean = harvest ? previous.mean + option.mean : 0;
          const time = previous.time + option.time;
          if (canImprove && !canImprove(index + 1, count - size, points, mean, time)) continue;
          const unique = previous.unique | option.unique;
          let critical = previous.critical || option.criticalId;
          if (previous.critical && option.criticalId) {
            const prior = merges[previous.critical] ||= new Map();
            if (!prior.has(option.criticalId)) {
              const joined = signatures[previous.critical] + "," + option.critical;
              prior.set(option.criticalId, signatureId(joined.split(",").sort().join(",")));
            }
            critical = prior.get(option.criticalId);
          }
          const suits = previous.suits + option.suits;
          const gain = previous.gain + option.gain;
          const stagePoints = nonnegative ? Math.min(points, limit) : points;
          const suitKey = preferSuits ? suits : 0;
          const key = !time && integerPoints && critical < Number.MAX_SAFE_INTEGER / (pointCount * suitCount * 4) - 1
            ? (((critical * 4 + unique) * suitCount + suitKey) * pointCount + stagePoints)
            : [stagePoints, unique, time, critical, suitKey].join("|");
          const old = rows[size].get(key);
          if (!old || (gain - old.gain || points - old.points || suits - old.suits) > 0) {
            rows[size].set(key, { previous, entry: option.entry, points, unique, time, critical, suits, gain, mean });
          }
        }
      }
      if (index % 8 === 7 || index === optionsByChef.length - 1) {
        if (canImprove && size < count) {
          for (const [key, state] of rows[size]) {
            if (!canImprove(index + 1, count - size, state.points, state.mean, state.time)) rows[size].delete(key);
          }
        }
        pruneCollectionStates(rows[size], preferSuits);
      }
    }
    if (index < forced.length) rows[index].clear();
  }
  for (const state of rows[count].values()) state.critical = signatures[state.critical];
  return rows[count];
}

function selectCollectionTeam(groups, job, required, requireTarget, sharedStates, sharedLimit = 0, sharedJobs, seedOnly = false) {
  const count = Math.min(job.people, groups.length);
  const empty = { team: [], points: 0 };
  if (!count || count < required.size) return empty;
  const harvest = job.mode !== "condiment";
  const exactHarvest = harvest && !job.bonusObjective && !seedOnly;
  const limit = Math.max(job.target, sharedLimit, job.mode === "jade" ? jadeStages.at(-1) : 0,
    ...(job.map?.materials || []).map((item) => item.skill));
  const cacheKey = [count, limit].join("|");
  let states = sharedStates?.get(cacheKey);
  if (!states) {
    states = collectionTeamStates(groups, count, required, exactHarvest, limit, exactHarvest ? sharedJobs || [job] : null);
    sharedStates?.set(cacheKey, states);
  }
  let best;
  const rates = new Map();
  const outcomesByCritical = new Map();
  const upperRate = exactHarvest && nonnegativeHarvestBonuses(job, groups) ? harvestRateEnvelope(job, count) : null;
  const finalists = [];
  let bestProgress = -Infinity;
  for (const state of states.values()) {
    const { points } = state;
    if (requireTarget && (points < job.target || (harvest && !collectionYieldAt(job, points, count)))) continue;
    const progress = Math.min(points, job.target);
    if (progress < bestProgress) continue;
    if (progress > bestProgress) {
      finalists.length = 0;
      bestProgress = progress;
    }
    finalists.push({ state, upper: upperRate ? upperRate(points, state.mean, state.time) : Infinity });
  }
  if (upperRate) finalists.sort((left, right) => right.upper - left.upper);
  for (const { state, upper } of finalists) {
    if (best && upper < best.rate) break;
    const { points, suits } = state;
    let rate = (job.baseTrainingBonus || 0) + state.gain;
    if (exactHarvest) {
      const key = [Math.min(points, limit), state.gain, state.time, state.critical].join("|");
      if (!rates.has(key)) {
        const outcomes = harvestCriticalOutcomesForKey(state.critical, outcomesByCritical);
        rates.set(key, collectionRate(job, points, count, { material: rate, timeReduction: state.time }, outcomes));
      }
      rate = rates.get(key);
    } else if (harvest && !job.bonusObjective) {
      rate = collectionRate(job, points, count, { material: rate, criticalTerms: [] });
    }
    if (!best || (rate - best.rate || suits - best.suits || points - best.points) > 0) {
      best = { state, points, rate, suits };
    }
  }
  if (!best && !requireTarget && count > required.size) return selectCollectionTeam(groups, { ...job, people: count - 1 },
    required, requireTarget, null, 0, null, seedOnly);
  if (!best) return empty;
  const team = [];
  for (let node = best.state; node.entry; node = node.previous) team.push(node.entry);
  team.sort((a, b) => (b.points + count * b.teamAura) - (a.points + count * a.teamAura) || b.score - a.score);
  return { team, points: best.points };
}

function prepareCollectionSearch(catalog, job, source, gear, archive, config, sharedGroups) {
  const targets = job.mode === "condiment" && !job.target ? [...condimentStages].reverse().concat(0) : [job.target];
  const cache = new Map();
  return {
    job,
    targets,
    required: new Set((config?.pins || []).map((entry) => entry.chef.chefId)),
    groups(target) {
      if (!cache.has(target)) {
        // Crop locations with the same gathering stat use identical chef metrics.
        const key = sharedGroups && job.mode === "veg" && !config?.pins?.length
          ? JSON.stringify([job.keys, config?.defaultEquip, collectionUniqueEquipMask(config), config?.jadeGear,
            job.trainingEffects, [...(config?.excludedEquips || [])], config?.allowUnmatched])
          : null;
        if (key && !sharedGroups.has(key)) {
          sharedGroups.set(key, collectionCandidates(catalog, { ...job, target }, source, gear, archive, config));
        }
        cache.set(target, key ? sharedGroups.get(key) : collectionCandidates(catalog, { ...job, target }, source, gear, archive, config));
      }
      return cache.get(target);
    },
  };
}

function chooseCollectionTeam(search, options = {}) {
  const { job, targets } = search;
  const required = search.required || new Set();
  const { excluded = new Set(), uniqueUsed = 0, uniqueReservedFor, requireTarget = false, sizeLimit = 5 } = options;
  const sizes = job.people ? [job.people] : Array.from({ length: sizeLimit }, (_, index) => index + 1);
  for (const target of targets) {
    const query = { ...job, target };
    const candidates = search.groups(target);
    const groups = candidates
      .filter((group) => required.has(group[0].chef.chefId) || !excluded.has(group[0].chef.chefId))
      .map((group) => group.filter((entry) => {
        const bit = uniqueCollectionEquip(entry);
        return !(uniqueUsed & bit) || (required.has(entry.chef.chefId) && uniqueReservedFor?.get(bit) === entry.chef.chefId);
      }))
      .filter((group) => group.length);
    const stateCache = options.rootStates && search.sharedPointLimit && job.people && !required.size ? options.rootStates : null;
    if (stateCache && !stateCache.has(candidates)) stateCache.set(candidates, new Map());
    const results = sizes.map((people) => selectCollectionTeam(groups, { ...query, people }, required, requireTarget,
      stateCache?.get(candidates), stateCache ? search.sharedPointLimit : 0, stateCache ? search.sharedCropJobs : null, options.seedOnly))
      .filter(({ team, points }) => {
        if (!team.length) return false;
        if (requireTarget) return points >= target && (!job.people || team.length === job.people)
          && (job.mode === "condiment" || Boolean(collectionYieldAt(job, points, team.length)));
        return targets.length === 1 || points >= target;
      });
    const rate = ({ team, points }) => collectionRate(job, points, team.length, collectionBonuses(team, job.baseTrainingBonus));
    const best = results.sort((left, right) => Math.min(right.points, target) - Math.min(left.points, target)
      || rate(right) - rate(left) || right.points - left.points || left.team.length - right.team.length)[0];
    if (best) return best.team;
  }
  return [];
}

function reserveCollectionTeam(reserved, loadouts) {
  for (const entry of loadouts) {
    reserved.excluded.add(entry.chef.chefId);
    reserved.uniqueUsed |= uniqueCollectionEquip(entry);
  }
}
