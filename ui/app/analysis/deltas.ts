import { getScoring } from "./priority.ts";
import { includesStart } from "./periods.ts";
import { defaultComparisonCriteria, type ComparisonCriteria } from "./scoringConfig.ts";
import type { EntityPeriod, EntityDelta, Metric, MetricDelta, Observation, Problem, Comparison, Window } from "./types.ts";

const metricsByType: Record<EntityPeriod["type"], Metric[]> = {
  Service: ["latency", "failureRate", "requests", "failures"],
  Host: ["cpuAverage", "cpuPeak", "memoryAverage", "memoryPeak"],
};
const hostUtilizationMetrics = ["cpuAverage", "memoryAverage"] as const;

export function failureRate(failed: number | null, requests: number | null) {
  return failed != null && requests != null && requests > 0 && failed >= 0 && failed <= requests
    ? 100 * failed / requests
    : null;
}

export function compareMetric(metric: Metric, baseline: Observation | null, current: Observation | null): MetricDelta {
  const before = baseline?.value;
  const after = current?.value;
  const model = { metric, baseline, current };
  if (after == null) return { ...model, absolute: null, percentage: null, status: "No current data" };
  if (before == null) return { ...model, absolute: null, percentage: null, status: "No baseline" };
  const absolute = after - before;
  if (before === 0) return { ...model, absolute, percentage: null, status: after > 0 ? "New" : "Zero baseline" };
  return { ...model, absolute, percentage: 100 * absolute / before, status: "Comparable" };
}

function overlapsPeriod(problem: Problem, period: Window) {
  return includesStart(period, problem.start) || (problem.start < period.start
    && (problem.status === "ACTIVE" || (problem.end != null && problem.end > period.start)));
}

export function analyzeEntities(
  baseline: EntityPeriod[],
  current: EntityPeriod[],
  problems: Problem[],
  comparison: Comparison,
  limits: { baseline: boolean; current: boolean; problems: boolean },
  criteria: ComparisonCriteria = defaultComparisonCriteria,
): EntityDelta[] {
  const minimumCoverage = criteria.minimumCoveragePercent / 100;
  const previous = new Map(baseline.map(row => [row.id, row]));
  const latest = new Map(current.map(row => [row.id, row]));
  const all = new Map([...previous, ...latest]);
  const related = new Map<string, Problem[]>();
  for (const problem of problems) {
    if (!overlapsPeriod(problem, comparison.current)) continue;
    for (const id of problem.entityIds) {
      const list = related.get(id) ?? [];
      list.push(problem);
      related.set(id, list);
    }
  }
  return [...all.values()].map(({ id, name, type }) => {
    const before = previous.get(id);
    const after = latest.get(id);
    const outsideLimit = (!before && limits.baseline) || (!after && limits.current);
    const metrics = metricsByType[type].map((metric): MetricDelta => {
      const delta = compareMetric(metric, before?.observations[metric] ?? null, after?.observations[metric] ?? null);
      return outsideLimit ? { ...delta, status: "Outside result limit" } : delta;
    });
    const comparisonProblems = related.get(id) ?? [];
    const result = getScoring(type, metrics, comparisonProblems, !limits.problems, comparison.current.end - comparison.current.start, criteria);
    const requests = metrics.find(metric => metric.metric === "requests");
    const traffic = requests?.percentage != null
      && Math.abs(requests.percentage) >= criteria.trafficThreshold
      && Math.min(requests.baseline?.coverage ?? 0, requests.current?.coverage ?? 0) >= minimumCoverage;
    const direction = result.score == null ? "Insufficient data" : result.degraded ? "Degraded"
      : result.improved ? "Improved" : traffic ? "Traffic change" : "Stable";
    const primary = metrics.find(({ metric }) => metric === result.primary);
    const display = (direction === "Traffic change" ? requests : primary) ?? metrics[0];
    const coverage = outsideLimit ? null : Math.min(display.baseline?.coverage ?? 0, display.current?.coverage ?? 0);
    const highUsage = type === "Host" ? hostUtilizationMetrics.flatMap(metric => {
      const usage = after?.observations[metric];
      return usage?.value != null && usage.value >= criteria.highHostUsage && usage.coverage >= minimumCoverage
        ? [{ metric, value: usage.value }] : [];
    }) : [];
    return {
      id, name, type, metrics, primary: display, direction,
      score: result.score, rawScore: result.rawScore, priority: result.priority, reasons: result.reasons, coverage, highUsage, comparisonProblems,
    };
  });
}
