"use strict";

const foodGuideArea = byId("food-guide-area");
const foodGuidePoints = byId("food-guide-points");
const foodGuideSeason = byId("food-guide-season");
const foodGuideMonthly = byId("food-guide-monthly");
const foodGuideColors = ["#a95c4a", "#4b7d81", "#587153", "#997b3e", "#73658e", "#aa744e"];
const foodGuideNoBonus = { material: 0, score: 0, criticalTerms: [] };

function renderCollectionFoodGuide() {
  const current = foodGuideArea.value;
  const areas = Object.keys(vegAreas).filter((area) => findVegMap(area));
  foodGuideArea.replaceChildren(...areas.map((area) => new Option(area, area)));
  if (areas.includes(current)) foodGuideArea.value = current;
  foodGuideArea.disabled = !areas.length;
  renderFoodGuideData();
}

function renderFoodGuideData() {
  const map = findVegMap(foodGuideArea.value);
  const status = byId("food-guide-status");
  const table = byId("food-guide-table");
  const chart = byId("food-guide-chart");
  if (!map) {
    chart.replaceChildren();
    table.hidden = true;
    status.textContent = "请选择采集地点。";
    return;
  }
  const points = Number.isFinite(foodGuidePoints.valueAsNumber) ? Math.max(0, foodGuidePoints.valueAsNumber) : Infinity;
  const job = { mode: "veg", map, season: foodGuideSeason.checked, monthly: foodGuideMonthly.checked };
  const groups = map.time.map((_, index) => collectionForecast({ ...job, level: index + 1 }, points, 1, foodGuideNoBonus));
  const materials = map.materials.map(({ name, skill }, index) => ({ name, skill, color: foodGuideColors[index % foodGuideColors.length] }));
  const durations = map.time.map((seconds, index) => `${index + 1} 级 · ${guideDuration(seconds)}`);
  status.textContent = !groups.some(Boolean) ? "该采集点数尚未解锁食材。"
    : job.season ? `按四季各 ${harvestSeasonDays} 天加权，时产按满仓采集时长折算。` : "时产按满仓采集时长折算。";
  table.hidden = false;
  renderFoodGuideChart(chart, durations, groups, materials);
  byId("food-guide-columns").replaceChildren(...["食材", ...durations].map((label) => {
    const header = document.createElement("th");
    header.scope = "col";
    header.textContent = label;
    return header;
  }));
  byId("food-guide-rows").replaceChildren(...map.materials.map(({ name, skill, unlock }) => {
    const row = document.createElement("tr");
    const header = document.createElement("th");
    header.scope = "row";
    header.textContent = name;
    const threshold = document.createElement("span");
    threshold.className = "item-id";
    threshold.textContent = `${unlock} 级 · ${skill} 点解锁`;
    header.append(threshold);
    row.append(header);
    for (const group of groups) {
      const material = group?.materials.find((item) => item.name === name);
      const cell = !material ? "—" : {
        text: `${yieldNumber(material.hourly)} 份/小时`,
        detail: `页面显示 ${material.displayed} 份 · 结算 ${material.minimum}–${material.maximum} 份/满仓`,
      };
      row.append(renderCell(cell));
    }
    return row;
  }));
}

function renderFoodGuideChart(chart, durations, groups, materials) {
  const legend = document.createElement("div");
  legend.className = "food-guide-legend";
  const colors = new Map(materials.map(({ name, color }) => [name, color]));
  for (const { name, color } of materials) {
    const key = document.createElement("span");
    key.style.setProperty("--material-color", color);
    key.textContent = name;
    legend.append(key);
  }
  const maxRate = Math.max(1, ...groups.map((group) => group?.hourly || 0));
  chart.replaceChildren(legend, ...groups.map((group, index) => {
    const row = document.createElement("div");
    row.className = "food-guide-bar-row";
    const label = document.createElement("span");
    label.textContent = durations[index];
    const bar = document.createElement("div");
    bar.className = "food-guide-bar";
    for (const item of group?.materials || []) {
      const segment = document.createElement("span");
      segment.style.backgroundColor = colors.get(item.name);
      segment.style.width = `${item.hourly / maxRate * 100}%`;
      segment.title = `${item.name} ${yieldNumber(item.hourly)} 份/小时`;
      bar.append(segment);
    }
    const total = document.createElement("strong");
    total.textContent = `${yieldNumber(group?.hourly || 0)} 份/小时`;
    row.append(label, bar, total);
    return row;
  }));
}

foodGuideArea.addEventListener("change", renderFoodGuideData);
foodGuidePoints.addEventListener("input", renderFoodGuideData);
foodGuideSeason.addEventListener("change", renderFoodGuideData);
foodGuideMonthly.addEventListener("change", renderFoodGuideData);
byId("collection-food-guide-link").addEventListener("click", () => {
  const guide = byId("collection-food-guide");
  if (findVegMap(collectArea.value)) foodGuideArea.value = collectArea.value;
  renderFoodGuideData();
  guide.open = true;
  guide.querySelector("summary").focus({ preventScroll: true });
  guide.scrollIntoView({ block: "start" });
});
