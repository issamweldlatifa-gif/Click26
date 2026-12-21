"use strict";

function isDemoSkeletonEnabled(env = process.env) {
  return env.NODE_ENV === "development" && env.C26_ENABLE_DEMO_SKELETON === "1";
}

function apiBindHost(env = process.env) {
  return isDemoSkeletonEnabled(env) ? "127.0.0.1" : "0.0.0.0";
}

module.exports = { isDemoSkeletonEnabled, apiBindHost };
