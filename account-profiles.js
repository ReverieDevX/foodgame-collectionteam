"use strict";

const accountStorageKey = "baochao-account-profiles-v1";
const accountSelector = byId("account-profile");
const renameAccount = byId("account-rename");
const updateAccount = byId("account-update");
const allChefsButton = byId("account-all-chefs");
const fullTrainingButton = byId("account-full-training");
let accountStorageAvailable = true;
let accountBusy = false;
let accountCatalog;
let accountProfiles = { active: null, profiles: [] };

try {
  const saved = JSON.parse(localStorage.getItem(accountStorageKey));
  if (Array.isArray(saved?.profiles)) {
    accountProfiles = {
      active: saved.active,
      profiles: saved.profiles.filter((profile) => typeof profile?.id === "string" && typeof profile.name === "string"
        && Array.isArray(profile.archive?.chefs) && Array.isArray(profile.archive?.recipes)),
    };
  }
} catch {
  // A browser that blocks storage can still use profiles during this visit.
  accountStorageAvailable = false;
}

function activeAccountProfile() {
  return accountProfiles.profiles.find(({ id }) => id === accountProfiles.active);
}

function importedEquipmentStock(archive) {
  const counts = {};
  for (const [, record] of archiveRecords(archive?.chefs)) {
    const id = recordId(record.equip);
    if (id && recordStatus(record.got) === true) counts[id] = (counts[id] || 0) + 1;
  }
  return counts;
}

function accountEquipmentStock() {
  const profile = activeAccountProfile();
  if (!profile || currentArchiveIsDemo) return new Map();
  return new Map(Object.entries({ ...profile.importedEquipment, ...profile.equipmentStockOverrides })
    .map(([id, count]) => [Number(id), collectionEquipBit(id) ? Math.min(count, 1) : count]));
}

function setAccountEquipmentStock(id, count) {
  const profile = activeAccountProfile();
  if (!profile || currentArchiveIsDemo) return;
  profile.equipmentStockOverrides ||= {};
  if (count === undefined) delete profile.equipmentStockOverrides[id];
  else profile.equipmentStockOverrides[id] = count;
  saveAccountProfiles();
}

for (const profile of accountProfiles.profiles) profile.importedEquipment ??= importedEquipmentStock(profile.archive);

function saveAccountProfiles() {
  try {
    localStorage.setItem(accountStorageKey, JSON.stringify(accountProfiles));
    accountStorageAvailable = true;
  } catch {
    accountStorageAvailable = false;
  }
}

function showAccountSaved(message) {
  showStatus(accountStorageAvailable ? message : `${message} 浏览器暂时无法保存，刷新可能丢失这次改动。`,
    accountStorageAvailable ? "success" : "error");
}

