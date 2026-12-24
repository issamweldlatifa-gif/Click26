// Hand-written types: the repository is JavaScript with checkJs and no allowJs,
// so a .js core unit imported by a .ts module would otherwise type as empty.
export type CoreDatabaseScope = "commerce" | "catalog" | "identity" | "audit";

export declare const CORE_DATABASE_SCOPES: Readonly<Record<CoreDatabaseScope, string>>;

export declare function coreDatabaseUrl(scope: CoreDatabaseScope, env?: Record<string, string | undefined>): string;
