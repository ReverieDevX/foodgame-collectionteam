"use strict";

const collectionImageDialog = byId("collection-image-dialog");
const collectionImageForm = byId("collection-image-form");

function collectionImageGroups(modes) {
  return modes.map((mode) => {
    const { label, areas } = collectionModes[mode];
    const cards = Object.entries(areas).map(([area, data]) => ({
      area, type: collectionZoneType(mode, data), caption: collectionZoneCaption(mode, data),
      result: collectionBoards.get(collectionBoardKey(mode, area)),
    }));
    return { label, cards };
  });
}

function layoutCollectionImageCard(context, card, width, colors) {
  const { result } = card;
  const ready = Boolean(result?.loadouts.length);
  const job = result?.job;
  const caption = [card.caption, job?.material || job?.item].filter(Boolean).join(" · ");
  const stats = ready ? collectionZoneStats(result) : [
    result?.edited ? "队伍已清空" : result ? "当前条件下没有队伍" : "尚未查询",
  ];
  const chips = [];
  let x = 0;
  let y = 0;
  for (const text of stats) {
    const size = context.measureText(text).width + 16;
    if (x && x + size > width) {
      x = 0;
      y += 29;
    }
    chips.push({ text, x, y, size });
    x += size + 6;
  }
  const members = ready ? result.summary.team.map((entry) => {
    const { equipment, jades, sets } = collectionMemberGear(entry, entry.suits);
    const name = entry.chef.name;
    const remaining = width - context.measureText(name).width - 28;
    const format = (jade) => [equipment, jade, sets].filter(Boolean).join(" │ ");
    const gear = jades.map(format).find((line) => context.measureText(line).width <= remaining) || format(jades.at(-1));
    const origin = collectionChefOriginStyle(entry.chef);
    return { name, gear, color: colors.getPropertyValue("--collection-origin-" + origin).trim() || "#193d30" };
  }) : [];
  const rosterTop = 78 + y;
  return { ...card, caption, chips, members, rosterTop, height: rosterTop + (members.length ? 33 + members.length * 34 : 0),
    titleColor: colors.getPropertyValue("--collection-jade-" + jadeAreaTitleTones[card.area]).trim() || "#193d30",
    border: colors.getPropertyValue("--collection-zone-" + card.type).trim() };
}

function renderCollectionPlanImage(groups) {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw new Error("浏览器暂时无法生成图片。");
  const width = 1260;
  const padding = 24;
  const gap = 14;
  const cardWidth = (width - padding * 2 - gap) / 2;
  const inner = cardWidth - 32;
  const fonts = '"Microsoft YaHei", "PingFang SC", sans-serif';
  const colors = getComputedStyle(document.documentElement);
  context.font = "17px " + fonts;
  const sections = groups.map(({ label, cards }) => {
    const rows = [];
    for (let i = 0; i < cards.length; i += 2) {
      const pair = cards.slice(i, i + 2).map((card) => layoutCollectionImageCard(context, card, inner, colors));
      rows.push({ pair, height: Math.max(...pair.map((card) => card.height)) });
    }
    return { label, rows };
  });
  canvas.width = width;
  canvas.height = 100 + sections.reduce((sum, { rows }) => sum + 52 + rows.reduce((height, row) => height + row.height + gap, 0), 0);
  const fill = (color, x, y, w, h) => {
    context.fillStyle = color;
    context.fillRect(x, y, w, h);
  };
  const write = (text, x, y, size = 17, color = "#193d30", weight = 400, maxWidth) => {
    context.font = weight + " " + size + "px " + fonts;
    context.fillStyle = color;
    if (maxWidth === undefined) context.fillText(text, x, y);
    else context.fillText(text, x, y, maxWidth);
    return context.measureText(text).width;
  };
  fill("#fcfbf6", 0, 0, width, canvas.height);
  write("爆炒江湖 · 采集方案", padding, 55, 36, "#183b2e", 700);
  let top = 80;
  for (const { label, rows } of sections) {
    write(label, padding, top + 25, 27, "#183b2e", 700);
    top += 44;
    for (const { pair, height } of rows) {
      pair.forEach((card, index) => {
        const left = padding + index * (cardWidth + gap);
        const x = left + 16;
        fill(card.result?.locked ? "#e8f1e8" : "#f4f6f1", left, top, cardWidth, height);
        fill(card.border, left, top, cardWidth, 3);
        const titleWidth = write(card.area, x, top + 34, 24, card.titleColor, 700);
        write(card.caption, x + titleWidth + 12, top + 34, 17, "#476253");
        for (const chip of card.chips) {
          fill("#e5ede4", x + chip.x, top + 45 + chip.y, chip.size, 23);
          write(chip.text, x + chip.x + 8, top + 62 + chip.y);
        }
        const y = top + card.rosterTop;
        if (!card.members.length) return;
        fill("#d4ded4", x, y, inner, 1);
        write("▾ 队员（" + card.members.length + " 人）", x, y + 23, 17, "#193d30", 700);
        card.members.forEach((member, memberIndex) => {
          const row = y + 30 + memberIndex * 34;
          fill("#e4ede2", x, row, inner, 28);
          const nameWidth = write(member.name, x + 8, row + 20, 17, member.color, 700);
          const gearX = x + 18 + nameWidth;
          write(member.gear, gearX, row + 20, 17, "#476253", 400, x + inner - 8 - gearX);
        });
      });
      top += height + gap;
    }
    top += 8;
  }
  return canvas;
}

function collectionImageStatus(message) {
  const status = byId("collection-image-status");
  status.textContent = message;
  status.hidden = !message;
}

byId("collection-plan-export-image").addEventListener("click", () => {
  const mode = collectMode();
  for (const input of collectionImageForm.elements.mode) input.checked = input.value === mode;
  collectionImageStatus("");
  collectionImageDialog.showModal();
});

byId("collection-image-close").addEventListener("click", () => collectionImageDialog.close());

collectionImageForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const modes = new FormData(collectionImageForm).getAll("mode");
  const groups = collectionImageGroups(modes);
  if (!groups.length) {
    collectionImageStatus("至少选择一个采集区。");
    return;
  }
  if (!groups.some(({ cards }) => cards.some(({ result }) => result?.loadouts.length))) {
    collectionImageStatus("所选采集区还没有队伍，请先查询或加载方案。");
    return;
  }
  try {
    const canvas = renderCollectionPlanImage(groups);
    // Encode before the share call so mobile browsers can use the current tap.
    const data = canvas.toDataURL("image/png").split(",")[1];
    if (!data) throw new Error("图片生成失败，请减少导出区域后再试。");
    const bytes = Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
    const file = new File([bytes], "爆炒江湖-采集方案.png", { type: "image/png" });
    const shared = { files: [file] };
    if (matchMedia("(pointer: coarse), (max-width: 760px)").matches && navigator.canShare?.(shared)) {
      try {
        await navigator.share(shared);
        collectionImageDialog.close();
        return;
      } catch (error) {
        if (error.name === "AbortError") return;
      }
    }
    downloadCollectionFile(file, file.name);
    collectionImageDialog.close();
    collectionPlanFeedback("已发起 PNG 图片下载。");
  } catch (error) {
    collectionImageStatus(error.message);
  }
});
