"use strict";

const amberEditor = byId("amber-editor");
const amberEditorSearch = byId("amber-editor-search");
const amberEditorOptions = byId("amber-editor-options");
const chefProfileEditor = byId("chef-profile-editor");
const chefProfilePoints = byId("chef-profile-points");
const chefProfileEquip = byId("chef-profile-equip");
const chefProfileSearch = byId("chef-profile-equip-search");
const chefProfileLevel = byId("chef-profile-level");
const chefProfileTrained = byId("chef-profile-trained");
let editedSlot;
let editedProfile;

function suitNameForAmber(amber) {
  return amberCatalog.amberSuits.get(amber?.amberSuitId)?.name || "";
}

function previewAmberEdit() {
  const jade = amberCatalog.ambers.get(recordId(amberEditorOptions.value));
  byId("amber-editor-save").disabled = !jade;
  byId("amber-editor-preview").textContent = jade
    ? [jadeDescription(amberCatalog, jade, archiveLevel(editedSlot.record) || 1), suitNameForAmber(jade)].filter(Boolean).join(" · ")
    : "没有符合条件的遗玉。";
}

function filterAmberOptions(selected = amberEditorOptions.value) {
  const terms = normalizedText(amberEditorSearch.value).trim().split(/\s+/).filter(Boolean);
  const matches = [...amberCatalog.ambers.values()].filter((jade) => {
    if (editedSlot.color && jade.type !== editedSlot.color) return false;
    const name = normalizedText([jade.name, jade.amberId, suitNameForAmber(jade)].join(" "));
    return terms.every((term) => name.includes(term));
  });
  amberEditorOptions.replaceChildren(...matches.map((jade) => {
    const suit = suitNameForAmber(jade);
    return new Option(`${jade.name} · ${diskColors[jade.type] || ""}${suit ? " · " + suit : ""}`, jade.amberId);
  }));
  if (matches.some((jade) => String(jade.amberId) === String(selected))) amberEditorOptions.value = String(selected);
  else amberEditorOptions.selectedIndex = matches.length ? 0 : -1;
  previewAmberEdit();
}

function openAmberEditor(chef, record, index, color) {
  editedSlot = { chef, record, index, color };
  const current = recordId(record.ambers?.[index]);
  byId("amber-editor-title").textContent = `${chef.name} · ${color ? diskColors[color] + "孔" : "万能孔"}`;
  byId("amber-editor-note").textContent = color ? "换装用于当前网页的档案和配队。"
    : "为此孔配玉会按已突破试算。换装用于当前网页的档案和配队。";
  byId("amber-editor-remove").disabled = !current;
  amberEditorSearch.value = "";
  filterAmberOptions(current);
  amberEditor.showModal();
  amberEditorSearch.focus();
}

function saveAmberEdit(jadeId) {
  const { chef, record, index, color } = editedSlot;
  const jade = amberCatalog.ambers.get(jadeId);
  if (jadeId && (!jade || (color && jade.type !== color))) return;
  const ambers = Array.isArray(record.ambers) ? record.ambers.slice() : [];
  while (ambers.length <= index) ambers.push(0);
  ambers[index] = jadeId || 0;
  amberEditor.close();
  updateArchiveChef(chef.chefId, { ambers }, amberCatalog);
  byId(`change-amber-${chef.chefId}-${index}`)?.focus();
}

function renderChefProfileEquipment() {
  const search = normalizedText(chefProfileSearch.value).trim();
  const selected = editedProfile.equip;
  const equipment = [...amberCatalog.equips.values()].filter((item) => item.equipId === selected
    || normalizedText(`${item.name} ${item.equipId} ${item.galleryId ?? ""}`).includes(search));
  const options = equipment.map((item) => new Option(item.name, String(item.equipId)));
  if (selected && !amberCatalog.equips.has(selected)) options.unshift(new Option(`厨具 #${selected}`, String(selected)));
  chefProfileEquip.replaceChildren(new Option("未装备", "0"), ...options);
  chefProfileEquip.value = String(selected);
}

