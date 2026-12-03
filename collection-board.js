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
  const unit = collectionModes[job.mode].unit;
  const points = job.target ? `${summary.points} / ${job.target} 点` : `${summary.points} 点`;
  const output = job.mode === "jade" ? summary.yield && `${yieldNumber(summary.yield.hourly)} ${unit}/小时`
    : `采集加成 ${signedPoints(summary.bonuses.score)}`;
  const season = summary.yield?.seasonBonus;
  return [points, output, job.material && `${job.material} ${yieldNumber(summary.goalRate)} 份/小时`,
    season && `加成季基础 +${season} ${unit}/次`, job.monthly && "月卡加成 +10%",
    result.locked && "已锁定", result.pinsOnly && "仅保留已锁厨师"].filter(Boolean);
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

function collectionZoneCaption(mode, data) {
  return mode === "condiment" ? techniqueNames[data[0]] + "技法" : data.map((key) => gatherFields[key]).join("＋") + "类采集";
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
    note.textContent = collectionZoneCaption(mode, data);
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
      info.textContent = result?.edited ? "队伍已清空" : result ? "当前条件下没有队伍" : "尚未查询";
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
      const roster = document.createElement("details");
      roster.className = "collection-zone-roster";
      roster.open = !collapsedCollectionZones.has(key);
      roster.addEventListener("toggle", () => {
        if (!roster.isConnected) return;
        if (roster.open) collapsedCollectionZones.delete(key);
        else collapsedCollectionZones.add(key);
      });
      const heading = document.createElement("summary");
      heading.textContent = `队员（${result.loadouts.length} 人）`;
      const members = document.createElement("ul");
      members.className = "collection-zone-members";
      for (const [index, entry] of result.loadouts.entries()) {
        const member = document.createElement("li");
        const name = document.createElement("strong");
        name.textContent = entry.chef.name;
        const origin = collectionChefOriginStyle(entry.chef);
        if (origin) {
          name.className = `collection-origin-${origin}`;
          name.title = origin === "gift" ? "仅限时礼包" : "限时礼包，也可从卡池或集市获得";
        }
        member.append(name, renderCollectionMemberGear(entry, result.summary.team[index]?.suits || []));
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
      roster.append(heading, members);
      card.append(roster);
    }
    return card;
  }));
  if (typeof saveCollectionDraft === "function") saveCollectionDraft();
}
