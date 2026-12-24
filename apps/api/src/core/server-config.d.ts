export interface ApiServerEnvironment {
  NODE_ENV?: string;
  PORT?: string;
  API_PORT?: string;
}

export function apiBindHost(env?: ApiServerEnvironment): "127.0.0.1" | "0.0.0.0";
export function apiPort(env?: ApiServerEnvironment): number;
