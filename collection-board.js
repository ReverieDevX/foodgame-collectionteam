"use strict";

function zoneButton(label, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "button secondary";
  button.textContent = label;
  button.addEventListener("click", onClick);
  return button;
}

function collectionZoneStats(result) {
  const { summary, job } = result;
  if (summary.invalidMembers.length) return [`不可采集 · ${summary.invalidMembers.map(({ chef }) => chef.name).join("、")}缺少本区采集点`,
    result.locked && "已锁定"].filter(Boolean);
  const unit = collectionModes[job.mode].unit;
  const points = job.target ? `${summary.points} / ${job.target} 点` : `${summary.points} 点`;
  const { score, condiment, condimentThreeStar } = summary.bonuses;
  const output = job.mode === "condiment" ? [
    summary.yield && `调料总期望 ${yieldNumber(summary.yield.average)} 份/满仓`,
    `采集加成 ${signedPoints(score - condiment)}`,
    `调料加成 ${signedPoints(condiment - condimentThreeStar)}`,
    `三火调料产量提升 ${signedPoints(condimentThreeStar)}`,
  ] : [job.mode === "jade" ? summary.yield && `${yieldNumber(summary.yield.hourly)} ${unit}/小时`
    : `采集加成 ${signedPoints(score)}`];
  const season = summary.yield?.seasonBonus;
  const equipment = result.gear === "regional" && summary.team.flatMap((entry) => {
    if (!entry.equip || collectionChefLocked(result, entry)) return [];
    const bare = collectionMetric(collectionCatalog, entry.chef, { ...entry, equip: null }, job);
    const difference = entry.points - bare.points;
    return [`${entry.chef.name}用${entry.equip.name}${difference ? `（${job.label} ${difference > 0 ? "+" : ""}${difference} 点）` : ""}`];
  });
  return [points, ...output, job.material && `${job.material} ${yieldNumber(summary.goalRate)} 份/小时`,
    equipment?.length && equipment.join("、"),
    season && `加成季基础 +${season} ${unit}/次`, job.monthly && "月卡 ×1.1",
    result.locked && !collectionTeamMeetsTarget(job, summary) && "锁定队伍未达标",
    result.locked && "已锁定", result.pinsOnly && "仅保留已锁厨师",
    result.pinsOnly && collectionUnassignedNote(result)].filter(Boolean);
}

function collectionUnassignedNote(result) {
  if (!result) return "尚未查询";
  if (result.edited) return "队伍已清空";
  const { unassigned, job } = result;
  if (!unassigned) return "当前条件下没有队伍";
  if (unassigned.reason === "stopped") return "停止时的方案尚未安排本区";
  if (unassigned.reason === "allocation") {
    return "本区可单独达标，本次联合方案未安排";
  }
  const { points, people } = unassigned;
  if (!people) return job.mode === "jade" ? "当前配装下没有可用且采集属性匹配的厨师" : "当前条件下没有可用厨师";
  const target = job.mode === "jade" ? Math.max(jadeStages[0], job.target) : job.target;
  const shortage = [
    people < job.people && `参考队伍 ${people}/${job.people} 人`,
    points < target && `未达档位 ${yieldNumber(points)}/${target} 点`,
  ].filter(Boolean);
  return shortage.join(" · ") || "当前条件下没有满足目标的队伍";
}

function collectionMemberGear(entry, suits) {
  const counts = new Map();
  for (const jade of entry.ambers.filter(Boolean)) counts.set(jade.name, (counts.get(jade.name) || 0) + 1);
  const names = (compact) => [...counts].map(([name, count]) => {
    const label = compact && name.length >= 3 ? name.replace(/陨$/, "") : name;
    return count === 1 ? label : `${label}×${count}`;
  });
  const short = names(true);
  return {
    equipment: entry.equip?.name || "无厨具",
    jades: [names(false).join("、") || "无遗玉", short.join("、") || "无遗玉",
      (short[0] || "无遗玉") + (short.length > 1 ? ` +${short.length - 1}种` : "")],
    sets: suits.map(({ name }) => name).join("、"),
  };
}

const collectionGearObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver((entries) => {
  for (const { target } of entries) {
    const jade = target.querySelector(".collection-member-jades");
    for (const name of jade.collectionNames) {
      jade.textContent = name;
      if ([...target.children].every((label) => label.scrollWidth <= label.clientWidth)) break;
    }
  }
});

