"use strict";

function isDemoSkeletonEnabled(env = process.env) {
  return env.NODE_ENV === "development" && env.C26_ENABLE_DEMO_SKELETON === "1";
}

function isIdentityExperimentEnabled(env = process.env) {
  return env.NODE_ENV === "development" && env.C26_ENABLE_IDENTITY_EXPERIMENT === "1";
}

module.exports = { isDemoSkeletonEnabled, isIdentityExperimentEnabled };
