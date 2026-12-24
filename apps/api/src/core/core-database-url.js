// One Supabase project carries the commerce, catalog, identity and audit schemas,
// so a deployment sets a single CORE_DATABASE_URL instead of four identical ones.
// A dedicated variable still wins: splitting a schema into its own database later
// needs configuration only, no code change. An empty result means "not configured",
// which the callers turn into a memory store (development) or a hard failure.
export const CORE_DATABASE_SCOPES = Object.freeze({
  commerce: "COMMERCE_DATABASE_URL",
  catalog: "CATALOG_DATABASE_URL",
  identity: "IDENTITY_DATABASE_URL",
  audit: "AUDIT_DATABASE_URL",
});

export function coreDatabaseUrl(scope, env = process.env) {
  const dedicated = CORE_DATABASE_SCOPES[scope];
  if (!dedicated) throw new Error("Unknown core database scope");
  return env[dedicated] || env.CORE_DATABASE_URL || "";
}
