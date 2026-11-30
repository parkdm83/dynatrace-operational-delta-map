import { getEnvironmentUrl } from "@dynatrace-sdk/app-environment";
import { Button } from "@dynatrace/strato-components/buttons";
import { DataTable, type DataTableColumnDef } from "@dynatrace/strato-components/tables";
import { Heading, Link } from "@dynatrace/strato-components/typography";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { compareMetric } from "../analysis/deltas";
import type { InvestigationMetric } from "../analysis/investigationRanges";
import { distributedTraceUrl, endpointFailureRate, requestEvidenceLimit, traceScanLimitGB, type EvidenceEndpoint, type TraceExample } from "../analysis/requestEvidence";
import type { Comparison, Metric, MetricDelta, Observation } from "../analysis/types";
import { loadEndpointTraces, loadIntervalRequestEvidence, loadRequestEvidence, type EndpointComparisonResult, type EndpointTraces, type RequestEvidenceResult } from "../data/grail";
import type { Formatters } from "./format";
import { metricLabels, periodLabels } from "./labels";

const periods = ["baseline", "current"] as const;
type Period = (typeof periods)[number];

function reading(value: number | null): Observation | null {
  return value == null ? null : { value, coverage: 1, points: [] };
}

function MetricValues({ metric, baseline, current, format, showAbsolute = false }: {
  metric: Metric; baseline: number | null; current: number | null; format: Formatters; showAbsolute?: boolean;
}) {
  const delta = compareMetric(metric, reading(baseline), reading(current));
  return (
    <span className="request-evidence-cell">
      <span>{format.value(metric, baseline)} → {format.value(metric, current)}</span>
      <strong>{showAbsolute && delta.absolute != null ? format.absolute(delta) : format.change(delta)}</strong>
    </span>
  );
}

function TraceLink({ environmentUrl, period, trace, format }: {
  environmentUrl: string; period: Period; trace: TraceExample; format: Formatters;
}) {
  return (
    <span className="request-evidence-cell">
      <Link href={distributedTraceUrl(environmentUrl, trace)} target="_blank" rel="noopener noreferrer"
        aria-label={`${trace.name} ${periodLabels[period]} ${trace.failed ? "실패 " : ""}트레이스 (새 탭)`}
        title={format.date(Date.parse(trace.started))}>
        {trace.failed ? "실패 트레이스" : "트레이스 보기"}
      </Link>
      <small className="muted">{format.value("latency", trace.durationMs)}</small>
    </span>
  );
}

function EvidenceTable({ result, format }: { result: RequestEvidenceResult; format: Formatters }) {
  const columns = useMemo<DataTableColumnDef<EvidenceEndpoint>[]>(() => {
    const traceColumns = periods.map(period => {
      const traces = new Map(result.traces?.[period].rows.map(trace => [trace.name, trace]));
      const environmentUrl = traces.size > 0 ? getEnvironmentUrl() : "";
      return {
        id: `trace-${period}`, header: `${periodLabels[period]} 트레이스`, width: 150, accessor: (row: EvidenceEndpoint) => row.name,
        cell: ({ rowData }: { rowData: EvidenceEndpoint }) => {
          const trace = traces.get(rowData.name);
          if (!trace) return <span className="muted">{result.traces?.[period].error ? "조회 불가" : rowData[period] ? "트레이스 없음" : "요청 없음"}</span>;
          return <TraceLink environmentUrl={environmentUrl} period={period} trace={trace} format={format} />;
        },
      } satisfies DataTableColumnDef<EvidenceEndpoint>;
    });
    return [
      {
        id: "endpoint", header: "주요 요청", accessor: "name", width: 230,
        cell: ({ rowData }) => (
          <span className="request-evidence-cell">
            <strong className="request-evidence-name" title={rowData.name}>{rowData.name}</strong>
            <small className="muted">요청 {format.value("requests", rowData.baseline?.requests)} → {format.value("requests", rowData.current?.requests)}건</small>
            <small>{rowData.focus === "latency" ? "응답 시간 변화" : "실패율 변화"}</small>
          </span>
        ),
      },
      {
        id: "latency", header: "응답 시간(p95)", width: 152, accessor: row => row.current?.p95,
        cell: ({ rowData }) => <MetricValues metric="latency" baseline={rowData.baseline?.p95 ?? null} current={rowData.current?.p95 ?? null} format={format} />,
      },
      {
        id: "failureRate", header: "실패율", width: 132, accessor: row => endpointFailureRate(row.current),
        cell: ({ rowData }) => <MetricValues metric="failureRate" baseline={endpointFailureRate(rowData.baseline)} current={endpointFailureRate(rowData.current)} format={format} />,
      },
      ...traceColumns,
    ];
  }, [result.traces, format]);
  return (
    <div className="table-scroll">
      <DataTable data={result.endpoints} columns={columns} rowId={row => row.name} fullWidth aria-label="서비스 주요 요청과 대표 트레이스" />
    </div>
  );
}

