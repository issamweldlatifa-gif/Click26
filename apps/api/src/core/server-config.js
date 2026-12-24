"use strict";

const DEFAULT_API_PORT = 3001;

function apiBindHost(env = process.env) {
  // A local container needs an explicit interface override while the API stays
  // in development mode. Validate it so a typo cannot silently expose a port.
  if (env.API_BIND_HOST !== undefined) {
    if (!["127.0.0.1", "0.0.0.0"].includes(env.API_BIND_HOST)) {
      throw new Error("API_BIND_HOST must be 127.0.0.1 or 0.0.0.0");
    }
    return env.API_BIND_HOST;
  }

  // Production containers must listen on their service interface; local and
  // test processes stay on loopback by default.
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
