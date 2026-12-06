export interface Clock {
  now(): Date;
}

export const systemClock: Clock = {
  now: () => new Date(),
};

export function createFixedClock(fixed: Date | string | number): Clock {
  const timestamp = fixed instanceof Date ? fixed.getTime() : new Date(fixed).getTime();
  return {
    now: () => new Date(timestamp),
  };
}

export function resolveNow(clock?: Clock, explicitNow?: Date): Date {
  if (explicitNow) return explicitNow;
  return (clock ?? systemClock).now();
}
