"use strict";

class SkeletonError extends Error {
  constructor(code) {
    super(code);
    this.name = "SkeletonError";
    this.code = code;
  }
}

module.exports = { SkeletonError };