function renderCollectionMemberGear(entry, suits) {
  const { equipment, jades, sets } = collectionMemberGear(entry, suits);
  const fullText = [`厨具 ${equipment}`, `遗玉 ${jades[0]}`, sets && `套装 ${sets}`].filter(Boolean).join("\n");
  const summary = document.createElement("div");
  summary.className = "collection-member-gear";
  const button = zoneButton("", () => {
    byId("collection-member-gear-title").textContent = `${entry.chef.name}的配装`;
    byId("collection-member-gear-detail").textContent = fullText;
    byId("collection-member-gear-dialog").showModal();
  });
  button.className = "collection-member-gear-button";
  button.setAttribute("aria-label", `查看${entry.chef.name}的完整配装`);
  button.title = fullText;
  const equipmentText = document.createElement("span");
  const jadeText = document.createElement("span");
  equipmentText.textContent = equipment;
  jadeText.className = "collection-member-jades";
  jadeText.textContent = jades[0];
  jadeText.collectionNames = jades;
  button.append(equipmentText, jadeText);
  if (sets) {
    const setText = document.createElement("span");
    setText.className = "collection-member-suit";
    setText.textContent = sets;
    button.append(setText);
  }
  summary.append(button);
  collectionGearObserver?.observe(button);
  return summary;
}

function collectionZoneType(mode, data) {
  return mode === "veg" ? data[0] : mode;
}

function collectionZoneCaption(mode, data, area) {
  if (mode !== "condiment") return data.map((key) => gatherFields[key]).join("＋") + "类采集";
  const flavor = flavorNames[condimentFlavors[condimentSelections.get(area) ?? 0]];
  return `${techniqueNames[data[0]]}技法 · ${flavor ? flavor + "味" : "最高口味"}`;
}

