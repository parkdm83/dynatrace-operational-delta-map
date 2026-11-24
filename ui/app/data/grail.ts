import {
  isInsufficientPermission,
  isUnauthorized,
  queryExecutionClient,
  type QueryResult,
} from "@dynatrace-sdk/client-query";
import { binMinutes, includesStart } from "../analysis/periods.ts";
import { endpointCandidateLimit, selectEvidenceEndpoints, type EvidenceEndpoint, type TraceExample } from "../analysis/requestEvidence";
import type { Comparison, EntityPeriod, EntityType, MetricDelta, Problem, Window } from "../analysis/types.ts";
import { decodeEndpoint, decodeEntity, decodeProblem, decodeServiceHost, decodeTraceExample } from "./decode";
import { endpointMetricsQuery, endpointTraceQuery, entityLimit, metricsQuery, problemLimit, problemRefreshInterval, problemsQuery, serviceHostsQuery } from "./queries";

export interface DataSlice<T> {
  rows: T[];
  limited: boolean;
  notice?: string;
  error?: string;
}
export interface EntityComparison {
  type: EntityType;
  baseline: DataSlice<EntityPeriod>;
  current: DataSlice<EntityPeriod>;
}
export interface Snapshot {
  metrics: EntityComparison[];
  problems: Problem[];
  baselineProblems: DataSlice<Problem>;
  currentProblems: DataSlice<Problem>;
  queriedAt: number;
}

export interface RequestEvidenceResult {
  endpoints: EvidenceEndpoint[];
  endpointWarning?: string;
  traces?: Record<"baseline" | "current", DataSlice<TraceExample>>;
}

class QueryError extends Error {}

async function execute(query: string, window: Window, cap: number, signal: AbortSignal): Promise<QueryResult> {
  const started = await queryExecutionClient.queryExecute({
    body: {
      query,
      defaultTimeframeStart: new Date(window.start).toISOString(),
      defaultTimeframeEnd: new Date(window.end).toISOString(),
      maxResultRecords: cap + 1,
      maxResultBytes: 6_000_000,
      requestTimeoutMilliseconds: 3000,
      pollingPromiseSeconds: 15,
      enablePreview: false,
      timezone: "UTC",
    },
    abortSignal: signal,
  });
  const requestToken = started.requestToken;
  let status = started;
  try {
    const timeout = Date.now() + 90_000;
    while (requestToken && (status.state === "NOT_STARTED" || status.state === "RUNNING")) {
      signal.throwIfAborted();
      if (Date.now() > timeout) throw new QueryError("Grail 조회 시간이 초과되었습니다.");
      status = await queryExecutionClient.queryPoll({ requestToken, requestTimeoutMilliseconds: 3000, abortSignal: signal });
    }
    if (status.state !== "SUCCEEDED" || !status.result) {
      throw new QueryError("Grail 조회가 완료되지 않았습니다.");
    }
    return status.result;
  } finally {
    if (requestToken && (status.state === "RUNNING" || status.state === "NOT_STARTED")) {
      void queryExecutionClient.queryCancel({ requestToken }).catch(() => undefined);
    }
  }
}

async function read<T>(
  query: string,
  window: Window,
  cap: number,
  permission: string,
  decode: (row: NonNullable<QueryResult["records"][number]>) => T | null,
  signal: AbortSignal,
): Promise<DataSlice<T>> {
  try {
    const result = await execute(query, window, cap, signal);
    const warnings = result.metadata.grail?.notifications?.filter(note => note.severity === "WARN" || note.severity === "ERROR") ?? [];
    const rows = result.records.slice(0, cap).map(row => row == null ? null : decode(row)).filter(row => row != null);
    const malformed = rows.length < Math.min(cap, result.records.length);
    const notice = warnings.length > 0 ? "Grail에서 조회 결과가 일부 누락될 수 있다고 보고했습니다." : "";
    return {
      rows,
      limited: result.records.length > cap || warnings.length > 0 || malformed,
      notice: [notice, malformed ? "일부 결과를 읽을 수 없거나 선택한 기간의 경계와 맞지 않습니다." : ""].filter(Boolean).join(" ") || undefined,
    };
  } catch (error) {
    signal.throwIfAborted();
    if (isInsufficientPermission(error) || isUnauthorized(error)) {
      return { rows: [], limited: true, error: `접근 권한이 없습니다. ${permission} 권한과 관련 Grail 버킷에 대한 접근 권한을 확인하세요.` };
    }
    return { rows: [], limited: true, error: error instanceof QueryError ? error.message : "Grail 조회에 실패했습니다." };
  }
}

