import { getEnvironmentUrl } from "@dynatrace-sdk/app-environment";
import { Button } from "@dynatrace/strato-components/buttons";
import { DataTable, type DataTableColumnDef } from "@dynatrace/strato-components/tables";
import { Heading, Link } from "@dynatrace/strato-components/typography";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { compareMetric } from "../analysis/deltas";
import { distributedTraceUrl, endpointFailureRate, requestEvidenceLimit, traceScanLimitGB, type EvidenceEndpoint } from "../analysis/requestEvidence";
import type { Comparison, Metric, MetricDelta, Observation } from "../analysis/types";
import { loadRequestEvidence, type RequestEvidenceResult } from "../data/grail";
import type { Formatters } from "./format";
import { periodLabels } from "./labels";

function reading(value: number | null): Observation | null {
  return value == null ? null : { value, coverage: 1, points: [] };
}

function MetricValues({ metric, baseline, current, format }: {
  metric: Metric; baseline: number | null; current: number | null; format: Formatters;
}) {
  const delta = compareMetric(metric, reading(baseline), reading(current));
  return (
    <span className="request-evidence-cell">
      <span>{format.value(metric, baseline)} → {format.value(metric, current)}</span>
      <strong>{format.change(delta)}</strong>
    </span>
  );
}

function EvidenceTable({ result, format }: { result: RequestEvidenceResult; format: Formatters }) {
  const columns = useMemo<DataTableColumnDef<EvidenceEndpoint>[]>(() => {
    const traceColumns = (["baseline", "current"] as const).map(period => {
      const traces = new Map(result.traces?.[period].rows.map(trace => [trace.name, trace]));
      const environmentUrl = traces.size > 0 ? getEnvironmentUrl() : "";
      return {
        id: `trace-${period}`, header: `${periodLabels[period]} 트레이스`, width: 150, accessor: (row: EvidenceEndpoint) => row.name,
        cell: ({ rowData }: { rowData: EvidenceEndpoint }) => {
          const trace = traces.get(rowData.name);
          if (!trace) return <span className="muted">{result.traces?.[period].error ? "조회 불가" : rowData[period] ? "트레이스 없음" : "요청 없음"}</span>;
          return (
            <span className="request-evidence-cell">
              <Link href={distributedTraceUrl(environmentUrl, trace)} target="_blank" rel="noopener noreferrer"
                aria-label={`${rowData.name} ${periodLabels[period]} ${trace.failed ? "실패 " : ""}트레이스 (새 탭)`}
                title={format.date(Date.parse(trace.started))}>
                {trace.failed ? "실패 트레이스" : "트레이스 보기"}
              </Link>
              <small className="muted">{format.value("latency", trace.durationMs)}</small>
            </span>
          );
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
        <Heading level={3} as="h2">변화가 큰 요청과 트레이스</Heading>
        <Button variant="accent" color="primary" disabled={loading || demo} onClick={() => { void search(); }}>
          {result ? "트레이스 다시 검색" : "대표 트레이스 검색"}
        </Button>
      </div>
      <p className="muted">검색할 때만 주요 요청 최대 {requestEvidenceLimit}개와 대표 트레이스 최대 {requestEvidenceLimit * 2}개를 조회합니다. 기간당 스캔 상한은 {traceScanLimitGB}GB입니다.</p>
      {demo && <p>실데이터 보기에서 대표 트레이스를 검색할 수 있습니다.</p>}
      {loading && <p role="status">요청별 변화와 대표 트레이스를 찾는 중입니다…</p>}
      {error && <p role="alert">대표 트레이스를 불러오지 못했습니다. 다시 검색해 주세요.</p>}
      {result?.endpointWarning && <p role="status">{result.endpointWarning}</p>}
      {traceResults && (["baseline", "current"] as const).map(period => {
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
