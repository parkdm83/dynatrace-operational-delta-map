import { minute, type ElapsedRange } from "./periods.ts";
import type { MetricDelta } from "./types.ts";

export type InvestigationMetric = "latency" | "failures";

function* pairedPoints(delta: MetricDelta) {
  const baseline = new Map(delta.baseline?.points.map(point => [point.elapsedMinutes, point]));
  for (const point of delta.current?.points ?? []) {
    const before = baseline.get(point.elapsedMinutes);
    if (before?.value == null || before.value < 0 || point.value == null || point.value < 0
      || before.elapsedEndMinutes !== point.elapsedEndMinutes) continue;
    yield { startMinute: point.elapsedMinutes, endMinute: point.elapsedEndMinutes, before: before.value, after: point.value };
  }
}

export function suggestInvestigationRange(delta: MetricDelta | undefined, latencyThreshold: number): ElapsedRange | null {
  if (delta?.metric !== "latency" && delta?.metric !== "failures") return null;
  const isLatency = delta.metric === "latency";
  let startMinute = 0;
  let endMinute = -Infinity;
  let score = 0;
  let best: ElapsedRange = { startMinute: 0, endMinute: 0 };
  let bestScore = 0;

  for (const point of pairedPoints(delta)) {
    const increase = point.after - point.before;
    if (increase <= 0 || (isLatency && (point.before <= 0 || increase / point.before * 100 < latencyThreshold))) continue;

    // A p95 spike is ranked by its peak. Additional failures can be summed across the bins.
    if (Math.round(endMinute * minute) === Math.round(point.startMinute * minute)) {
      score = isLatency ? Math.max(score, increase) : score + increase;
    } else {
      startMinute = point.startMinute;
      score = increase;
    }
    endMinute = point.endMinute;
    if (score > bestScore || best.startMinute === startMinute) {
      best = { startMinute, endMinute };
      bestScore = score;
    }
  }

  return bestScore > 0 ? best : null;
}

export function longestDegradationMinutes(delta: MetricDelta, threshold: number): number {
  let start = 0;
  let previousEnd = -Infinity;
  let longest = 0;
  for (const point of pairedPoints(delta)) {
    const increase = point.after - point.before;
    const change = delta.metric === "latency" ? (point.before > 0 ? 100 * increase / point.before : 0) : increase;
    if (change < threshold) continue;

    const startMs = Math.round(point.startMinute * minute);
    const endMs = Math.round(point.endMinute * minute);
    if (startMs === previousEnd) {
      longest = Math.max(longest, endMs - start);
    } else {
      start = startMs;
    }
    previousEnd = endMs;
  }
  return longest / minute;
}