export async function loadRequestEvidence(serviceId: string, metrics: MetricDelta[], comparison: Comparison, signal: AbortSignal): Promise<RequestEvidenceResult> {
  const query = endpointMetricsQuery(serviceId);
  const readEndpoints = (window: Window) => read(query, window, endpointCandidateLimit, "storage:metrics:read", decodeEndpoint, signal);
  const [baseline, current] = await Promise.all([readEndpoints(comparison.baseline), readEndpoints(comparison.current)]);
  const warnings = [baseline.error ?? baseline.notice, current.error ?? current.notice].filter(Boolean);
  const complete = !baseline.limited && !current.limited;
  const endpointWarning = [...new Set(warnings)].join(" ") || (complete ? undefined
    : `기간별 요청 수 상위 ${endpointCandidateLimit}개까지 비교했습니다.`);
  const endpoints = selectEvidenceEndpoints(baseline.rows, current.rows, metrics, complete);
  if (endpoints.length === 0) return { endpoints, endpointWarning };

  const traceRead = (period: "baseline" | "current") => {
    const candidates = endpoints.filter(endpoint => endpoint[period] != null);
    const window = comparison[period];
    if (candidates.length === 0) return Promise.resolve<DataSlice<TraceExample>>({ rows: [], limited: false });
    return read(endpointTraceQuery(serviceId, candidates, period, window), window, candidates.length,
      "storage:spans:read", decodeTraceExample, signal);
  };
  const [baselineTraces, currentTraces] = await Promise.all([traceRead("baseline"), traceRead("current")]);
  return { endpoints, endpointWarning, traces: { baseline: baselineTraces, current: currentTraces } };
}

export async function loadServiceHosts(serviceIds: readonly string[], hostIds: readonly string[], comparison: Comparison, signal: AbortSignal) {
  const query = serviceHostsQuery(serviceIds, hostIds);
  const periods = await Promise.all([comparison.baseline, comparison.current].map(window =>
    read(query, window, hostIds.length, "storage:smartscape:read", decodeServiceHost, signal)));
  return {
    ids: new Set(periods.flatMap(period => period.rows)),
    incomplete: periods.some(period => period.limited),
  };
}

export async function loadSnapshot(comparison: Comparison, signal: AbortSignal): Promise<Snapshot> {
  const { baseline, current } = comparison;
  const interval = binMinutes(comparison);
  if (!interval) throw new Error("선택한 기간이 Grail 집계 경계와 맞지 않습니다.");
  const types: EntityType[] = ["Service", "Host"];
  const metricReads = types.map(async type => {
    const readWindow = (window: Window) => read(metricsQuery(type, interval), window, entityLimit,
      "storage:metrics:read 및 storage:smartscape:read",
      row => decodeEntity(row, type, window, interval), signal);
    const [baseline, current] = await Promise.all([readWindow(comparison.baseline), readWindow(comparison.current)]);
    return { type, baseline, current };
  });
  const readProblems = (window: Window) => read(problemsQuery(window), {
    start: window.start - problemRefreshInterval,
    end: Math.min(window.end + problemRefreshInterval, Date.now()),
  }, problemLimit, "storage:events:read", decodeProblem, signal);
  const [metrics, baselineProblems, currentProblems] = await Promise.all([
    Promise.all(metricReads), readProblems(baseline), readProblems(current),
  ]);
  const problems = new Map([...baselineProblems.rows, ...currentProblems.rows].map(problem => [problem.key, problem]));
  const uniqueProblems = [...problems.values()].sort((a, b) => b.start - a.start);
  return {
    metrics,
    problems: uniqueProblems,
    baselineProblems: { ...baselineProblems, rows: uniqueProblems.filter(problem => includesStart(baseline, problem.start)) },
    currentProblems: { ...currentProblems, rows: uniqueProblems.filter(problem => includesStart(current, problem.start)) },
    queriedAt: Date.now(),
  };
}
