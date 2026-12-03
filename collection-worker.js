"use strict";

importScripts("archive-records.js", "collection-model.js", "collection-yield.js", "collection-loadouts.js",
  "collection-search.js", "collection-joint-search.js");

self.onmessage = async ({ data }) => {
  try {
    const result = await solveCollectionJobs(data, (step, area) => {
      self.postMessage({ step, area });
      return true;
    });
    self.postMessage({ result });
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
