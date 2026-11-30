import { longestDegradationMinutes } from "./investigationRanges.ts";
import { hour } from "./periods.ts";
import { defaultComparisonCriteria, scoring, serviceBonusTiers, type ComparisonCriteria } from "./scoringConfig.ts";
import type { Metric, MetricDelta, EntityType, Problem, Priority, ScoreReason } from "./types.ts";

const signalMetrics = {
  Service: ["latency", "failureRate"],
  Host: ["cpuAverage", "cpuPeak", "memoryAverage"],
} as const;

function tierPoints(value: number, tiers: readonly { minimum: number; points: number }[]) {
  return tiers.find(tier => value >= tier.minimum)?.points ?? 0;
}

export function getScoring(
  type: EntityType,
  metrics: MetricDelta[],
  currentProblems: Problem[],
  problemsComplete: boolean,
  duration: number,
  criteria: ComparisonCriteria = defaultComparisonCriteria,
) {
  const get = (key: Metric) => metrics.find(({ metric }) => key === metric);
  const requestMetric = get("requests");
  const requestVolume = Math.min(requestMetric?.baseline?.value ?? 0, requestMetric?.current?.value ?? 0);
  const minimumCoverage = criteria.minimumCoveragePercent / 100;
  const volumeEnough = type === "Host" || requestVolume >= criteria.minimumRequests;
  const requestCoverageEnough = type === "Host"
    || Math.min(requestMetric?.baseline?.coverage ?? 0, requestMetric?.current?.coverage ?? 0) >= minimumCoverage;
  const signals = signalMetrics[type].map(metric => {
    const delta = get(metric);
    const coverage = Math.min(delta?.baseline?.coverage ?? 0, delta?.current?.coverage ?? 0);
    const change = metric === "latency" ? delta?.percentage : delta?.absolute;
    const rule = scoring[metric];
    const ratio = volumeEnough && requestCoverageEnough && coverage >= minimumCoverage && change != null
      ? change / criteria[metric]
      : null;
    const points = ratio != null && ratio >= 1
      ? Math.max(1, Math.round(Math.min(rule.maximum, rule.points * ratio) * coverage))
      : 0;
    return { metric, coverage, ratio, points };
  });
  const usable = signals.filter(signal => signal.ratio != null);
  const degraded = usable.filter(signal => signal.points > 0).sort((a, b) => b.points - a.points);
  const improved = usable.filter(signal => (signal.ratio ?? 0) <= -1).sort((a, b) => (a.ratio ?? 0) - (b.ratio ?? 0));
  const reasons: ScoreReason[] = [];
  if (!volumeEnough) reasons.push({ kind: "volume" });
  if (!requestCoverageEnough) reasons.push({ kind: "requestCoverage" });
  if (usable.length < signals.length) reasons.push({ kind: "metricCoverage" });
  if (!problemsComplete) reasons.push({ kind: "incompleteProblems" });
  // A host with missing memory telemetry can still be compared using its existing CPU signals.
  const requiredMissing = signals.some(signal => signal.metric !== "memoryAverage" && signal.ratio == null);
  if (requiredMissing && degraded.length === 0) {
    return { score: null, rawScore: null, priority: "Insufficient Data" as const, reasons, degraded: false, improved: false, primary: null };
  }

  // Use the strongest host signal so correlated changes do not inflate its score.
  const scoredSignals = type === "Host" ? degraded.slice(0, 1) : degraded;
  for (const { metric, coverage, points } of scoredSignals) {
    reasons.push({ kind: "metric", metric, coverage, points });
  }
  if (scoredSignals.length === 0) reasons.push({ kind: "noDegradation" });
  let impactPoints = 0;
  let persistencePoints = 0;
  if (type === "Service" && scoredSignals.length > 0) {
    const latency = degraded.some(signal => signal.metric === "latency") ? get("latency") : undefined;
    const failureRate = degraded.some(signal => signal.metric === "failureRate") ? get("failureRate") : undefined;
    const requests = requestMetric?.current?.value ?? 0;
    const requestsPerDay = duration > 0 ? Math.round(requests * (24 * hour) / duration) : 0;
    const extraFailures = Math.round(requests * (failureRate?.absolute ?? 0) / 100);
    const traffic = latency ? { requests, requestsPerDay, points: tierPoints(requestsPerDay, serviceBonusTiers.requestsPerDay) } : null;
    const additionalFailures = failureRate ? { count: extraFailures, points: tierPoints(extraFailures, serviceBonusTiers.additionalFailures) } : null;
    impactPoints = Math.max(traffic?.points ?? 0, additionalFailures?.points ?? 0);
    reasons.push({ kind: "serviceImpact", traffic, additionalFailures, points: impactPoints });

    const latencyMinutes = latency ? longestDegradationMinutes(latency, criteria.latency) : 0;
    const failureMinutes = failureRate ? longestDegradationMinutes(failureRate, criteria.failureRate) : 0;
    const minutes = Math.max(latencyMinutes, failureMinutes);
    if (minutes > 0) {
      persistencePoints = tierPoints(minutes, serviceBonusTiers.durationMinutes);
      reasons.push({ kind: "persistence", metric: latencyMinutes >= failureMinutes ? "latency" : "failureRate", minutes, points: persistencePoints });
    }
  }
  const problemPoints = problemsComplete && currentProblems.length > 0 ? scoring.problemPoints : 0;
  if (problemPoints) reasons.push({ kind: "problem", points: problemPoints });
  const metricPoints = scoredSignals.reduce((total, signal) => total + signal.points, 0);
  if (type === "Host" && degraded.length > 1) reasons.push({ kind: "strongestHostSignal" });
  const total = metricPoints + impactPoints + persistencePoints + problemPoints;
  if (total > scoring.maxScore) reasons.push({ kind: "scoreCap", total });
  const score = Math.min(scoring.maxScore, total);
  const priority: Priority = score >= scoring.critical ? "Critical"
    : score >= scoring.high ? "High" : score >= scoring.medium ? "Medium" : "Low";
  return {
    score, rawScore: total, priority, reasons, degraded: degraded.length > 0, improved: improved.length > 0,
    primary: degraded[0]?.metric ?? improved[0]?.metric ?? usable[0]?.metric ?? null,
  };
}