function newAccountProfile(name, archive) {
  const profile = { id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`, name, archive,
    importedEquipment: importedEquipmentStock(archive) };
  accountProfiles.profiles.push(profile);
  accountProfiles.active = profile.id;
  return profile;
}

function accountArchiveView(profile, catalog) {
  if (!profile) return null;
  const { archive, allChefs, fullTraining } = profile;
  if (!catalog || (!allChefs && !fullTraining)) return archive;
  const records = new Map(archiveRecords(archive.chefs));
  for (const chef of catalog.chefs.values()) {
    const id = chef.chefId;
    const record = records.get(id);
    if (!allChefs && !record) continue;
    const owned = allChefs || recordStatus(record?.got) === true;
    records.set(id, {
      ...record, id, got: owned ? true : record?.got,
      ult: fullTraining && owned
        ? (record?.fullUlt !== false && chefTrainingSkills(catalog, chef).length > 0) : record?.ult ?? false,
    });
  }
  return { ...archive, chefs: [...records.values()], fullTraining: fullTraining === true };
}

function renderAccountControls() {
  const profile = currentArchiveIsDemo ? null : activeAccountProfile();
  const placeholder = new Option(currentArchiveIsDemo ? "正在查看示例" : "选择账号", "");
  placeholder.disabled = true;
  accountSelector.replaceChildren(placeholder, ...accountProfiles.profiles.map(({ id, name }) => new Option(name, id)));
  accountSelector.value = profile?.id ?? "";
  accountSelector.disabled = accountBusy || !accountProfiles.profiles.length;
  renameAccount.disabled = clearButton.disabled = updateAccount.disabled = accountBusy || !profile;
  submitButton.disabled = demoButton.disabled = allChefsButton.disabled = fullTrainingButton.disabled = accountBusy;
  codeInput.readOnly = accountBusy;
  allChefsButton.textContent = profile?.allChefs ? "恢复档案厨师" : "读取全厨师";
  fullTrainingButton.textContent = profile?.fullTraining ? "恢复档案修炼" : "读取全修炼";
  allChefsButton.setAttribute("aria-pressed", Boolean(profile?.allChefs));
  fullTrainingButton.setAttribute("aria-pressed", Boolean(profile?.fullTraining));
  if (profile) byId("archive-state").textContent = profile.name;
}

function renderActiveAccount(catalog = accountCatalog, eventName = "archivechange", trainingChanged = false) {
  showDashboard(accountArchiveView(activeAccountProfile(), catalog), catalog, false, eventName, trainingChanged);
  renderAccountControls();
}

function saveAccountChefChanges(chefId, currentRecord, changes, catalog) {
  const profile = activeAccountProfile();
  if (!profile) return false;
  accountCatalog ??= catalog;
  const records = new Map(archiveRecords(profile.archive.chefs));
  const record = records.get(chefId) ?? { id: chefId, got: false };
  const { ult, ...loadout } = changes;
  const edit = { ...record, ...loadout };
  const trainingChanged = typeof ult === "boolean" && ult !== recordStatus(currentRecord.ult);
  if (trainingChanged) edit[profile.fullTraining ? "fullUlt" : "ult"] = ult;
  if (collectionEquipBit(changes.equip)) {
    for (const [id, other] of records) {
      if (id !== chefId && recordId(other.equip) === recordId(changes.equip)) records.set(id, { ...other, equip: 0 });
    }
  }
  records.set(chefId, edit);
  profile.archive = { ...profile.archive, chefs: [...records.values()] };
  saveAccountProfiles();
  renderActiveAccount(catalog, "loadoutchange", trainingChanged);
  return true;
}

async function runAccountAction(action) {
  if (accountBusy) return;
  accountBusy = true;
  renderAccountControls();
  try {
    await action();
  } catch (error) {
    showStatus(error.message, "error");
  } finally {
    accountBusy = false;
    renderAccountControls();
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const code = codeInput.value.trim();
  if (!code || accountBusy) return;
  const profile = event.submitter === updateAccount && !currentArchiveIsDemo ? activeAccountProfile() : null;
  runAccountAction(async () => {
    showStatus("正在读取游戏档案…");
    const [data, catalog] = await Promise.all([requestArchive(code), loadCatalog()]);
    accountCatalog = catalog;
    const archive = {
      chefs: Array.isArray(data.chefs) ? data.chefs : [],
      recipes: Array.isArray(data.recipes) ? data.recipes : [],
      decorationEffect: data.decorationEffect,
    };
    if (profile) {
      Object.assign(profile, { archive, importedEquipment: importedEquipmentStock(data), allChefs: false, fullTraining: false });
    } else {
      let index = accountProfiles.profiles.length + 1;
      while (accountProfiles.profiles.some(({ name }) => name === `账号 ${index}`)) index++;
      newAccountProfile(`账号 ${index}`, archive);
    }
    codeInput.value = "";
    saveAccountProfiles();
    renderActiveAccount();
    showAccountSaved(catalog ? (profile ? "当前账号已更新。" : "已新增账号。") : "档案已导入，图鉴暂时无法加载。");
  });
});

function selectAccount(id) {
  return runAccountAction(async () => {
    accountProfiles.active = id;
    saveAccountProfiles();
    renderActiveAccount();
    if (!accountCatalog && activeAccountProfile()) {
      accountCatalog = await loadCatalog();
      if (accountCatalog) renderActiveAccount();
    }
    showAccountSaved(activeAccountProfile() ? "已打开本地档案。" : "请选择或新增账号。");
  });
}

accountSelector.addEventListener("change", () => selectAccount(accountSelector.value));
renameAccount.addEventListener("click", () => {
  const profile = activeAccountProfile();
  const name = prompt("输入账号名称", profile.name)?.trim().slice(0, 36);
  if (!name || name === profile.name) return;
  profile.name = name;
  saveAccountProfiles();
  renderAccountControls();
  showAccountSaved("账号已重命名。");
});
clearButton.addEventListener("click", () => {
  const profile = activeAccountProfile();
  if (!confirm(`移除本地账号「${profile.name}」和该账号的网页配置？`)) return;
  accountProfiles.profiles = accountProfiles.profiles.filter(({ id }) => id !== profile.id);
  selectAccount(accountProfiles.profiles[0]?.id ?? null);
});
demoButton.addEventListener("click", () => {
  showDemoArchive();
  renderAccountControls();
});

function toggleAccountCatalogMode(field) {
  return runAccountAction(async () => {
    if (!accountCatalog) showStatus("正在加载公开图鉴…");
    accountCatalog ??= await loadCatalog();
    if (!accountCatalog) throw new Error("图鉴暂时无法加载，请稍后重试。");
    const previous = !currentArchiveIsDemo && activeAccountProfile();
    const profile = previous || newAccountProfile("图鉴试算", { chefs: [], recipes: [] });
    const previousRoster = Boolean(profile.allChefs);
    profile[field] = !profile[field];
    if (profile[field] && field === "fullTraining" && !profile.archive.chefs.some(({ got }) => recordStatus(got) === true)) {
      profile.allChefs = true;
    }
    saveAccountProfiles();
    const sameRoster = previous && previousRoster === Boolean(profile.allChefs);
    renderActiveAccount(accountCatalog, sameRoster ? "loadoutchange" : "archivechange", true);
    showAccountSaved(field === "allChefs"
      ? (profile.allChefs ? "已读取全部图鉴厨师。" : "已恢复档案厨师。")
      : (profile.fullTraining ? "已读取全修炼。" : "已恢复档案修炼。"));
  });
}

allChefsButton.addEventListener("click", () => toggleAccountCatalogMode("allChefs"));
fullTrainingButton.addEventListener("click", () => toggleAccountCatalogMode("fullTraining"));
renderAccountControls();
if (activeAccountProfile()) selectAccount(accountProfiles.active);
