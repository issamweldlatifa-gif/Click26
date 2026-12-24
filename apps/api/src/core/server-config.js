"use strict";

const DEFAULT_API_PORT = 3001;

function apiBindHost(env = process.env) {
  // Production containers must listen on their service interface; local and
  // test processes stay on loopback unless explicitly run as production.
  return env.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1";
}

function apiPort(env = process.env) {
  const raw = env.PORT || env.API_PORT || String(DEFAULT_API_PORT);
  if (!/^\d+$/.test(String(raw))) {
    throw new Error("PORT or API_PORT must be an integer between 1 and 65535");
  }
  const port = Number(raw);
  if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT or API_PORT must be an integer between 1 and 65535");
  }
  return port;
}

module.exports = { apiBindHost, apiPort };
