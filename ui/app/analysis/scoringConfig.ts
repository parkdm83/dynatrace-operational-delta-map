export const scoring = {
  latency: { points: 15, maximum: 45 },
  failureRate: { points: 20, maximum: 55 },
  cpuAverage: { points: 22, maximum: 70 },
  cpuPeak: { points: 12, maximum: 45 },
  memoryAverage: { points: 22, maximum: 70 },
  problemPoints: 25,
  maxScore: 100,
  critical: 75,
  high: 50,
  medium: 20,
};

export const serviceBonusTiers = {
  requestsPerDay: [
    { minimum: 100_000, points: 20 },
    { minimum: 10_000, points: 12 },
    { minimum: 1_000, points: 5 },
  ],
  additionalFailures: [
    { minimum: 1_000, points: 20 },
    { minimum: 100, points: 12 },
    { minimum: 10, points: 5 },
  ],
  durationMinutes: [
    { minimum: 60, points: 10 },
    { minimum: 30, points: 6 },
    { minimum: 15, points: 3 },
  ],
} as const;

export const defaultComparisonCriteria = {
  latency: 15,
  failureRate: 0.5,
  cpuAverage: 10,
  cpuPeak: 15,
  memoryAverage: 10,
  highHostUsage: 80,
  trafficThreshold: 25,
  minimumRequests: 100,
  minimumCoveragePercent: 50,
};

export type ComparisonCriteria = typeof defaultComparisonCriteria;
export type CriteriaKey = keyof ComparisonCriteria;

export const criteriaLimits: Record<CriteriaKey, { min: number; max?: number; step: number }> = {
  latency: { min: 0.01, step: 0.01 },
  failureRate: { min: 0.01, max: 100, step: 0.01 },
  cpuAverage: { min: 0.01, max: 100, step: 0.01 },
  cpuPeak: { min: 0.01, max: 100, step: 0.01 },
  memoryAverage: { min: 0.01, max: 100, step: 0.01 },
  highHostUsage: { min: 0, max: 100, step: 0.01 },
  trafficThreshold: { min: 0.01, step: 0.01 },
  minimumRequests: { min: 1, max: Number.MAX_SAFE_INTEGER, step: 1 },
  minimumCoveragePercent: { min: 1, max: 100, step: 0.01 },
};

export function isCriterionValue(key: CriteriaKey, value: unknown): value is number {
  const { min, max = Infinity, step } = criteriaLimits[key];
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max
    && (step !== 1 || Number.isSafeInteger(value));
}

export function isComparisonCriteria(value: unknown): value is ComparisonCriteria {
  if (typeof value !== "object" || value == null) return false;
  const candidate = value as Partial<Record<CriteriaKey, unknown>>;
  return (Object.keys(criteriaLimits) as CriteriaKey[]).every(key => Object.hasOwn(candidate, key)
    && isCriterionValue(key, candidate[key]));
}
