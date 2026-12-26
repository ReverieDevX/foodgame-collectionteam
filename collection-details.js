"use strict";

function renderCollectionCards(id, cards) {
  byId(id).replaceChildren(...cards.map(([label, value]) => {
    const card = document.createElement("div");
    const title = document.createElement("span");
    const stat = document.createElement("strong");
    title.textContent = label;
    stat.textContent = value;
    card.append(title, stat);
    return card;
  }));
}

function settlementText(scenarios) {
  return scenarios.map(({ progress, afterSkill, afterYongzheng, quantity, probability, season }) => {
    const label = [season && `季${season}`, probability < 1 && `${yieldNumber(probability * 100)}%`].filter(Boolean).join(" ");
    return `${label ? label + " " : ""}${yieldNumber(progress)} → ${afterSkill} → ${afterYongzheng} → ${quantity}`;
  }).join("\n");
}

function showCollectionTeam() {
  const { job, loadouts, edited, locked } = collectionResult;
  const summary = summarizeCollectionTeam(collectionCatalog, loadouts, job);
  collectionResult.summary = summary;
  const { team, points, aura, stage, activeJob, yield: yieldEstimate } = summary;
  if (!team.length) {
    renderEmptyCollectionTeam(job.people);
    collectStatus.dataset.kind = edited ? "" : "partial";
    collectStatus.textContent = `${job.area} · ${collectionUnassignedNote(collectionResult)}。`;
    return;
  }
  for (const id of ["collection-metrics", "collection-bonus-footer", "collection-bonus-details"]) byId(id).hidden = false;
  const invalid = summary.invalidMembers;
  const achieved = !invalid.length && points >= job.target && collectionHasYield(job, yieldEstimate);
  const level = job.level ?? defaultHarvestLevel;
  const baseSeconds = job.mode === "veg" ? job.map?.time?.[level - 1] : job.mode === "jade"
    ? harvestData.jade[job.area].time[level - 1] : harvestData.condiments[job.area].time;
  const duration = guideDuration(yieldEstimate ? yieldEstimate.hours * 3600 : baseSeconds || 0);
  const unit = collectionModes[job.mode].unit;
  const area = job.mode === "condiment" ? harvestData.condiments[job.area].name : job.area;
  const name = `${area} · ${job.item || job.label}`;
  const countNote = !edited && team.length < job.people ? ` · 所选人数为 ${job.people} 人` : "";
  const targetNote = invalid.length ? ` · ${invalid.map(({ chef }) => chef.name).join("、")}缺少本区采集点，队伍不可采集`
    : points < job.target ? ` · 距目标还差 ${job.target - points} 点`
      : !collectionHasYield(job, yieldEstimate) ? " · 当前条件未解锁目标产出"
        : job.target ? " · 已达到目标档位" : "";
  const resultNote = [locked && "已锁定", collectionResult.pinsOnly && "仅保留已锁厨师",
    collectionResult.pinsOnly && collectionResult.unassigned && collectionUnassignedNote(collectionResult), edited && "已调整"]
    .filter(Boolean).map((item) => " · " + item).join("");
  const unmatched = edited || pinsForCollection(job)?.size ? team.filter((entry) => entry.hasRequiredPoints && !entry.eligible).length : 0;
  const unmatchedNote = unmatched ? `，${unmatched} 位厨师的主采集项已不符合查询筛选` : "";
  collectStatus.dataset.kind = achieved && (!countNote || edited) ? "success" : "partial";
  const materialNote = job.material && achieved ? ` · 优先 ${job.material} ${yieldNumber(summary.goalRate)} 份/小时` : "";
  collectStatus.textContent = `${name} · ${team.length} 人${targetNote}${materialNote}${resultNote}${countNote}${unmatchedNote}。`;
  renderCollectionCards("collection-metrics", [
    [job.mode === "condiment" ? (job.keys.length === 1 ? `${job.label}点数` : "最高口味合计") : "队伍采集点",
      job.target ? `${points} / ${job.target}` : String(points)],
    ["当前档位", stage ? `${stage} 点` : "未达首档"],
    ["满仓时长", duration],
    ...(job.mode === "veg" ? [["地点等级", `${level} 级`], ["配置冷却", guideDuration(job.map.cooldown[level - 1])]] : []),
  ]);
  byId("collection-yield-metrics").hidden = !unit;
  renderCollectionCards("collection-yield-metrics", [
    ["采集页显示", yieldEstimate ? `${yieldEstimate.displayed} ${job.mode === "condiment" ? "抽" : unit}` : "—"],
    ...(job.mode === "veg" ? [["满仓试算范围", yieldEstimate ? `${yieldNumber(yieldEstimate.minimum)}–${yieldNumber(yieldEstimate.maximum)} ${unit}` : "—"]] : []),
    [job.mode === "jade" ? "满仓片数" : "满仓期望", yieldEstimate ? `${yieldNumber(yieldEstimate.average)} ${unit}` : "—"],
    ...["每小时", "每天", "每轮（35 天）"].map((label, index) =>
      [label, yieldEstimate ? `${yieldNumber(collectionYieldPeriods(yieldEstimate.hourly)[index])} ${unit}` : "—"]),
  ]);
  byId("collection-veg-output").hidden = job.mode !== "veg";
  if (job.mode === "veg") {
    const rows = (yieldEstimate?.materials || []).map((item) => {
      const row = document.createElement("tr");
      const material = { text: item.name, detail: `每份 ${item.cycle} 秒 · 页面显示 ${item.displayed} 份` };
      row.append(...[material, `${yieldNumber(item.minimum)}–${yieldNumber(item.maximum)}`, yieldNumber(item.average), ...collectionYieldPeriods(item.hourly).map(yieldNumber)].map(renderCell));
      return row;
    });
    if (!rows.length) {
      const row = document.createElement("tr");
      const cell = renderCell(invalid.length ? "有队员缺少本区采集点，暂无产量估算。" : "当前地点等级或采集点数尚未解锁食材。");
      cell.colSpan = 6;
      row.append(cell);
      rows.push(row);
    }
    byId("collection-veg-rows").replaceChildren(...rows);
  }
  byId("collection-condiment-output").hidden = job.mode !== "condiment" || !yieldEstimate;
  if (job.mode === "condiment" && yieldEstimate) renderCondimentEstimate(job, yieldEstimate);
  byId("collection-total-bonus").textContent = signedPoints(summary.bonuses.score);
  showCollectionBreakdown(summary, job);
  byId("collection-rows").replaceChildren(...team.map((entry, index) => {
    const { chef, equip, ambers, level, material, critical, condiment, condimentThreeStar, teamAura } = entry;
    const slots = diskLayout(collectionCatalog.disks.get(recordId(chef.disk)));
    const jades = ambers.map((amber, index) => {
      if (!amber) return "";
      const suit = collectionCatalog.amberSuits.get(amber.amberSuitId);
      const color = slots[index];
      const slot = color == null ? `孔 ${index + 1}` : diskColors[color];
      return `${slot} · ${amber.name}${suit ? `（${suit.name}）` : ""}`;
    }).filter(Boolean).join("、");
    const suits = entry.suits.map((suit) => {
      const effects = skillRecords(collectionCatalog, suit.skill).map(({ desc }) => plainDescription(desc)).join("、");
      return `${suit.name}（${effects}）`;
    }).join("；");
    const diskData = collectionCatalog.disks.get(recordId(chef.disk));
    const disk = diskData ? [
      `盘级 ${level}${jades ? " · " + jades : ""}`,
      suits ? `成套 ${suits}` : "",
    ].filter(Boolean).join("\n") : "";
    const pointsText = aura ? `${entry.points} ＋ ${aura}（队内）` : String(entry.points);
    const auraText = teamAura ? `\n提供队内 +${teamAura}/人` : "";
    const suitDelta = suits ? collectionSuitDelta(collectionCatalog, entry, activeJob) : null;
    const suitContributions = suitDelta ? [
      suitDelta.points ? `${job.mode === "condiment" ? "口味点" : "采集点"} +${suitDelta.points}` : "",
      suitDelta.material ? `素材 ${signedPoints(suitDelta.material)}` : "",
      suitDelta.critical ? `概率折算 ${signedPoints(suitDelta.critical)}` : "",
      suitDelta.condiment !== suitDelta.condimentThreeStar ? `调料加成 ${signedPoints(suitDelta.condiment - suitDelta.condimentThreeStar)}` : "",
      suitDelta.condimentThreeStar ? `三火调料产量提升 ${signedPoints(suitDelta.condimentThreeStar)}` : "",
    ].filter(Boolean) : [];
    const gainText = [
      material ? `素材 ${signedPoints(material)}` : "",
      critical ? `概率折算 ${signedPoints(critical)}` : "",
      entry.yongzhengBonus ? `独立产量倍率 ×${yieldNumber(1 + entry.yongzhengBonus / 100)}` : "",
      condiment !== condimentThreeStar ? `调料加成 ${signedPoints(condiment - condimentThreeStar)}` : "",
      condimentThreeStar ? `三火调料产量提升 ${signedPoints(condimentThreeStar)}` : "",
      suitContributions.length ? `其中套装 · ${suitContributions.join("、")}` : "",
    ].filter(Boolean).join("\n");
    const row = document.createElement("tr");
    const values = [chef.name, pointsText + auraText, equip?.name || "", disk, gainText, signedPoints(entry.score)];
    for (const [column, value] of values.entries()) {
      const td = renderCell(value);
      td.classList.add("guide-cell-wrap");
      const chefLocked = collectionChefLocked(collectionResult, loadouts[index]);
      if ((column === 0 && !chefLocked) || column === 2 || (column === 3 && diskData)) {
        const type = column === 0 ? "chef" : column === 2 ? "equip" : "jade";
        td.append(collectionEditButton(collectionResult, index, type));
      }
      if (column === 0 && !locked) {
        const actions = document.createElement("div");
        actions.className = "collection-member-actions";
        actions.append(collectionPinButton(collectionResult, loadouts[index]), collectionRemoveButton(collectionResult, loadouts[index], index));
        td.append(actions);
      }
      row.append(td);
    }
    return row;
  }), ...collectionEmptyRows(Math.max(0, (job.people || (edited ? 5 : team.length)) - team.length)));
}

