import React, { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "@dynatrace/strato-components/buttons";
import { Select } from "@dynatrace/strato-components/forms";
import { Surface, TitleBar } from "@dynatrace/strato-components/layouts";
import { SimpleTable, type SimpleTableColumnDef } from "@dynatrace/strato-components/tables";
import { Heading } from "@dynatrace/strato-components/typography";
import { ChevronRightIcon, HostsIcon, ServicesIcon, XmarkIcon } from "@dynatrace/strato-icons";
import { minute } from "../analysis/periods.ts";
import { changedServiceMetrics } from "../analysis/requestEvidence";
import type { Comparison, MetricDelta } from "../analysis/types.ts";
import type { DisplayEntity } from "./entityPresentation";
import type { Formatters } from "./format";
import { directionLabels, entityTypeLabels, metricLabels, periodLabels } from "./labels";
import { PeriodComparisonChart } from "./PeriodComparisonChart";
import { RequestEvidence } from "./RequestEvidence";

type RequestCountRow = { metric: string; baseline: string; current: string; change: string };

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

function ServiceRequestCounts({ metrics, totalMinutes, format }: {
  metrics: MetricDelta[]; totalMinutes: number; format: Formatters;
}) {
  const [showChart, setShowChart] = useState(false);
  const [metric, setMetric] = useState<string>("requests");
  const delta = metrics.find(item => item.metric === metric) ?? metrics[0];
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
      {delta && (
        <details className="detail-counts" onToggle={event => setShowChart(event.currentTarget.open)}>
          <summary>시간대별 보기</summary>
          {showChart && (
            <div className="request-count-chart">
              <Select value={delta.metric} aria-label="시간대별 요청 지표" onChange={next => { if (next != null) setMetric(next); }}>
                <Select.Content>
                  {metrics.map(item => <Select.Option key={item.metric} value={item.metric}>{metricLabels[item.metric]}</Select.Option>)}
                </Select.Content>
              </Select>
              <PeriodComparisonChart key={delta.metric} delta={delta} totalMinutes={totalMinutes} format={format} />
            </div>
          )}
        </details>
      )}
    </section>
  );
}

export function EntityDetail({ entity, comparison, format, close, demo }: {
  entity: DisplayEntity; comparison: Comparison; format: Formatters; close: () => void; demo: boolean;
}) {
  const detailRef = useRef<HTMLElement>(null);
  useLayoutEffect(() => { detailRef.current?.focus({ preventScroll: true }); }, []);
  const totalMinutes = (comparison.current.end - comparison.current.start) / minute;
  const isService = entity.type === "Service";
  const comparisonMetrics = isService
    ? entity.metrics.filter(({ metric }) => metric === "latency" || metric === "failureRate")
    : entity.metrics;
  const countMetrics = entity.metrics.filter(({ metric }) => metric === "requests" || metric === "failures");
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
        {isService && changedServiceMetrics(comparisonMetrics).length > 0 && (
          <RequestEvidence serviceId={entity.id} metrics={entity.metrics} comparison={comparison} format={format} demo={demo} />
        )}
        <div className="detail-comparison-charts">
          {comparisonMetrics.map(delta => (
            <Surface as="section" key={delta.metric} padding={12} className="detail-chart-card">
              <Heading level={5} as="h3">{metricLabels[delta.metric]} 비교</Heading>
              <MetricValues delta={delta} format={format} />
              <PeriodComparisonChart delta={delta} totalMinutes={totalMinutes} format={format} />
            </Surface>
          ))}
        </div>
        {isService && countMetrics.length > 0 && (
          <ServiceRequestCounts metrics={countMetrics} totalMinutes={totalMinutes} format={format} />
        )}
      </section>
      <Button className="entity-detail-close-rail" width="full" aria-label="상세 접기" title="상세 접기" onClick={close}>
        <ChevronRightIcon aria-hidden="true" />
      </Button>
    </div>
  );
}
