"use strict";

async function solveCollectionJobs({ catalog, jobs, source, gear, archive, occupied, joint, budget, priorities }, progress) {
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
    const sameSize = stat + ":" + job.people;
    if (!cropJobs.has(sameSize)) cropJobs.set(sameSize, []);
    cropJobs.get(sameSize).push(job);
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
  if (joint) return planCollectionAreas(catalog, searches, occupied, progress, budget, priorities);
  return chooseCollectionTeam(searches[0], occupied);
}

function collectionTotals(results, modeScales) {
  const totals = { coverage: 0, tier: 0, efficiency: 0 };
  for (const result of results) {
    if (!result) continue;
    totals.coverage++;
    totals.tier += result.tier;
    totals.efficiency += result.efficiency / (modeScales.get(result.scaleKey || result.mode) || 1);
  }
  return totals;
}

function compareCollectionPlans(left, right) {
  if (left.levels) {
    for (const [index, level] of left.levels.entries()) {
      const difference = compareCollectionPlans(level, right.levels[index]);
      if (difference !== 0) return difference;
    }
    return 0;
  }
  return left.coverage - right.coverage || left.tier - right.tier || left.efficiency - right.efficiency;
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

function collectionPlanConflicts(solutions) {
  const owners = new Map();
  for (const [area, result] of solutions) {
    for (const entry of result?.team || []) {
      const resources = [entry.chef.chefId];
      if (uniqueCollectionEquip(entry)) resources.push("equip:" + uniqueCollectionEquip(entry));
      for (const resource of resources) {
        if (!owners.has(resource)) owners.set(resource, []);
        owners.get(resource).push(area);
      }
    }
  }
  return [...owners.entries()].filter(([, areas]) => areas.length > 1)
    .map(([resource, areas]) => ({ resource, areas }))
    .sort((left, right) => right.areas.length - left.areas.length || Number(typeof right.resource === "string") - Number(typeof left.resource === "string"));
}

async function planCollectionAreas(catalog, searches, occupied, onProgress, budgetMs = 0, priorities) {
  const areaKey = ({ job }) => collectionBoardKey(job.mode, job.area);
  const areaPriority = (search) => priorities?.get(areaKey(search)) ?? 1;
  const priorityGroups = new Map();
  if (priorities) {
    for (const search of searches) {
      const priority = areaPriority(search);
      if (!priorityGroups.has(priority)) priorityGroups.set(priority, []);
      priorityGroups.get(priority).push(areaKey(search));
    }
  }
  const modeScales = new Map();
  const mixedCropObjectives = new Set(searches.filter(({ job }) => job.mode === "veg").map(({ job }) => Boolean(job.bonusObjective))).size > 1;
  const levels = [...priorityGroups.keys()].sort((left, right) => left - right).map((priority) => priorityGroups.get(priority));
  const rankPlan = (solutions) => {
    const rank = collectionTotals(searches.map((search) => solutions.get(areaKey(search))), modeScales);
    if (levels.length > 1) rank.levels = levels.map((areas) => collectionTotals(areas.map((area) => solutions.get(area)), modeScales));
    return rank;
  };
  const emptyRank = rankPlan(new Map());
  if (!searches.length) return { teams: new Map(), rank: emptyRank, upper: emptyRank, optimal: true, examined: 0 };
  const byArea = new Map(searches.map((search) => [areaKey(search), search]));
  const cache = new Map();
  const recentByArea = new Map();
  const rootSolutions = new Map();
  const pause = () => new Promise((resolve) => setTimeout(resolve, 0));
  const signature = (items) => [...items].sort((a, b) => a - b).join(",");
  const regionalSolution = (search, options) => {
    const team = chooseCollectionTeam(search, { ...options, requireTarget: true });
    if (!team.length) return null;
    const summary = summarizeCollectionTeam(catalog, team, search.job);
    if (summary.points < search.job.target) return null;
    return { team, mode: search.job.mode,
      scaleKey: mixedCropObjectives && search.job.mode === "veg" ? areaKey(search) : search.job.mode, tier: search.job.mode === "condiment" && !search.job.target ? summary.stage : 0,
      efficiency: summary.goalRate };
  };
  const solve = (search, restrictions, sizeLimit = 5, rootStates, seedOnly = false) => {
    const { excluded, uniqueUsed } = restrictions;
    const area = areaKey(search);
    const permitted = (result) => !result || ((search.job.people || result.team.length <= sizeLimit) && result.team.every((entry) => {
      const id = entry.chef.chefId;
      const pinned = search.required?.has(id);
      return (pinned || !excluded.has(id)) && (!(uniqueUsed & uniqueCollectionEquip(entry))
        || (pinned && id === restrictions.uniqueReservedFor?.get(uniqueCollectionEquip(entry))));
    }));
    if (rootSolutions.has(area)) {
      const root = rootSolutions.get(area);
      if (permitted(root)) return root;
    }
    const key = JSON.stringify([area, signature(excluded), uniqueUsed, sizeLimit]);
    if (cache.has(key)) return cache.get(key);
    const recent = recentByArea.get(area) || [];
    // An optimum under weaker restrictions stays optimal if it remains feasible.
    const reusable = recent.find((rule) => ((rule.uniqueUsed & uniqueUsed) === (rule.uniqueUsed || 0))
      && (search.job.people || rule.sizeLimit >= sizeLimit)
      && rule.excluded.every((id) => excluded.has(id)) && permitted(rule.solution));
    // A fast feasible team gives a lower bound once evaluated with the full
    // formula. It must never enter the cache of proven regional optima.
    if (seedOnly && !reusable) return regionalSolution(search, { ...restrictions, sizeLimit, seedOnly });
    let solution = reusable ? reusable.solution : null;
    if (!reusable) {
      solution = regionalSolution(search, { ...restrictions, sizeLimit, rootStates });
      recent.unshift({ excluded: [...excluded], uniqueUsed, sizeLimit, solution });
      if (recent.length > 24) recent.pop();
      recentByArea.set(area, recent);
    }
    if (cache.size >= 16000) cache.delete(cache.keys().next().value);
    cache.set(key, solution);
    return solution;
  };

  // Branching on which region may keep a shared resource covers its feasible placements.
  // Regional results only give a certified bound when the regional search is exact.
  let rootStates = new WeakMap();
  for (const [index, search] of searches.entries()) {
    if (!onProgress(`准备候选 ${index + 1}/${searches.length}`, search.job.area)) return null;
    await pause();
    rootSolutions.set(areaKey(search), solve(search, occupied, 5, rootStates));
  }
  rootStates = null;
  // Compare each mode against its own independent-area scores before combining different units.
  if (new Set(searches.map(({ job }) => job.mode)).size > 1 || mixedCropObjectives) {
    for (const result of rootSolutions.values()) {
      if (result) modeScales.set(result.scaleKey, (modeScales.get(result.scaleKey) || 0) + Math.abs(result.efficiency));
    }
  }
  const rootRank = rankPlan(rootSolutions);
  if (!collectionPlanConflicts(rootSolutions).length) {
    const teams = new Map([...rootSolutions].filter(([, result]) => result).map(([area, result]) => [area, result.team]));
    return { teams, rank: rootRank, upper: rootRank, optimal: true, examined: 0 };
  }
  const pending = new CollectionBoundQueue();
  pending.push({ solutions: rootSolutions, restrictions: new Map(), rank: rootRank, bound: rootRank });
  let best = { solutions: new Map(), rank: emptyRank };
  let examined = 0;
  let deadline = Infinity;
  const ordered = [...searches].sort((a, b) => a.groups(a.targets[0]).length - b.groups(b.targets[0]).length);
  const seeds = [[ordered, 5], [[...ordered].reverse(), 5], [ordered, 2]];
  if (levels.length > 1) {
    const priorityOrder = [...ordered].sort((left, right) => areaPriority(left) - areaPriority(right));
    seeds.unshift([priorityOrder, 5]);
  }
  seedSearch: for (const [index, [order, sizeLimit]] of seeds.entries()) {
    const restrictions = { ...occupied, excluded: new Set(occupied.excluded) };
    const solutions = new Map();
    for (const search of order) {
      if (Date.now() >= deadline) break seedSearch;
      if (!onProgress("构建可行方案", search.job.area)) return null;
      await pause();
      const result = solve(search, restrictions, sizeLimit, null, true);
      solutions.set(areaKey(search), result);
      if (result) reserveCollectionTeam(restrictions, result.team);
    }
    const rank = rankPlan(solutions);
    if (compareCollectionPlans(rank, best.rank) > 0) best = { solutions, rank };
    if (budgetMs > 0 && index === 0) deadline = Date.now() + budgetMs;
    if (compareCollectionPlans(best.rank, rootRank) >= 0) break;
  }

  // Release a pair of areas at a time so a beneficial exchange is possible without freeing unrelated slots.
  const exchangeDeadline = Math.min(deadline - 1500, Date.now() + 1500);
  for (const [index, first] of ordered.entries()) {
    if (Date.now() >= exchangeDeadline || compareCollectionPlans(best.rank, rootRank) >= 0) break;
    for (const second of ordered.slice(index + 1)) {
      if (Date.now() >= exchangeDeadline) break;
      if (!onProgress("尝试交换两区队伍", `${first.job.area}／${second.job.area}`)) return null;
      await pause();
      for (const pair of [[first, second], [second, first]]) {
        const restrictions = { ...occupied, excluded: new Set(occupied.excluded) };
        const solutions = new Map(best.solutions);
        for (const search of pair) solutions.delete(areaKey(search));
        for (const result of solutions.values()) {
          if (result) reserveCollectionTeam(restrictions, result.team);
        }
        for (const search of pair) {
          const result = solve(search, restrictions, 5, null, true);
          solutions.set(areaKey(search), result);
          if (result) reserveCollectionTeam(restrictions, result.team);
        }
        const rank = rankPlan(solutions);
        if (compareCollectionPlans(rank, best.rank) > 0) best = { solutions, rank };
      }
    }
  }

  const seen = new Set();
  const depthFirst = [];
  const bestUnexplored = () => depthFirst.reduce((upper, node) =>
    compareCollectionPlans(node.bound, upper) > 0 ? node.bound : upper, pending.top?.bound || best.rank);
  while ((pending.top || depthFirst.length) && Date.now() < deadline) {
    if (!depthFirst.length && compareCollectionPlans(pending.top.bound, best.rank) <= 0) break;
    const node = depthFirst.length ? depthFirst.pop() : pending.pop();
    if (compareCollectionPlans(node.bound, best.rank) <= 0) continue;
    examined++;
    if (examined % 32 === 1) {
      const queued = bestUnexplored();
      const upper = compareCollectionPlans(node.bound, queued) > 0 ? node.bound : queued;
      const gap = collectionEfficiencyGap(best.rank, upper);
      if (!onProgress(`分支搜索 · 已检查 ${examined} 个节点 · 已配 ${best.rank.coverage}/${searches.length} 区${gap == null ? "" : ` · 距上界至多 ${gap.toFixed(2)}%`}`, "")) return null;
      await pause();
    }
    const conflicts = collectionPlanConflicts(node.solutions);
    if (!conflicts.length) {
      best = node;
      continue;
    }
    const changedFor = (resource, area) => {
      const prior = node.restrictions.get(area) || occupied;
      const next = { ...prior, excluded: new Set(prior.excluded) };
      if (typeof resource === "string") next.uniqueUsed |= Number(resource.slice(6));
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
    for (const { resource, areas } of conflicts) {
      const available = areas.filter((area) => !checkedAreas.has(area));
      if (available.length < 2) continue;
      const bans = new Map(available.map((area) => [area, changedFor(resource, area)]));
      const alternatives = available.map((holder) => {
        const changes = [...bans].filter(([area]) => area !== holder);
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
        .map(([name, rule]) => [name, signature(rule.excluded), rule.uniqueUsed]));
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
  return {
    teams: new Map([...best.solutions.entries()].filter(([, result]) => result).map(([area, result]) => [area, result.team])),
    rank: best.rank, upper,
    optimal: compareCollectionPlans(upper, best.rank) <= 0, examined,
  };
}

function collectionEfficiencyGap(rank, upper) {
  if (rank.levels || rank.coverage !== upper.coverage || rank.tier !== upper.tier || upper.efficiency <= 0) return null;
  return (upper.efficiency - rank.efficiency) / upper.efficiency * 100;
}
