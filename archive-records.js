"use strict";

function recordId(value) {
  if (typeof value !== "number" && typeof value !== "string") return null;
  const id = Number(value);
  return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function recordStatus(value) {
  if ([true, 1, "1", "是", "true"].includes(value)) return true;
  if ([false, 0, "0", "否", "false"].includes(value)) return false;
  return null;
}

function archiveRecords(entries) {
  const records = new Map();
  for (const entry of Array.isArray(entries) ? entries : []) {
    const id = recordId(entry?.id);
    if (id) records.set(id, entry);
  }
  return [...records.entries()];
}