function renderCondimentEstimate(job, estimate) {
  const { cycles, draws, weight, technique, techniqueStage, stages, materials } = estimate;
  const map = harvestData.condiments[job.area];
  const flavorStages = condimentFlavors.map((flavor) => `${flavorNames[flavor]} ${stages[flavor.toLowerCase()]}`).join("、");
  byId("collection-condiment-note").textContent = `${techniqueNames[map.technique]} ${technique} 点（厨艺档 ${techniqueStage}） · 味型档 ${flavorStages}。按每 ${guideDuration(map.cycle)} 抽一次试算，${cycles} 个完整周期，通用加成结算后预计 ${yieldNumber(draws)} 抽，入池总权重 ${weight}。品质增产只计入对应品质，厨艺档效果待实测。`;
  byId("collection-condiment-rows").replaceChildren(...materials.map((item) => {
    const row = document.createElement("tr");
    row.append(...[{ text: item.name, detail: `ID ${item.id}` }, `${item.rarity} 火`, item.weight,
      `${yieldNumber(item.probability * 100)}%`, yieldNumber(item.average), yieldNumber(item.hourly)].map(renderCell));
    return row;
  }));
}

function showCollectionBreakdown(summary, job) {
  const list = document.createElement("ul");
  for (const entry of summary.team) {
    const item = document.createElement("li");
    const name = document.createElement("strong");
    name.textContent = entry.chef.name;
    const terms = entry.criticalTerms.map(({ chance, value }) => `${yieldNumber(chance)}% × ${signedPoints(value)}`);
    const parts = [`固定素材 ${signedPoints(entry.material)}`];
    if (terms.length) parts.push(`概率（${terms.join(" ＋ ")} = ${signedPoints(entry.critical)}）`);
    if (entry.timeReduction) parts.push(`采集时间 −${yieldNumber(entry.timeReduction)}%`);
    if (entry.yongzhengBonus) parts.push(`独立产量倍率 ×${yieldNumber(1 + entry.yongzhengBonus / 100)}`);
    if (entry.condiment !== entry.condimentThreeStar) parts.push(`调料加成 ${signedPoints(entry.condiment - entry.condimentThreeStar)}`);
    if (entry.condimentThreeStar) parts.push(`三火调料产量提升 ${signedPoints(entry.condimentThreeStar)}`);
    item.append(name, ` ${parts.join(" ＋ ")} → ${signedPoints(entry.score)}`);
    list.append(item);
  }
  if (summary.baseTraining) {
    const item = document.createElement("li");
    item.textContent = `账号采集基修 ${signedPoints(summary.baseTraining)}（整队计入一次）`;
    list.append(item);
  }
  const total = document.createElement("p");
  const contributions = summary.team.map((entry) => signedPoints(entry.score));
  if (summary.baseTraining) contributions.push(`${signedPoints(summary.baseTraining)} 基修`);
  total.textContent = `期望采集加成 ${contributions.join(" ＋ ")} = ${signedPoints(summary.bonuses.score)}`;
  const panel = byId("collection-breakdown");
  const rule = document.createElement("p");
  rule.textContent = "采集页显示按原始耗时向下取整。结算顺序为基础产量（保留小数）→ 采集加成后取整 → 雍正后取整 → 月卡后取整。每步向下取整，未生效的倍率按 1 计算。";
  panel.replaceChildren(list, total, rule);
  if (summary.yield && (job.mode === "veg" || job.mode === "condiment")) {
    const details = document.createElement("details");
    const heading = document.createElement("summary");
    heading.textContent = job.mode === "veg" ? "各食材结算过程（份）" : "各调料结算过程（抽）";
    details.append(heading);
    details.addEventListener("toggle", () => {
      if (!details.open || details.childElementCount > 1) return;
      for (const item of summary.yield.materials) {
        const line = document.createElement("p");
        line.style.whiteSpace = "pre-line";
        line.textContent = item.name + "\n" + settlementText(item.scenarios);
        details.append(line);
      }
    });
    panel.append(details);
  }
  if (summary.yield && job.mode !== "condiment") {
    const estimate = summary.yield;
    const calculation = document.createElement("p");
    if (job.mode === "jade") {
      const interpolation = estimate.interpolated != null && summary.points !== estimate.stage
        ? `档间线性插值对照为 ${estimate.interpolated} 片。` : "";
      calculation.textContent = `${estimate.name} · ${estimate.stage} 点档每片 ${estimate.cycle} 秒。结算过程 ${settlementText(estimate.scenarios)}，期望 ${yieldNumber(estimate.average)} 片。${interpolation}`;
    } else {
      const seasonal = job.season ? "四个季节各按 7 天加权。" : "";


      calculation.textContent = `以满仓时长除以调整后的单份耗时得到含季节减免的基础产量。${seasonal}暴击按概率加权。时产按采集时长折算，冷却单独列示。`;
    }
    panel.append(calculation);
  }
  if (job.material && !summary.invalidMembers.length) panel.append(renderPriorityHarvest(summary, job));
}

