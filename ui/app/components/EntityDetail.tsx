import React, { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "@dynatrace/strato-components/buttons";
import { Select } from "@dynatrace/strato-components/forms";
import { Surface, TitleBar } from "@dynatrace/strato-components/layouts";
import { SimpleTable, type SimpleTableColumnDef } from "@dynatrace/strato-components/tables";
import { Heading } from "@dynatrace/strato-components/typography";
import { ChevronRightIcon, HostsIcon, ServicesIcon, XmarkIcon } from "@dynatrace/strato-icons";
import { suggestInvestigationRange, type InvestigationMetric } from "../analysis/investigationRanges";
import { binMinutes, comparisonForElapsedRange, minute, type ElapsedRange } from "../analysis/periods.ts";
import { changedServiceMetrics } from "../analysis/requestEvidence";
import type { Comparison, MetricDelta } from "../analysis/types.ts";
import type { DisplayEntity } from "./entityPresentation";
import type { Formatters } from "./format";
import { directionLabels, entityTypeLabels, metricLabels, periodLabels } from "./labels";
import { PeriodComparisonChart, type ChartSelection } from "./PeriodComparisonChart";
import { IntervalRequestEvidence, RequestEvidence } from "./RequestEvidence";

type RequestCountRow = { metric: string; baseline: string; current: string; change: string };
const investigationActions = [
  { metric: "latency", label: "p95 급등 구간 비교" },
  { metric: "failures", label: "실패 증가 구간 비교" },
] as const;

const requestCountColumns: SimpleTableColumnDef<RequestCountRow>[] = [
  { id: "metric", header: "항목", accessor: "metric" },
  { id: "baseline", header: periodLabels.baseline, accessor: "baseline", alignment: "right" },
  { id: "current", header: periodLabels.current, accessor: "current", alignment: "right" },
  { id: "change", header: "변화율", accessor: "change", alignment: "right" },
];

function MetricValues({ delta, format }: { delta: MetricDelta; format: Formatters }) {
  return (
    <dl className="detail-metric-values">
      <div><dt>{periodLabels.baseline}</dt><dd>{format.value(delta.metric, delta.baseline?.value)}</dd></div>
      <div><dt>{periodLabels.current}</dt><dd>{format.value(delta.metric, delta.current?.value)}</dd></div>
      <div><dt>변화</dt><dd>{format.change(delta)}</dd></div>
    </dl>
  );
}

function ServiceRequestCounts({ metrics, format }: { metrics: MetricDelta[]; format: Formatters }) {
  const rows = useMemo(() => metrics.map(item => ({
    metric: metricLabels[item.metric],
    baseline: format.value(item.metric, item.baseline?.value),
    current: format.value(item.metric, item.current?.value),
    change: format.change(item),
  })), [metrics, format]);

  return (
    <section className="request-counts" aria-label="요청 건수 비교">
      <Heading level={5} as="h3">요청 건수 비교</Heading>
      <SimpleTable className="request-counts-table" data={rows} columns={requestCountColumns} variant={{ rowDensity: "condensed" }} />
    </section>
  );
}

export function EntityDetail({ entity, comparison, format, close, demo, latencyThreshold }: {
  entity: DisplayEntity; comparison: Comparison; format: Formatters; close: () => void; demo: boolean; latencyThreshold: number;
}) {
  const detailRef = useRef<HTMLElement>(null);
  const intervalId = useId();
  const requestChartId = useId();
  useLayoutEffect(() => { detailRef.current?.focus({ preventScroll: true }); }, []);
  const [selected, setSelected] = useState<{ range: ElapsedRange; metric?: InvestigationMetric } | null>(null);
  const [showRequestChart, setShowRequestChart] = useState(false);
  const [requestMetric, setRequestMetric] = useState<string>("requests");
  const range = selected?.range ?? null;
  const totalMinutes = (comparison.current.end - comparison.current.start) / minute;
  const isService = entity.type === "Service";
  const comparisonMetrics = isService
    ? entity.metrics.filter(({ metric }) => metric === "latency" || metric === "failureRate")
    : entity.metrics;
  const countMetrics = entity.metrics.filter(({ metric }) => metric === "requests" || metric === "failures");
  const requestDelta = isService ? (countMetrics.find(item => item.metric === requestMetric) ?? countMetrics[0]) : undefined;
  const observedBin = comparisonMetrics.flatMap(delta => [delta.current?.points[0], delta.baseline?.points[0]]).find(point => point != null);
  const interval = demo && observedBin ? observedBin.elapsedEndMinutes - observedBin.elapsedMinutes : binMinutes(comparison);
  const selectRange = (next: ElapsedRange, metric?: InvestigationMetric) => setSelected(previous => {
    if (previous?.range.startMinute === next.startMinute && previous.range.endMinute === next.endMinute) {
      return previous.metric === metric ? previous : { range: previous.range, metric };
    }
    return { range: next, metric };
  });
  const selection: ChartSelection | undefined = isService && interval ? {
    interval,
    range,
    onSelect: selectRange,
  } : undefined;
  const suggestions = useMemo(() => isService ? investigationActions.flatMap(action => {
    const range = suggestInvestigationRange(entity.metrics.find(delta => delta.metric === action.metric), latencyThreshold);
    return range ? [{ ...action, range }] : [];
  }) : [], [isService, entity.metrics, latencyThreshold]);
  const selectedComparison = useMemo(() => range ? comparisonForElapsedRange(comparison, range) : null, [comparison, range]);
  const title = entity.shortId ? `${entity.name} · ${entity.shortId}` : entity.name;
  const EntityIcon = isService ? ServicesIcon : HostsIcon;

  return (
    <div className="entity-detail" onKeyDown={event => {
      if (event.key === "Escape" && !event.defaultPrevented) { event.stopPropagation(); close(); }
    }}>
      <section id="entity-period-detail" ref={detailRef} tabIndex={-1} className="detail-content" aria-label={`${title} 기간 비교`}>
        <header className="entity-detail-header">
          <TitleBar showDivider={false}>
            <TitleBar.Prefix><EntityIcon className="entity-detail-icon" aria-hidden="true" /></TitleBar.Prefix>
            <TitleBar.Title>{title}</TitleBar.Title>
            <TitleBar.Subtitle>{entityTypeLabels[entity.type]} · {directionLabels[entity.direction]}</TitleBar.Subtitle>
            <TitleBar.Action>
              <Button aria-label="상세 닫기" onClick={close}><XmarkIcon aria-hidden="true" /></Button>
            </TitleBar.Action>
          </TitleBar>
          <dl className="detail-periods">
            <div><dt>{periodLabels.baseline}</dt><dd>{format.range(comparison.baseline)}</dd></div>
            <div><dt>{periodLabels.current}</dt><dd>{format.range(comparison.current)}</dd></div>
          </dl>
        </header>
        {(selection || requestDelta) && (
          <div className="chart-selection">
            <div className="chart-selection-actions" role="group" aria-label="서비스 그래프">
              {selection && suggestions.map(({ metric, label, range }) => (
                <Button key={metric} variant={selected?.metric === metric ? "emphasized" : "default"}
                  aria-pressed={selected?.metric === metric} aria-controls={selected ? intervalId : undefined}
                  onClick={() => selectRange(range, metric)}>{label}</Button>
              ))}
              {requestDelta && (
                <Button aria-expanded={showRequestChart} aria-controls={showRequestChart ? requestChartId : undefined}
                  onClick={() => setShowRequestChart(previous => !previous)}>
                  시간대별 요청 건수
                </Button>
              )}
            </div>
            {selection && (
              <p className="muted chart-selection-help">
                그래프를 드래그해 구간을 고를 수 있습니다. 한 번 누르면 한 구간이 선택됩니다. 키보드는 좌우 방향키로 이동하고 Enter로 시작과 끝을 고릅니다.
              </p>
            )}
          </div>
        )}
        <div className="detail-comparison-charts">
          {comparisonMetrics.map(delta => (
            <Surface as="section" key={delta.metric} padding={12} className="detail-chart-card">
              <Heading level={5} as="h3">{metricLabels[delta.metric]} 비교</Heading>
              <MetricValues delta={delta} format={format} />
              <PeriodComparisonChart delta={delta} totalMinutes={totalMinutes} format={format} selection={selection} />
            </Surface>
          ))}
        </div>
        {showRequestChart && requestDelta && (
          <Surface as="section" id={requestChartId} padding={12} className="detail-chart-card request-count-chart">
            <Select value={requestDelta.metric} aria-label="시간대별 요청 지표" onChange={next => { if (next != null) setRequestMetric(next); }}>
              <Select.Content>
                {countMetrics.map(item => <Select.Option key={item.metric} value={item.metric}>{metricLabels[item.metric]}</Select.Option>)}
              </Select.Content>
            </Select>
            <PeriodComparisonChart key={requestDelta.metric} delta={requestDelta} totalMinutes={totalMinutes} format={format} selection={selection} />
          </Surface>
        )}
        {isService && range && selectedComparison && interval && (
          <section id={intervalId} className="request-evidence interval-evidence" aria-label="선택 구간의 엔드포인트 비교">
            <div className="section-bar">
              <Heading level={5} as="h3">선택 구간의 엔드포인트 비교</Heading>
              <Button onClick={() => setSelected(null)}>구간 선택 해제</Button>
            </div>
            <dl className="detail-periods">
              <div><dt>경과 시간</dt><dd>{format.number(range.startMinute)}–{format.number(range.endMinute)}분</dd></div>
              <div><dt>{periodLabels.baseline}</dt><dd>{format.range(selectedComparison.baseline)}</dd></div>
              <div><dt>{periodLabels.current}</dt><dd>{format.range(selectedComparison.current)}</dd></div>
            </dl>
            {demo ? <p>실데이터 보기에서 엔드포인트를 비교하고 트레이스를 열 수 있습니다.</p> : (
              <IntervalRequestEvidence key={`${selectedComparison.baseline.start}:${selectedComparison.current.start}:${selectedComparison.current.end}`}
                serviceId={entity.id} comparison={selectedComparison} interval={interval} format={format} investigationMetric={selected?.metric} />
            )}
          </section>
        )}
        {isService && countMetrics.length > 0 && (
          <ServiceRequestCounts metrics={countMetrics} format={format} />
        )}
        {isService && changedServiceMetrics(comparisonMetrics).length > 0 && (
          <RequestEvidence serviceId={entity.id} metrics={entity.metrics} comparison={comparison} format={format} demo={demo} />
        )}
      </section>
      <Button className="entity-detail-close-rail" width="full" aria-label="상세 접기" title="상세 접기" onClick={close}>
        <ChevronRightIcon aria-hidden="true" />
      </Button>
    </div>
  );
}
