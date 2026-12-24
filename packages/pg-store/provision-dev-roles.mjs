// Development-only helper. It creates the NOLOGIN role that a service migration
// grants to, so `pnpm migrate:audit` succeeds on a fresh local database:
// audit 002 runs `GRANT USAGE ON SEQUENCE audit.audit_events_seq_seq TO c26_audit_app`
// and PostgreSQL refuses a GRANT whose target role does not exist yet.
//
// It is not a role model, a privilege design or a production step: it creates no
// credentials, changes no existing role and grants nothing. The disposable test
// databases get their roles from tests/postgres/provision.mjs instead.
import { pathToFileURL } from "node:url";
import pg from "pg";

// Closed list: roles a migration in this repository grants to.
export const MIGRATION_GRANTEES = Object.freeze(["c26_audit_app"]);

// The Core development database carries the commerce, identity and audit schemas.
const CONNECTION_VARIABLES = Object.freeze([
  "CORE_DATABASE_URL",
  "AUDIT_DATABASE_URL",
  "COMMERCE_DATABASE_URL",
  "IDENTITY_DATABASE_URL",
]);

function connectionString(env) {
  for (const name of CONNECTION_VARIABLES) if (env[name]) return env[name];
  throw new Error(`Set one of ${CONNECTION_VARIABLES.join(", ")} to the local Core database`);
}

export async function provisionDevRoles(env = process.env) {
  // Two explicit guards: the flag is an acknowledgement, and production stays out.
  if (env.C26_ALLOW_DEV_ROLE_SETUP !== "1") throw new Error("Set C26_ALLOW_DEV_ROLE_SETUP=1 to acknowledge development-only role provisioning");
  if (env.NODE_ENV === "production") throw new Error("Development-only: refusing to provision roles with NODE_ENV=production");
  const client = new pg.Client({ connectionString: connectionString(env) });
  await client.connect();
  try {
    for (const role of MIGRATION_GRANTEES) {
      const existing = await client.query("SELECT 1 FROM pg_roles WHERE rolname=$1", [role]);
      if (existing.rowCount) {
        console.log(`${role}: already exists, left untouched`);
        continue;
      }
      await client.query(`CREATE ROLE ${role} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT`);
      console.log(`${role}: created NOLOGIN with no privileges (a migration grants to it)`);
    }
  } finally {
    await client.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await provisionDevRoles();
