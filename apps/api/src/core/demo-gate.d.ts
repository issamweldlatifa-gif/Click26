export interface DemoEnvironment {
  NODE_ENV?: string;
  C26_ENABLE_DEMO_SKELETON?: string;
  C26_ENABLE_IDENTITY_EXPERIMENT?: string;
}

export function isDemoSkeletonEnabled(env?: DemoEnvironment): boolean;
export function isIdentityExperimentEnabled(env?: DemoEnvironment): boolean;