export function RequestEvidence({ serviceId, metrics, comparison, format, demo }: {
  serviceId: string; metrics: MetricDelta[]; comparison: Comparison; format: Formatters; demo: boolean;
}) {
  const pending = useRef<AbortController | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<RequestEvidenceResult | null>(null);
  const [error, setError] = useState(false);
  const traceResults = result?.traces;
  useEffect(() => () => {
    pending.current?.abort();
    pending.current = null;
  }, []);

  const search = async () => {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    setError(false);
    try {
      const result = await loadRequestEvidence(serviceId, metrics, comparison, controller.signal);
      if (!controller.signal.aborted) setResult(result);
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setLoading(false);
      }
    }
  };

  return (
    <section className="request-evidence">
      <div className="section-bar">
        <Heading level={5} as="h3">전체 기간에서 변화가 큰 요청과 트레이스</Heading>
        <Button variant="accent" color="primary" disabled={loading || demo} onClick={() => { void search(); }}>
          {result ? "트레이스 다시 검색" : "대표 트레이스 검색"}
        </Button>
      </div>
      <p className="muted">검색할 때만 주요 요청 최대 {requestEvidenceLimit}개와 대표 트레이스 최대 {requestEvidenceLimit * 2}개를 조회합니다. 기간당 스캔 상한은 {traceScanLimitGB}GB입니다.</p>
      {demo && <p>실데이터 보기에서 대표 트레이스를 검색할 수 있습니다.</p>}
      {loading && <p role="status">요청별 변화와 대표 트레이스를 찾는 중입니다…</p>}
      {error && <p role="alert">대표 트레이스를 불러오지 못했습니다. 다시 검색해 주세요.</p>}
      {result?.endpointWarning && <p role="status">{result.endpointWarning}</p>}
      {traceResults && periods.map(period => {
        const slice = traceResults[period];
        const warning = slice.error ?? slice.notice ?? (slice.limited ? "일부 트레이스만 조회됐습니다." : undefined);
        return warning && <p role="status" key={period}>{periodLabels[period]} 트레이스 · {warning}</p>;
      })}
      {result && (result.endpoints.length > 0 ? (
        <>
          <p className="muted">표의 수치는 기준 기간 → 비교 기간 순서입니다. 트레이스는 각 기간의 p95에 가까운 요청 또는 실패 요청을 확인할 수 있는 대표 사례입니다.</p>
          <EvidenceTable result={result} format={format} />
        </>
      ) : !result.endpointWarning && <p role="status">서비스 지표와 같은 방향으로 달라진 요청을 찾지 못했습니다. 요청 비중이 달라졌거나, 비교할 엔드포인트 지표가 없을 수 있습니다.</p>)}
    </section>
  );
}

