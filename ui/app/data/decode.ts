import type { ResultRecord } from "@dynatrace-sdk/client-query";
import { failureRate } from "../analysis/deltas.ts";
import { minute } from "../analysis/periods.ts";
import type { EndpointReading, TraceExample } from "../analysis/requestEvidence.ts";
import type { EntityType, EntityPeriod, Observation, Problem, Window } from "../analysis/types.ts";

const number = (value: unknown) => {
  const parsed = typeof value === "string" && value.trim() ? Number(value) : value;
  return typeof parsed === "number" && Number.isFinite(parsed) ? parsed : null;
};
const text = (value: unknown) => typeof value === "string" && value.length > 0 ? value : null;
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const nodeId = (value: unknown) => typeof value === "object" && value != null && "id" in value ? text(value.id) : null;
const timestamp = (value: unknown) => {
  const iso = text(value);
  return iso == null ? null : number(Date.parse(iso));
};

export function decodeServiceHost(row: ResultRecord): string | null {
  return text(row.hostId);
}

export function decodeService(row: ResultRecord) {
  const id = text(row.id);
  return id ? { id, name: text(row.name) ?? id } : null;
}

export function decodeEndpoint(row: ResultRecord, window?: Window): EndpointReading | null {
  if (window && (number(row.firstBin) !== window.start || number(row.endBin) !== window.end)) return null;
  const name = text(row.name);
  const requests = number(row.requests);
  const failures = number(row.failures);
  const p95 = number(row.p95);
  if (!name || requests == null || requests <= 0) return null;
  return {
    name, requests,
    failures: failureRate(failures, requests) == null ? null : failures,
    p95: p95 == null || p95 < 0 ? null : p95 / 1000,
  };
}

export function decodeTraceExample(row: ResultRecord): TraceExample | null {
  const name = text(row.name);
  const traceId = text(row.traceId);
  const spanId = text(row.spanId);
  const started = text(row.started);
  const duration = number(row.durationNs);
  if (!name || !traceId || !/^[a-f0-9]{32}$/i.test(traceId) || !started || timestamp(started) == null || duration == null || duration < 0) return null;
  return { name, traceId, spanId, started, durationMs: duration / 1_000_000, failed: row.failed === true };
}

export function decodeEntity(row: ResultRecord, type: EntityType, window: Window, expectedInterval?: number): EntityPeriod | null {
  const id = text(row.id);
  const firstBin = number(row.firstBin);
  const binMinutes = number(row.binMinutes);
  if (!id || firstBin == null || binMinutes == null || binMinutes <= 0) return null;
  const offset = (Math.round(firstBin) - window.start) / minute;
  if (expectedInterval != null && (offset !== 0 || binMinutes !== expectedInterval)) return null;
  const duration = (window.end - window.start) / minute;
  const length = Math.min(1500, Math.max(0, Math.ceil((duration - offset) / binMinutes)));
  const slots = Array.from({ length }, (_, index) => {
    const start = index * binMinutes + offset;
    return { index, start, end: start + binMinutes };
  }).filter(slot => slot.end > 0 && slot.start < duration);

  const observation = (series: (number | null)[], value: number | null): Observation => {
    let observed = 0;
    const points = slots.map(({ index, start, end }) => {
      const point = series[index] ?? null;
      const clippedStart = Math.max(0, start);
      const clippedEnd = Math.min(duration, end);
      if (point != null) observed += clippedEnd - clippedStart;
      return { elapsedMinutes: clippedStart, elapsedEndMinutes: clippedEnd, value: point };
    });
    return { value, coverage: Math.min(1, observed / duration), points };
  };
  const name = text(row.name) ?? id;
  if (type === "Host") {
    return { id, name, type, observations: {
      cpuAverage: observation(list(row.cpuAverage).map(number), number(row.cpuAverageTotal)),
      cpuPeak: observation(list(row.cpuPeak).map(number), number(row.cpuPeakTotal)),
      memoryAverage: observation(list(row.memoryAverage).map(number), number(row.memoryAverageTotal)),
      memoryPeak: observation(list(row.memoryPeak).map(number), number(row.memoryPeakTotal)),
    } };
  }

  const requestBins = list(row.requests).map(number);
  const failureBins = list(row.failures).map(number);
  const requests = number(row.requestsTotal);
  // Grail suppresses zero failure datapoints. Infer zero only in a bin with observed requests.
  const sparseFailures: (number | null)[] = [];
  const rateBins: (number | null)[] = [];
  let consistent = true;
  let requestTotal = 0;
  let failureTotal = 0;
  for (const { index } of slots) {
    const count = requestBins[index] ?? null;
    const failed = failureBins[index] ?? (count != null && count > 0 ? 0 : null);
    sparseFailures[index] = failed;
    rateBins[index] = failureRate(failed, count);
    if (count != null) requestTotal += count;
    if (failed != null) failureTotal += failed;
    if (failed != null && (count == null || failed < 0 || failed > count)) consistent = false;
  }
  const failures = sparseFailures.some(value => value != null) ? failureTotal : null;
  const micros = number(row.latencyTotal);
  return { id, name, type, observations: {
    latency: observation(list(row.latency).map(value => {
      const micros = number(value);
      return micros == null ? null : micros / 1000;
    }), micros == null ? null : micros / 1000),
    requests: observation(requestBins, requests),
    failures: observation(sparseFailures, failures),
    failureRate: observation(rateBins, consistent && requestTotal === requests ? failureRate(failures, requests) : null),
  } };
}

export function decodeProblem(row: ResultRecord): Problem | null {
  const key = text(row.id);
  const start = timestamp(row.started);
  if (!key || start == null) return null;
  const severity = number(row.severity);
  const affected = list(row.affected).map(nodeId);
  return {
    key, id: text(row.displayId) ?? key, title: text(row.title) ?? "Davis Problem", status: text(row.status),
    severity: severity == null ? null : String(severity), category: text(row.category),
    start, end: timestamp(row.ended),
    entityIds: [...new Set([...affected, nodeId(row.root)].filter(id => id != null))],
  };
}
