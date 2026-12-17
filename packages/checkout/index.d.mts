export function preview(
  parcels: ReadonlyArray<{ amount: number; deposit: number }>,
): { total: number; advance: number; due: number };