function IntervalTraceCell({ row, serviceId, comparison, format, investigationMetric }: {
  row: EvidenceEndpoint; serviceId: string; comparison: Comparison; format: Formatters; investigationMetric?: InvestigationMetric;
}) {
  const pending = useRef<AbortController | null>(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<EndpointTraces | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => () => {
    pending.current?.abort();
    pending.current = null;
  }, []);

  const search = async () => {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    setError(false);
    try {
      const traces = await loadEndpointTraces(serviceId, [row], comparison, controller.signal, investigationMetric);
      if (!controller.signal.aborted) setResult(traces);
    } catch {
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setLoading(false);
      }
    }
  };

  const searchLabel = loading ? "찾는 중…" : result || error ? "트레이스 다시 찾기" : "트레이스 찾기";
  return (
    <div className="interval-traces" aria-busy={loading}>
      <Button aria-label={`${row.name} ${searchLabel}`} aria-disabled={loading} onClick={() => { void search(); }}>
        {searchLabel}
      </Button>
      {error && <small role="alert">트레이스 조회에 실패했습니다.</small>}
      {result && periods.map(period => {
        const slice = result[period];
        const trace = slice.rows[0];
        const warning = slice.error ?? slice.notice ?? (slice.limited ? "일부 트레이스만 조회됐습니다." : undefined);
        return (
          <div key={period} className="request-evidence-cell">
            <small className="muted">{periodLabels[period]}</small>
            {trace && <TraceLink environmentUrl={getEnvironmentUrl()} period={period} trace={trace} format={format} />}
            {warning && <small role="status">{warning}</small>}
            {!trace && !warning && <small>{row[period] ? "트레이스 없음" : "지표 없음"}</small>}
          </div>
        );
      })}
    </div>
  );
}

export function IntervalRequestEvidence({ serviceId, comparison, interval, format, investigationMetric }: {
  serviceId: string; comparison: Comparison; interval: number; format: Formatters; investigationMetric?: InvestigationMetric;
}) {
  const [result, setResult] = useState<EndpointComparisonResult | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    void loadIntervalRequestEvidence(serviceId, comparison, interval, controller.signal).then(data => {
      if (!controller.signal.aborted) setResult(data);
    }).catch(() => {
      if (!controller.signal.aborted) setError(true);
    });
    return () => controller.abort();
  }, [serviceId, comparison, interval]);

  const columns = useMemo<DataTableColumnDef<EvidenceEndpoint>[]>(() => [
    {
      id: "endpoint", header: "엔드포인트", accessor: "name", width: 205,
      cell: ({ rowData }) => <strong className="interval-endpoint-name">{rowData.name}</strong>,
    },
    ...([["requests", "requests"], ["failures", "failures"], ["latency", "p95"]] as const).map(([metric, field]) => ({
      id: metric, header: metricLabels[metric], width: 133, sortType: "number", sortDescFirst: true,
      accessor: row => {
        const before = row.baseline?.[field];
        const after = row.current?.[field];
        return before == null || after == null ? undefined : after - before;
      },
      cell: ({ rowData }) => <MetricValues metric={metric} baseline={rowData.baseline?.[field] ?? null} current={rowData.current?.[field] ?? null} format={format} showAbsolute />,
    } satisfies DataTableColumnDef<EvidenceEndpoint>)),
    {
      id: "traces", header: "대표 트레이스", accessor: "name", width: 150, disableSorting: true,
      cell: ({ rowData }) => <IntervalTraceCell row={rowData} serviceId={serviceId} comparison={comparison} format={format}
        investigationMetric={investigationMetric} />,
    },
  ], [serviceId, comparison, format, investigationMetric]);

  if (error) return <p role="alert">구간의 엔드포인트 지표를 불러오지 못했습니다.</p>;
  if (!result) return <p role="status">선택한 구간의 엔드포인트 지표를 조회하는 중입니다…</p>;
  return (
    <>
      {result.endpointWarning && <p role="status">{result.endpointWarning}</p>}
      {result.endpoints.length > 0 ? (
        <>
          <p className="muted">표의 수치는 기준 기간 → 비교 기간 순서입니다. 지표 열은 변화량으로 정렬할 수 있습니다. —는 확인된 값이 없다는 뜻입니다.</p>
          <div className="table-scroll">
            <DataTable key={investigationMetric ?? "manual"} data={result.endpoints} columns={columns} rowId={row => row.name}
              sortable defaultSortBy={investigationMetric ? [{ id: investigationMetric, desc: true }] : undefined}
              lineWrap fullWidth aria-label="선택 구간의 엔드포인트 비교">
              {result.endpoints.length > 10 && <DataTable.Pagination defaultPageSize={10} />}
            </DataTable>
          </div>
        </>
      ) : !result.endpointWarning && <p role="status">선택한 두 구간에서 조회된 엔드포인트 지표가 없습니다.</p>}
    </>
  );
}
