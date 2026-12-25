"use strict";

async function solveCollectionJobs({ catalog, jobs, source, gear, archive, occupied, joint, budget, priorities, modePriority }, progress, onBest) {
  const sharedGroups = new Map();
  const cropLimits = new Map();
  const cropJobs = new Map();
  for (const { job } of jobs) {
    if (job.mode !== "veg") continue;
    const stat = job.keys.join(",");
    const bounds = cropLimits.get(stat) || { count: 0, points: 0 };
    bounds.count++;
    bounds.points = Math.max(bounds.points, job.target, ...(job.map?.materials || []).map((material) => material.skill));
    cropLimits.set(stat, bounds);
    if (!job.bonusObjective) {
      const sameSize = stat + ":" + job.people;
      if (!cropJobs.has(sameSize)) cropJobs.set(sameSize, []);
      cropJobs.get(sameSize).push(job);
    }
  }
  const searches = jobs.map(({ job, config }) => {
    const search = prepareCollectionSearch(catalog, job, source, gear, archive, config, sharedGroups);
    const bounds = job.mode === "veg" && cropLimits.get(job.keys.join(","));
    if (bounds?.count > 1) {
      search.sharedPointLimit = bounds.points;
      search.sharedCropJobs = cropJobs.get(job.keys.join(",") + ":" + job.people);
    }
    return search;
  });
  if (joint) return planCollectionAreas(catalog, searches, occupied, progress, budget, priorities, modePriority, onBest);
  return chooseCollectionTeam(searches[0], occupied);
}

function collectionTotals(results, modeScales) {
  const totals = { coverage: 0, tier: 0, efficiency: 0, affinity: 0 };
  for (const result of results) {
    if (!result) continue;
    totals.coverage++;
    totals.tier += result.tier;
    totals.efficiency += result.efficiency / (modeScales.get(result.scaleKey || result.mode) || 1);
    totals.affinity += result.affinity;
  }
  return totals;
}

function compareCollectionPlanYield(left, right) {
  const coverage = left.coverage - right.coverage;
  if (coverage) return coverage;
  // Compare regional priorities only after maximizing the number of staffed areas.
  // All search bounds use this same ordering.
  if (left.levels) {
    for (const [index, level] of left.levels.entries()) {
      const difference = compareCollectionPlanYield(level, right.levels[index]);
      if (difference !== 0) return difference;
    }
    return 0;
  }
  return left.tier - right.tier || left.efficiency - right.efficiency;
}

function compareCollectionPlans(left, right) {
  return compareCollectionPlanYield(left, right) || left.affinity - right.affinity;
}

// Max-heap ordered by the bound, including lexicographic area priorities.
class CollectionBoundQueue {
  nodes = [];
  get top() { return this.nodes[0]; }
  get size() { return this.nodes.length; }

  push(node) {
    const nodes = this.nodes;
    let index = nodes.length;
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (compareCollectionPlans(nodes[parent].bound, node.bound) >= 0) break;
      nodes[index] = nodes[parent];
      index = parent;
    }
    nodes[index] = node;
  }

  pop() {
    const nodes = this.nodes;
    const top = nodes[0];
    const last = nodes.pop();
    if (!nodes.length) return top;
    let index = 0;
    while (2 * index + 1 < nodes.length) {
      let child = 2 * index + 1;
      if (child + 1 < nodes.length && compareCollectionPlans(nodes[child + 1].bound, nodes[child].bound) > 0) child++;
      if (compareCollectionPlans(last.bound, nodes[child].bound) >= 0) break;
      nodes[index] = nodes[child];
      index = child;
    }
    nodes[index] = last;
    return top;
  }
}

function collectionPlanConflicts(solutions, stockLimits, byArea) {
  const owners = new Map();
  const stock = new Map();
  for (const [area, result] of solutions) {
    if (stockLimits) for (const [id, count] of collectionStockUsage(result?.team || [], byArea.get(area)?.required)) {
      if (!stock.has(id)) stock.set(id, new Map());
      stock.get(id).set(area, count);
    }
    for (const entry of result?.team || []) {
      const resources = [entry.chef.chefId];
      if (uniqueCollectionEquip(entry)) resources.push("equip:" + uniqueCollectionEquip(entry));
      for (const resource of resources) {
        if (!owners.has(resource)) owners.set(resource, []);
        owners.get(resource).push(area);
      }
    }
  }
  const conflicts = [...owners.entries()].filter(([, areas]) => areas.length > 1)
    .map(([resource, areas]) => ({ resource, areas }))
    .sort((left, right) => right.areas.length - left.areas.length || Number(typeof right.resource === "string") - Number(typeof left.resource === "string"));
  for (const [id, usage] of stock) {
    if ([...usage.values()].reduce((sum, count) => sum + count, 0) > (stockLimits.get(id) || 0)) {
      conflicts.push({ resource: id, usage, areas: [...usage.keys()] });
    }
  }
  return conflicts;
}

