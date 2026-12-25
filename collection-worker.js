"use strict";

importScripts("archive-records.js", "collection-harvest-data.js", "collection-yield.js", "collection-model.js", "collection-loadouts.js",
  "collection-search.js", "collection-joint-search.js");

self.onmessage = async ({ data }) => {
  try {
    const result = await solveCollectionJobs(data, (step, area) => {
      self.postMessage({ step, area });
      return true;
    }, (checkpoint) => self.postMessage({ checkpoint }));
    self.postMessage({ result });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