function renderCollectionBoard() {
  collectionGearObserver?.disconnect();
  const mode = collectMode();
  const condiment = mode === "condiment";
  const rules = collectionModes[mode];
  const areas = rules.areas;
  byId("collection-zones").replaceChildren(...Object.entries(areas).map(([area, data]) => {
    const card = document.createElement("article");
    card.className = "collection-zone";
    card.dataset.area = area;
    card.dataset.type = collectionZoneType(mode, data);
    const key = collectionBoardKey(mode, area);
    const result = collectionBoards.get(key);
    const title = document.createElement("h3");
    title.textContent = area;
    if (mode === "jade") {
      title.className = "collection-jade-title";
      title.style.setProperty("--jade-title-tone", `var(--collection-jade-${jadeAreaTitleTones[area]})`);
    }
    const note = document.createElement("span");
    note.className = "collection-zone-type";
    note.textContent = collectionZoneCaption(mode, data, area);
    const caption = document.createElement("div");
    caption.className = "collection-zone-caption";
    caption.append(title, note);
    const header = document.createElement("header");
    header.className = "collection-zone-header";
    header.append(caption);
    card.append(header);
    if (condiment) {
      const select = document.createElement("select");
      select.setAttribute("aria-label", area + "目标调料");
      select.replaceChildren(...data[1].map((item, index) => new Option(item, String(index))));
      select.value = String(condimentSelections.get(area) ?? 0);
      select.disabled = collectionBusy || Boolean(result?.locked);
      select.addEventListener("change", () => setCondimentSelection(area, Number(select.value)));
      header.append(select);
    } else if (mode === "veg") {
      const label = document.createElement("label");
      label.className = "collection-zone-material";
      const select = document.createElement("select");
      select.setAttribute("aria-label", area + "优先食材");
      const materials = findVegMap(area)?.materials || [];
      select.replaceChildren(new Option("全部食材", ""), ...materials.map(({ name }) => new Option(name, name)));
      select.value = vegMaterialSelections.get(area) || "";
      select.disabled = collectionBusy || !materials.length;
      select.addEventListener("change", () => {
        if (select.value) vegMaterialSelections.set(area, select.value);
        else vegMaterialSelections.delete(area);
        collectionSettingsChanged("已更新该区域的优先食材，下次查询时使用。");
      });
      label.append("优先食材", select);
      caption.append(label);
    }
    const info = document.createElement("div");
    info.className = "collection-zone-info";
    if (result?.loadouts.length) {
      for (const value of collectionZoneStats(result)) {
        const chip = document.createElement("span");
        chip.textContent = value;
        info.append(chip);
      }
      if (result.locked) card.dataset.locked = "true";
    } else {
      info.textContent = collectionUnassignedNote(result);
    }
    const actions = document.createElement("div");
    actions.className = "collection-zone-actions";
    const query = zoneButton("单独查询", () => runCollection("single", area));
    query.disabled = collectionBusy || collectionState !== "ready" || Boolean(result?.locked);
    actions.append(query);
    if (result?.loadouts.length || result?.edited) {
      const view = zoneButton("查看详情", () => {
        viewCollectionZone(area);
        collectStatus.focus({ preventScroll: true });
        byId("collection-result-title").scrollIntoView({ block: "start" });
      });
      view.disabled = collectionBusy;
      actions.append(view);
      if (result.loadouts.length) {
        const lock = zoneButton(result.locked ? "解锁队伍" : "锁定队伍", () => toggleCollectionLock(result));
        lock.disabled = collectionBusy;
        actions.append(lock);
      }
    }
    card.append(info, actions);
    if (result?.loadouts.length) {
      const roster = document.createElement("section");
      roster.className = "collection-zone-roster";
      const header = document.createElement("div");
      header.className = "collection-roster-header";
      const heading = zoneButton("", () => {
        members.hidden = !members.hidden;
        if (members.hidden) collapsedCollectionZones.add(key);
        else collapsedCollectionZones.delete(key);
        heading.setAttribute("aria-expanded", String(!members.hidden));
      });
      heading.textContent = `队员（${result.loadouts.length} 人）`;
      const members = document.createElement("ul");
      members.className = "collection-zone-members";
      members.id = `collection-roster-${key}`;
      members.hidden = collapsedCollectionZones.has(key);
      heading.setAttribute("aria-controls", members.id);
      heading.setAttribute("aria-expanded", String(!members.hidden));
      const breakdown = document.createElement("table");
      breakdown.className = "collection-roster-breakdown";
      breakdown.id = `collection-roster-breakdown-${key}`;
      breakdown.hidden = true;
      const titles = breakdown.createTHead().insertRow();
      for (const title of ["厨师", "点数", "采集加成"]) {
        const cell = document.createElement("th");
        cell.scope = "col";
        cell.textContent = title;
        titles.append(cell);
      }
      const body = breakdown.createTBody();
      const toggle = zoneButton("▸ 点数与加成", () => {
        breakdown.hidden = !breakdown.hidden;
        toggle.setAttribute("aria-expanded", String(!breakdown.hidden));
        toggle.textContent = `${breakdown.hidden ? "▸" : "▾"} 点数与加成`;
      });
      toggle.setAttribute("aria-controls", breakdown.id);
      toggle.setAttribute("aria-expanded", "false");
      header.append(heading, toggle);
      for (const [index, entry] of result.loadouts.entries()) {
        const member = document.createElement("li");
        const name = document.createElement("strong");
        name.textContent = entry.chef.name;
        const origin = collectionChefOriginStyle(entry.chef);
        if (origin) {
          name.className = `collection-origin-${origin}`;
          name.title = origin === "gift" ? "仅限时礼包" : "限时礼包，也可从卡池或集市获得";
        }
        const stats = result.summary.team[index];
        const row = body.insertRow();
        row.insertCell().textContent = entry.chef.name;
        const points = row.insertCell();
        points.textContent = yieldNumber(stats.points);
        points.title = Object.entries(stats.stats).filter(([field]) => result.job.keys.includes(field))
          .map(([field, value]) => `${gatherFields[field] || result.job.label} ${value}`).join(" · ");
        const gain = row.insertCell();
        gain.textContent = signedPoints(stats.score);
        gain.title = result.job.mode === "condiment" ? "该厨师的调料相关加成合计" : "该厨师的期望采集加成";
        name.title ||= entry.chef.name;
        member.append(name, renderCollectionMemberGear(entry, stats.suits));
        const memberActions = document.createElement("div");
        memberActions.className = "collection-member-actions";
        memberActions.append(collectionEditButton(result, index, "equip", true));
        if (collectionCatalog.disks.has(recordId(entry.chef.disk))) memberActions.append(collectionEditButton(result, index, "jade", true));
        if (!result.locked) memberActions.append(collectionPinButton(result, entry));
        if (!collectionChefLocked(result, entry)) memberActions.append(collectionEditButton(result, index, "chef", true));
        if (!result.locked) memberActions.append(collectionRemoveButton(result, entry));
        memberActions.append(collectionExcludeButton(entry));
        member.append(memberActions);
        members.append(member);
      }
      roster.append(header, breakdown, members);
      card.append(roster);
    }
    return card;
  }));
  if (typeof saveCollectionDraft === "function") saveCollectionDraft();
}
