import { failureRate } from "./deltas.ts";
import type { MetricDelta } from "./types.ts";

export const requestEvidenceLimit = 5;
export const traceScanLimitGB = 1;
export const endpointCandidateLimit = 250;

type EvidenceMetric = "latency" | "failureRate";
export interface EndpointReading {
  name: string;
  requests: number;
  failures: number | null;
  p95: number | null;
}
export interface TraceExample {
  name: string;
  traceId: string;
  spanId: string | null;
  started: string;
  durationMs: number;
  failed: boolean;
}
export interface EvidenceEndpoint {
  name: string;
  baseline: EndpointReading | null;
  current: EndpointReading | null;
  focus: EvidenceMetric;
}
type EvidenceSignal = { metric: EvidenceMetric; change: number };

export function compareEndpointWindows(baseline: EndpointReading[], current: EndpointReading[]): EvidenceEndpoint[] {
  const before = new Map(baseline.map(endpoint => [endpoint.name, endpoint]));
  const after = new Map(current.map(endpoint => [endpoint.name, endpoint]));
  const names = new Set([...before.keys(), ...after.keys()]);
  const traffic = (row: EvidenceEndpoint) => Math.max(row.baseline?.requests ?? 0, row.current?.requests ?? 0);
  return Array.from(names, (name): EvidenceEndpoint => {
    const baseline = before.get(name) ?? null;
    const current = after.get(name) ?? null;
    const focus = (baseline?.failures ?? 0) > 0 || (current?.failures ?? 0) > 0 ? "failureRate" : "latency";
    return { name, baseline, current, focus };
  }).sort((a, b) => traffic(b) - traffic(a) || a.name.localeCompare(b.name));
}

export function changedServiceMetrics(metrics: MetricDelta[]): EvidenceSignal[] {
  return metrics.flatMap(({ metric, absolute }) =>
    (metric === "latency" || metric === "failureRate") && absolute != null && absolute !== 0
      ? [{ metric, change: absolute }] : []);
}

export function selectEvidenceEndpoints(baseline: EndpointReading[], current: EndpointReading[], metrics: MetricDelta[], complete: boolean) {
  const before = new Map(baseline.map(endpoint => [endpoint.name, endpoint]));
  const after = new Map(current.map(endpoint => [endpoint.name, endpoint]));
  const names = new Set([...before.keys(), ...after.keys()]);
  const requests = metrics.find(delta => delta.metric === "requests");
  const baselineTotal = requests?.baseline?.value ?? 0;
  const currentTotal = requests?.current?.value ?? 0;
  const changes = new Map(changedServiceMetrics(metrics).map(({ metric, change }) => [metric, change]));
  const ranking = (["failureRate", "latency"] as const).map(metric => {
    const change = changes.get(metric);
    if (change == null) return [];
    return Array.from(names).flatMap(name => {
      const baseline = before.get(name) ?? null;
      const current = after.get(name) ?? null;
      let impact: number;
      if (metric === "latency") {
        if (baseline?.p95 == null || current?.p95 == null) return [];
        const traffic = baselineTotal > 0 && currentTotal > 0
          ? Math.min(baseline.requests / baselineTotal, current.requests / currentTotal)
          : Math.min(baseline.requests, current.requests);
        impact = (current.p95 - baseline.p95) * traffic;
      } else {
        if (baselineTotal <= 0 || currentTotal <= 0 || (!complete && (!baseline || !current))) return [];
        const baselineFailures = baseline ? baseline.failures : 0;
        const currentFailures = current ? current.failures : 0;
        if (baselineFailures == null || currentFailures == null) return [];
        impact = currentFailures / currentTotal - baselineFailures / baselineTotal;
      }
      return Math.sign(impact) === Math.sign(change) ? [{ name, baseline, current, focus: metric, impact: Math.abs(impact) }] : [];
    }).sort((a, b) => b.impact - a.impact || a.name.localeCompare(b.name));
  });

  const selected = new Map<string, EvidenceEndpoint>();
  for (let rank = 0; ranking.some(list => rank < list.length); rank++) {
    for (const list of ranking) {
      const endpoint = list[rank];
      if (!endpoint || selected.has(endpoint.name)) continue;
      selected.set(endpoint.name, endpoint);
      if (selected.size === requestEvidenceLimit) return [...selected.values()];
    }
  }
  return [...selected.values()];
}

export function endpointFailureRate(endpoint: EndpointReading | null) {
  return endpoint ? failureRate(endpoint.failures, endpoint.requests) : null;
}

export function distributedTraceUrl(environmentUrl: string, trace: TraceExample) {
  const url = new URL("/ui/intent/dynatrace.distributedtracing/view-trace", environmentUrl);
  const payload = { trace_id: trace.traceId, span_id: trace.spanId ?? undefined, start_time: trace.started };
  url.hash = encodeURIComponent(JSON.stringify(payload));
  return url.href;
}
