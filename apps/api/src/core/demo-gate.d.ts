export interface DemoEnvironment {
  NODE_ENV?: string;
  C26_ENABLE_DEMO_SKELETON?: string;
}

export function isDemoSkeletonEnabled(env?: DemoEnvironment): boolean;
export function apiBindHost(env?: DemoEnvironment): "127.0.0.1" | "0.0.0.0";