function renderPriorityHarvest(summary, job) {
  const section = document.createElement("details");
  section.className = "priority-harvest";
  const heading = document.createElement("summary");
  heading.textContent = `优先食材 · ${job.material}计算过程`;
  section.append(heading);
  const steps = priorityHarvestCalculation(job, summary.points, summary.team.length, summary.bonuses);
  if (!steps) {
    const notice = document.createElement("p");
    const material = job.map.materials.find(({ name }) => name === job.material);
    notice.textContent = `此食材需地图 ${material.unlock} 级和 ${material.skill} 点。`;
    section.append(notice);
    return section;
  }
  if (steps.timed) {
    const note = document.createElement("p");
    const yongzheng = summary.bonuses.yongzhengBonus ? `，雍正独立倍率 ×${yieldNumber(1 + summary.bonuses.yongzhengBonus / 100)}` : "";
    note.textContent = `基础耗时 ${steps.cycle} 秒/份。固定素材加成 ${signedPoints(summary.bonuses.material)}，月卡${job.monthly ? "独立倍率 ×1.1" : "关闭"}${yongzheng}。`;
    const list = document.createElement("ul");
    for (const scenario of steps.scenarios) {
      const item = document.createElement("li");
      const season = scenario.season ? `季节 ${scenario.season}，` : "";
      item.textContent = `${season}单份耗时 ${yieldNumber(scenario.unitSeconds)} 秒，暴击增量 ${signedPoints(scenario.critical)}（${yieldNumber(scenario.probability * 100)}%），结算 ${settlementText([scenario])} 份。`;
      list.append(item);
    }
    const rate = document.createElement("p");
    rate.textContent = `加权满仓期望 ${yieldNumber(steps.average)} 份，折合 ${yieldNumber(summary.goalRate)} 份/小时。`;
    section.append(note, list, rate);
    return section;
  }
  const { base, seasons, average } = steps;
  const seasonal = seasons.length > 1;
  const number = (value) => String(Number(value.toFixed(10)));
  const percent = (value) => `${number(value)}%`;
  const sum = (values) => values.join(" ＋ ") || "0%";
  const fixed = summary.team.filter(({ material }) => material).map(({ chef, material }) => `${chef.name} ${percent(material)}`);
  if (summary.baseTraining) fixed.push(`账号基修 ${percent(summary.baseTraining)}`);
  const critical = summary.team.flatMap(({ chef, criticalTerms }) => criticalTerms.filter(({ value }) => value)
    .map(({ chance, value }) => `${chef.name} · 触发概率 ${percent(chance)} · 触发时追加 ${signedPoints(value)}`));
  const seconds = collectionHours(job.map.time[summary.team.length - 1], summary.bonuses.timeReduction);
  const threshold = job.map.materials.find(({ name }) => name === job.material).skill;
  const labels = ["下限", "上限"];
  const seasonRows = seasons.flatMap(({ addition, days, afterSeason, scenarios, average: seasonAverage }) => {
    const title = seasonal ? (addition ? "加成季" : "普通季") : "";
    return [
      seasonal && [`${title} · ${days} 天`,
        ...labels.map((label, i) => `${label} = ${base[i]} ＋ ${addition} = ${afterSeason[i]} 份`)],
      ...scenarios.map(({ bonus, probability, totalBonus, beforeSkillRounding, afterSkill, beforeMonthlyRounding, final,
        average: scenarioAverage }) => {
        const multiplier = (100 + totalBonus) / 100;
        const label = critical.length === 1 ? (bonus ? "暴击" : "不暴击")
          : critical.length ? `暴击增量 ${signedPoints(bonus)}` : "无暴击加成";
        return [`${title && title + " · "}${label}（概率 ${percent(probability * 100)}）`,
          `采集倍率 = 1 ＋ ${percent(summary.bonuses.material)} ＋ ${percent(bonus)} = ${number(multiplier)}`,
          ...labels.map((side, i) => `${side} = ⌈max(0, ${afterSeason[i]} × ${number(multiplier)})⌉ = ⌈${number(beforeSkillRounding[i])}⌉ = ${afterSkill[i]} 份`),
          ...(job.monthly ? labels.map((side, i) => `月卡后${side} = ⌈${afterSkill[i]} × 1.1⌉ = ⌈${number(beforeMonthlyRounding[i])}⌉ = ${final[i]} 份`) : []),
          `该情况单次平均 = (${final[0]} ＋ ${final[1]}) ÷ 2 = ${number(scenarioAverage)} 份`];
      }),
      [`${title && title + " · "}按概率加权单次平均`,
        `单次期望 = ${scenarios.map(({ average, probability }) => `${number(average)} × ${percent(probability * 100)}`).join(" ＋ ")} = ${number(seasonAverage)} 份`],
    ];
  });
  const rows = [
    ["查基础产量", `${job.area} · ${summary.team.length} 人 · 当前 ${summary.points} 点 · 此食材需 ${threshold} 点`,
      `图鉴的单次基础下限 = ${base[0]} 份，基础上限 = ${base[1]} 份`],
    ["查固定加成和暴击条件",
      `固定加成 = ${sum(fixed)} = ${percent(summary.bonuses.material)}`,
      ...critical],
    ...seasonRows,
    seasonal && ["按季节天数加权",
      `周期单次期望 = (${seasons.map(({ average, days }) => `${number(average)} × ${days}`).join(" ＋ ")}) ÷ ${harvestSeasonCycleDays} = ${number(average)} 份`],
    ["换算每小时产量",
      `单次耗时 = ${seconds} 秒（${guideDuration(seconds)}）= ${seconds} ÷ 3600 小时`,
      `每小时 = ${number(average)} ÷ (${seconds} ÷ 3600) ${summary.goalRate === Number(yieldNumber(summary.goalRate)) ? "=" : "≈"} ${yieldNumber(summary.goalRate)} 份/小时`],
  ];
  const list = document.createElement("ol");
  for (const [title, ...formulas] of rows.filter(Boolean)) {
    const item = document.createElement("li");
    const caption = document.createElement("strong");
    caption.textContent = title;
    item.append(caption);
    for (const formula of formulas) {
      const line = document.createElement("span");
      line.textContent = formula;
      item.append(line);
    }
    list.append(item);
  }
  const note = document.createElement("p");
  const estimate = summary.yield.materials.find(({ name }) => name === job.material);
  const independence = critical.length > 1 ? "多项暴击按各自独立触发估算，相同增量的概率合并。" : "";
  note.textContent = `⌈x⌉ 表示向上取整。${independence}食材表的单次范围为所有可发生情况中的最小值到最大值（${estimate.minimum}–${estimate.maximum} 份）。`;
  section.append(list, note);
  return section;
}