async function planCollectionAreas(catalog, searches, occupied, onProgress, nodeBudget = 0, priorities, modePriority, onBest) {
  const areaKey = ({ job }) => collectionBoardKey(job.mode, job.area);
  const areaPriority = (search) => priorities?.get(areaKey(search)) ?? 1;
  const groupAreas = (members) => {
    const groups = new Map();
    for (const search of members) {
      const priority = areaPriority(search);
      if (!groups.has(priority)) groups.set(priority, []);
      groups.get(priority).push(search);
    }
    return [...groups.keys()].sort((left, right) => left - right).map((priority) => groups.get(priority));
  };
  const modeScales = new Map();
  const mixedCropObjectives = new Set(searches.filter(({ job }) => job.mode === "veg").map(({ job }) => Boolean(job.bonusObjective))).size > 1;
  const levels = groupAreas(searches);
  const modeLevels = modePriority?.map((mode) => {
    const members = searches.filter(({ job }) => job.mode === mode);
    return { members, groups: groupAreas(members) };
  }).filter(({ members }) => members.length);
  const rankPlan = (solutions) => {
    const totals = (members) => collectionTotals(members.map((search) => solutions.get(areaKey(search))), modeScales);
    const withAreas = (members, groups) => {
      const score = totals(members);
      if (groups.length > 1) score.levels = groups.map(totals);
      return score;
    };
    if (!modeLevels?.length) return withAreas(searches, levels);
    const rank = totals(searches);
    rank.levels = modeLevels.map(({ members, groups }) => withAreas(members, groups));
    return rank;
  };
  const emptyRank = rankPlan(new Map());
  if (!searches.length) return { teams: new Map(), unassigned: new Map(), rank: emptyRank, upper: emptyRank, optimal: true, examined: 0 };
  const byArea = new Map(searches.map((search) => [areaKey(search), search]));
  const conflictsFor = (solutions) => collectionPlanConflicts(solutions, occupied.stockLimits, byArea);
  const freshRestrictions = () => ({ ...occupied, excluded: new Set(occupied.excluded),
    stockLimits: occupied.stockLimits && new Map(occupied.stockLimits) });
  const reserve = (restrictions, area, team) => {
    reserveCollectionTeam(restrictions, team);
    if (!restrictions.stockLimits) return;
    for (const [id, count] of collectionStockUsage(team, byArea.get(area)?.required)) {
      restrictions.stockLimits.set(id, (restrictions.stockLimits.get(id) || 0) - count);
    }
  };
  const cache = new Map();
  const recentByArea = new Map();
  const rootSolutions = new Map();
  const pause = () => new Promise((resolve) => setTimeout(resolve, 0));
  const signature = (items) => [...items].sort((a, b) => a - b).join(",");
  const regionalSolution = (search, options) => {
    const team = chooseCollectionTeam(search, { ...options, requireTarget: true });
    if (!team.length) return null;
    const summary = summarizeCollectionTeam(catalog, team, search.job);
    if (!collectionTeamMeetsTarget(search.job, summary)) return null;
    return { team, mode: search.job.mode,
      scaleKey: mixedCropObjectives && search.job.mode === "veg" ? areaKey(search) : search.job.mode, tier: search.job.mode === "condiment" && !search.job.target ? summary.stage : 0,
      efficiency: summary.goalRate, affinity: collectionTeamAffinity(team, search.job) };
  };
  const solve = (search, restrictions, sizeLimit = 5, rootStates, seedOnly = false) => {
    const { excluded, uniqueUsed, stockLimits } = restrictions;
    const area = areaKey(search);
    const permitted = (result) => !result || ((search.job.people || result.team.length <= sizeLimit)
      && (!stockLimits || [...collectionStockUsage(result.team, search.required)].every(([id, count]) => count <= (stockLimits.get(id) || 0)))
      && result.team.every((entry) => {
      const id = entry.chef.chefId;
      const pinned = search.required?.has(id);
      return (pinned || !excluded.has(id)) && (!(uniqueUsed & uniqueCollectionEquip(entry))
        || (pinned && id === restrictions.uniqueReservedFor?.get(uniqueCollectionEquip(entry))));
    }));
    if (rootSolutions.has(area)) {
      const root = rootSolutions.get(area);
      if (permitted(root)) return root;
    }
    const stockKey = collectionStockSignature(stockLimits);
    const key = JSON.stringify([area, signature(excluded), uniqueUsed, sizeLimit, stockKey]);
    if (cache.has(key)) return cache.get(key);
    const recent = recentByArea.get(area) || [];
    // An optimum under weaker restrictions stays optimal if it remains feasible.
    const reusable = recent.find((rule) => rule.stockKey === stockKey && ((rule.uniqueUsed & uniqueUsed) === (rule.uniqueUsed || 0))
      && (search.job.people || rule.sizeLimit >= sizeLimit)
      && rule.excluded.every((id) => excluded.has(id)) && permitted(rule.solution));
    // A fast feasible team gives a lower bound once evaluated with the full
    // formula. It must never enter the cache of proven regional optima.
    if (seedOnly && !reusable) return regionalSolution(search, { ...restrictions, sizeLimit, seedOnly });
    let solution = reusable ? reusable.solution : null;
    if (!reusable) {
      solution = regionalSolution(search, { ...restrictions, sizeLimit, rootStates });
      recent.unshift({ excluded: [...excluded], uniqueUsed, sizeLimit, solution, stockKey });
      if (recent.length > 24) recent.pop();
      recentByArea.set(area, recent);
    }
    if (cache.size >= 16000) cache.delete(cache.keys().next().value);
    cache.set(key, solution);
    return solution;
  };

  // Branching on which region may keep a shared resource covers its feasible placements.
  // Regional results only give a certified bound when the regional search is exact.
  const teamsFrom = (solutions) => new Map([...solutions].filter(([, result]) => result).map(([key, result]) => [key, result.team]));
  const initial = new Map();
  let rootStates = new WeakMap();
  for (const [index, search] of searches.entries()) {
    if (!onProgress(`准备候选 ${index + 1}/${searches.length}`, search.job.area)) return null;
    await pause();
    const key = areaKey(search);
    const result = solve(search, occupied, 5, rootStates);
    rootSolutions.set(key, result);
    if (result) {
      initial.set(key, result);
      if (conflictsFor(initial).length) initial.delete(key);
      else if (onBest) {
        const rank = rankPlan(initial);
        onBest({ teams: teamsFrom(initial), unassigned: new Map(), rank,
          upper: { ...rank, coverage: searches.length }, optimal: false, examined: 0 });
      }
    }
  }
  rootStates = null;
  // Compare each mode against its own independent-area scores before combining different units.
  if (new Set(searches.map(({ job }) => job.mode)).size > 1 || mixedCropObjectives) {
    for (const result of rootSolutions.values()) {
      if (result) modeScales.set(result.scaleKey, (modeScales.get(result.scaleKey) || 0) + Math.abs(result.efficiency));
    }
  }
  const rootRank = rankPlan(rootSolutions);
  const finish = async (solutions, rank, upper, examined) => {
    const teams = new Map();
    const unassigned = new Map();
    const optimal = compareCollectionPlans(upper, rank) <= 0;
    for (const search of searches) {
      const key = areaKey(search);
      const result = solutions.get(key);
      if (result) {
        teams.set(key, result.team);
      } else if (rootSolutions.get(key)) {
        unassigned.set(key, { reason: "allocation", optimal });
      } else {
        if (!onProgress("检查未配队原因", search.job.area)) return null;
        await pause();
        // Compare against the original candidates, without assigning or reserving a below-target team.
        const closest = chooseCollectionTeam(search, { ...occupied, seedOnly: true });
        const { points } = summarizeCollectionTeam(catalog, closest, search.job);
        unassigned.set(key, { reason: "requirements", points, people: closest.length });
      }
    }
    return { teams, unassigned, rank, upper, optimal, examined };
  };
  if (!conflictsFor(rootSolutions).length) {
    onBest?.({ teams: teamsFrom(rootSolutions), unassigned: new Map(), rank: rootRank, upper: rootRank, optimal: true, examined: 0 });
    return finish(rootSolutions, rootRank, rootRank, 0);
  }
  const pending = new CollectionBoundQueue();
  pending.push({ solutions: rootSolutions, restrictions: new Map(), rank: rootRank, bound: rootRank });
  let best = { solutions: new Map(), rank: emptyRank };
  let examined = 0;
  const updateBest = (solutions, rank) => {
    if (compareCollectionPlans(rank, best.rank) <= 0) return;
    best = { solutions: new Map(solutions), rank };
    onBest?.({ teams: teamsFrom(best.solutions), unassigned: new Map(), rank, upper: rootRank,
      optimal: compareCollectionPlans(rootRank, rank) <= 0, examined });
  };
  updateBest(initial, rankPlan(initial));
  const ordered = [...searches].sort((a, b) => a.groups(a.targets[0]).length - b.groups(b.targets[0]).length);
  const seeds = [[ordered, 5], [[...ordered].reverse(), 5], [ordered, 2]];
  if (levels.length > 1 || modeLevels?.length) {
    const typeRank = (search) => modePriority?.indexOf(search.job.mode) ?? 0;
    const priorityOrder = [...ordered].sort((left, right) => typeRank(left) - typeRank(right) || areaPriority(left) - areaPriority(right));
    seeds.unshift([priorityOrder, 5]);
  }
  const modeOrder = [...new Set(ordered.map(({ job }) => job.mode))];
  if (modeOrder.length > 1) {
    // Try each mode before competing modes claim the chefs and unique equipment it needs.
    const modeSeeds = modeOrder.map((mode) => [
      [...ordered.filter(({ job }) => job.mode === mode), ...ordered.filter(({ job }) => job.mode !== mode)], 5,
    ]);
    seeds.unshift(...modeSeeds);
  }
  for (const [order, sizeLimit] of seeds) {
    const restrictions = freshRestrictions();
    const solutions = new Map();
    for (const search of order) {
      if (!onProgress("构建可行方案", search.job.area)) return null;
      await pause();
      const result = solve(search, restrictions, sizeLimit, null, true);
      solutions.set(areaKey(search), result);
      if (result) {
        reserve(restrictions, areaKey(search), result.team);
        updateBest(solutions, rankPlan(solutions));
      }
    }
    if (compareCollectionPlans(best.rank, rootRank) >= 0) break;
  }

  // Release a pair of areas at a time so a beneficial exchange is possible without freeing unrelated slots.
  const exchangeDeadline = Date.now() + 1500;
  for (const [index, first] of ordered.entries()) {
    if (Date.now() >= exchangeDeadline || compareCollectionPlans(best.rank, rootRank) >= 0) break;
    for (const second of ordered.slice(index + 1)) {
      if (Date.now() >= exchangeDeadline) break;
      if (!onProgress("尝试交换两区队伍", `${first.job.area}／${second.job.area}`)) return null;
      await pause();
      for (const pair of [[first, second], [second, first]]) {
        const restrictions = freshRestrictions();
        const solutions = new Map(best.solutions);
        for (const search of pair) solutions.delete(areaKey(search));
        for (const [area, result] of solutions) {
          if (result) reserve(restrictions, area, result.team);
        }
        for (const search of pair) {
          const result = solve(search, restrictions, 5, null, true);
          solutions.set(areaKey(search), result);
          if (result) reserve(restrictions, areaKey(search), result.team);
        }
        const rank = rankPlan(solutions);
        updateBest(solutions, rank);
      }
    }
  }

  const seen = new Set();
  const depthFirst = [];
  const bestUnexplored = () => depthFirst.reduce((upper, node) =>
    compareCollectionPlans(node.bound, upper) > 0 ? node.bound : upper, pending.top?.bound || best.rank);
  let optimizationNodes = 0;
  while (pending.top || depthFirst.length) {
    // Spend the chosen node budget only after the frontier proves maximal coverage.
    const coverageProven = bestUnexplored().coverage === best.rank.coverage;
    if (nodeBudget > 0 && coverageProven && optimizationNodes >= nodeBudget) break;
    if (!depthFirst.length && compareCollectionPlans(pending.top.bound, best.rank) <= 0) break;
    const node = depthFirst.length ? depthFirst.pop() : pending.pop();
    if (compareCollectionPlans(node.bound, best.rank) <= 0) continue;
    examined++;
    if (coverageProven) optimizationNodes++;
    if (examined % 32 === 1) {
      const queued = bestUnexplored();
      const upper = compareCollectionPlans(node.bound, queued) > 0 ? node.bound : queued;
      const gap = collectionEfficiencyGap(best.rank, upper);
      if (!onProgress(`${coverageProven ? "优化已达标方案" : "搜索最大覆盖"} · 已检查 ${examined} 个节点 · 已配 ${best.rank.coverage}/${searches.length} 区${gap == null ? "" : ` · 距上界至多 ${gap.toFixed(2)}%`}`, "")) return null;
      await pause();
    }
    const conflicts = conflictsFor(node.solutions);
    if (!conflicts.length) {
      updateBest(node.solutions, node.rank);
      continue;
    }
    const changedFor = (resource, area, stockCap) => {
      const prior = node.restrictions.get(area) || occupied;
      const next = { ...prior, excluded: new Set(prior.excluded) };
      if (stockCap !== undefined) next.stockLimits = new Map(prior.stockLimits).set(resource, stockCap);
      else if (typeof resource === "string") next.uniqueUsed |= Number(resource.slice(6));
      else next.excluded.add(resource);
      return { next, solution: solve(byArea.get(area), next) };
    };
    // Tighten the bound by resolving one contested resource per disjoint group
    // of areas. Further conflicts are still relaxed, so this remains an upper
    // bound. Keep the first group's alternatives for actual branching.
    const checkedAreas = new Set();
    let relaxed = node.solutions;
    let bound = node.bound;
    let branches;
    for (const { resource, areas, usage } of conflicts) {
      const available = areas.filter((area) => !checkedAreas.has(area));
      if (available.length < 2) continue;
      if (usage && available.length !== areas.length) continue;
      const bans = new Map(available.map((area) => [area, changedFor(resource, area, usage && usage.get(area) - 1)]));
      const alternatives = available.map((holder) => {
        // Exceeding a stock limit means at least one area's current usage must decrease.
        const changes = usage ? [[holder, bans.get(holder)]] : [...bans].filter(([area]) => area !== holder);
        const solutions = new Map(relaxed);
        for (const [area, { solution }] of changes) solutions.set(area, solution);
        return { changes, solutions, rank: rankPlan(solutions) };
      });
      if (!branches) branches = alternatives;
      const strongest = alternatives.reduce((best, branch) => compareCollectionPlans(branch.rank, best.rank) > 0 ? branch : best);
      if (compareCollectionPlans(strongest.rank, bound) < 0) bound = strongest.rank;
      if (compareCollectionPlans(bound, best.rank) <= 0) {
        branches = [];
        break;
      }
      relaxed = strongest.solutions;
      for (const area of available) checkedAreas.add(area);
    }
    // For each possible holder, prohibit all other conflicting areas from using
    // the resource. The option that nobody uses it is covered by every branch.
    const children = [];
    for (const { changes, solutions, rank } of branches) {
      if (compareCollectionPlans(rank, best.rank) <= 0) continue;
      const restrictions = new Map(node.restrictions);
      for (const [area, { next }] of changes) restrictions.set(area, next);
      const key = JSON.stringify([...restrictions.entries()].sort(([a], [b]) => a.localeCompare(b))
        .map(([name, rule]) => [name, signature(rule.excluded), rule.uniqueUsed, collectionStockSignature(rule.stockLimits)]));
      if (seen.has(key)) continue;
      if (seen.size >= 64000) seen.clear();
      seen.add(key);
      // Each child inherits the tightened bound even if its own relaxed
      // regional optima still contain conflicts already priced into that bound.
      const childBound = compareCollectionPlans(rank, bound) < 0 ? rank : bound;
      children.push({ solutions, restrictions, rank, bound: childBound });
    }
    // Keep the best-first frontier bounded. The overflow branch is searched
    // depth-first, and its live bounds still count toward the final proof.
    if (depthFirst.length || pending.size >= 4096) {
      depthFirst.push(...children.sort((a, b) => compareCollectionPlans(a.bound, b.bound)));
    } else {
      for (const child of children) pending.push(child);
    }
  }

  const unexplored = bestUnexplored();
  const upper = compareCollectionPlans(unexplored, best.rank) > 0 ? unexplored : best.rank;
  return finish(best.solutions, best.rank, upper, examined);
}

function collectionEfficiencyGap(rank, upper) {
  if (rank.levels || rank.coverage !== upper.coverage || rank.tier !== upper.tier || upper.efficiency <= 0) return null;
  return (upper.efficiency - rank.efficiency) / upper.efficiency * 100;
}