function updateChefProfileEquipmentNote() {
  const note = byId("chef-profile-equip-note");
  const holder = collectionEquipBit(editedProfile.equip)
    && archiveRecords(currentArchive?.chefs).find(([id, chef]) => id !== editedProfile.chef.chefId
      && recordId(chef.equip) === recordId(editedProfile.equip));
  note.textContent = holder
    ? `保存后会将${amberCatalog.equips.get(editedProfile.equip)?.name || "该唯一厨具"}从${amberCatalog.chefs.get(holder[0])?.name || "另一位厨师"}转到当前厨师。` : "";
  note.hidden = !holder;
}

function chefDiskLevelOptions(disk, level) {
  const maxLevel = disk?.maxLevel ?? 0;
  const levels = Array.from({ length: maxLevel }, (_, index) => new Option(`${index + 1} 级`, index + 1));
  if (level > maxLevel) levels.push(new Option(`${level} 级（档案值）`, level));
  const fallback = levels.length ? "未设置（按 1 级）" : "无盘级数据";
  return [new Option(fallback, "0"), ...levels];
}

function openChefProfile(chef, record, disk, equipment = false) {
  const saved = chefWithGatheringPoints(chef, record.gatherPoints);
  editedProfile = { chef, equip: recordId(record.equip) || 0,
    opener: `${equipment ? "change-chef-equip" : "change-chef"}-${chef.chefId}` };
  byId("chef-profile-title").textContent = `${chef.name} · 厨师配置`;
  chefProfilePoints.replaceChildren(...Object.entries(gatherFields).map(([field, title]) => {
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.type = "number";
    input.min = "0";
    input.max = String(maxGatheringPoints);
    input.step = "1";
    input.required = true;
    input.name = field;
    input.value = String(Number(saved[field]) || 0);
    label.append(title, input);
    return label;
  }));
  const level = archiveLevel(record);
  chefProfileLevel.replaceChildren(...chefDiskLevelOptions(disk, level));
  chefProfileLevel.value = String(level ?? 0);
  chefProfileLevel.disabled = chefProfileLevel.options.length === 1;
  chefProfileTrained.value = recordStatus(record.ult) === true ? "yes" : "no";
  chefProfileTrained.disabled = !chefTrainingSkills(amberCatalog, chef).length;
  chefProfileSearch.value = "";
  renderChefProfileEquipment();
  updateChefProfileEquipmentNote();
  chefProfileEditor.showModal();
  (equipment ? chefProfileSearch : chefProfilePoints.querySelector("input")).focus();
}

amberEditorSearch.addEventListener("input", () => filterAmberOptions());
amberEditorOptions.addEventListener("change", previewAmberEdit);
byId("amber-editor-cancel").addEventListener("click", () => amberEditor.close());
byId("amber-editor-remove").addEventListener("click", () => saveAmberEdit(0));
byId("amber-editor-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const id = recordId(amberEditorOptions.value);
  if (id) saveAmberEdit(id);
});
chefProfileSearch.addEventListener("input", renderChefProfileEquipment);
chefProfileEquip.addEventListener("change", () => {
  editedProfile.equip = Number(chefProfileEquip.value);
  updateChefProfileEquipmentNote();
});
byId("chef-profile-cancel").addEventListener("click", () => chefProfileEditor.close());
byId("chef-profile-reset").addEventListener("click", () => {
  for (const input of chefProfilePoints.querySelectorAll("input")) input.value = String(Number(editedProfile.chef[input.name]) || 0);
});
byId("chef-profile-form").addEventListener("submit", (event) => {
  event.preventDefault();
  if (!event.target.reportValidity()) return;
  const { chef, equip, opener } = editedProfile;
  const changed = [...chefProfilePoints.querySelectorAll("input")]
    .filter((input) => input.valueAsNumber !== (Number(chef[input.name]) || 0))
    .map((input) => [input.name, input.valueAsNumber]);
  chefProfileEditor.close();
  const level = chefProfileLevel.disabled ? {} : { dlv: Number(chefProfileLevel.value) };
  const training = chefProfileTrained.disabled ? {} : { ult: chefProfileTrained.value === "yes" };
  updateArchiveChef(chef.chefId, { equip, ...level, ...training, gatherPoints: Object.fromEntries(changed) }, amberCatalog);
  byId(opener)?.focus();
});
