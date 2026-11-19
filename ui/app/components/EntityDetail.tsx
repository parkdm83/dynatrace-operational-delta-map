import React, { useLayoutEffect, useRef, useState } from "react";
import { Button } from "@dynatrace/strato-components/buttons";
import { XYChart } from "@dynatrace/strato-components/charts";
import { Select } from "@dynatrace/strato-components/forms";
import { Sheet } from "@dynatrace/strato-components/overlays";
import { Heading } from "@dynatrace/strato-components/typography";
import { hour } from "../analysis/periods.ts";
import { changedServiceMetrics } from "../analysis/requestEvidence";
import type { Comparison, Metric, MetricDelta } from "../analysis/types.ts";
import type { DisplayEntity } from "./entityPresentation";
import type { Formatters } from "./format";
import { metricLabels, periodLabels } from "./labels";
import { RequestEvidence } from "./RequestEvidence";
import { ServiceComparisonChart } from "./ServiceComparisonChart";
import { useDataReveal } from "./useDataReveal";

const elapsedAxisLabel = "경과 시간";

function MetricChart({ delta, hours, format }: { delta: MetricDelta; hours: number; format: Formatters }) {
  const chartRef = useRef<HTMLDivElement>(null);
  const data = [
    ...(delta.baseline?.points ?? []).map(point => ({ ...point, period: periodLabels.baseline })),
    ...(delta.current?.points ?? []).map(point => ({ ...point, period: periodLabels.current })),
  ].filter(point => point.value != null).map(point => ({
    from: point.elapsedMinutes / 60, to: point.elapsedEndMinutes / 60, value: point.value, period: point.period,
  })).filter(point => point.to > point.from);
  const hasData = data.length > 0;

  useLayoutEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    // Strato hardcodes the accessible axis name separately from XAxis.label.
    const localizeAxis = () => {
      chart.querySelector('[role="group"][aria-label="Bottom axis"]')
        ?.setAttribute("aria-label", elapsedAxisLabel);
    };
    localizeAxis();
    const observer = new MutationObserver(localizeAxis);
    observer.observe(chart, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-label"] });
    return () => observer.disconnect();
  }, [hasData]);

  if (!hasData) return <p role="status">두 기간 모두 이 지표의 데이터가 없습니다.</p>;
  const unit = format.unit(delta.metric);
  return (
    <div ref={chartRef}>
      <XYChart data={data} height={238} aria-label={`${elapsedAxisLabel}별 ${metricLabels[delta.metric]} 비교 그래프`}>
        <XYChart.LineSeries xAxisId="elapsed" yAxisId="value" x0Accessor="from" x1Accessor="to"
          y0Accessor="value" nameAccessor="period" seriesIdAccessor="period" pointsDisplay="always" />
        <XYChart.XAxis id="elapsed" type="numerical" position="bottom" label={`${elapsedAxisLabel}(시간)`} min={0}
          max={hours} formatter={format.number} gapPolicy={{ threshold: 0.000001 }} />
        <XYChart.YAxis id="value" type="numerical" position="left" label={unit || "건수"} formatter={format.number} />
      </XYChart>
    </div>
  );
}

function MetricValues({ delta, format }: { delta: MetricDelta; format: Formatters }) {
  return (
    <div className="detail-metric-values">
      <div><span>{periodLabels.baseline}</span><strong>{format.value(delta.metric, delta.baseline?.value)}</strong></div>
      <div><span>{periodLabels.current}</span><strong>{format.value(delta.metric, delta.current?.value)}</strong></div>
      <div><span>변화</span><strong>{format.change(delta)}</strong></div>
    </div>
  );
}

function SelectableComparison({ metrics, initialMetric, hours, format }: {
  metrics: MetricDelta[]; initialMetric: Metric; hours: number; format: Formatters;
}) {
  const [metric, setMetric] = useState<string>(initialMetric);
  const delta = metrics.find(item => item.metric === metric) ?? metrics[0];
  const chartMotionRef = useDataReveal(delta.metric);
  return (
    <section>
      <div className="section-bar">
        <Heading level={3} as="h2">지표 비교</Heading>
        <Select value={metric} aria-label="그래프 지표 선택" onChange={next => { if (next != null) setMetric(next); }}>
          <Select.Content>
            {metrics.map(({ metric }) => <Select.Option key={metric} value={metric}>{metricLabels[metric]}</Select.Option>)}
          </Select.Content>
        </Select>
      </div>
      <MetricValues key={delta.metric} delta={delta} format={format} />
      <div className="detail-chart" ref={chartMotionRef}>
        <MetricChart delta={delta} hours={hours} format={format} />
      </div>
    </section>
  );
}

export function EntityDetail({ entity, comparison, format, close, demo }: {
  entity: DisplayEntity; comparison: Comparison; format: Formatters; close: () => void; demo: boolean;
}) {
  const [animate, setAnimate] = useState(true);
  const [showCounts, setShowCounts] = useState(false);
  const hours = (comparison.current.end - comparison.current.start) / hour;
  const serviceMetrics = entity.metrics.filter(({ metric }) => metric === "latency" || metric === "failureRate");
  const countMetrics = entity.metrics.filter(({ metric }) => metric === "requests" || metric === "failures");
  const title = entity.shortId ? `${entity.name} · ${entity.shortId}` : entity.name;

  return (
    <Sheet show title={title} aria-label={`${title} 기간 비교`} onDismiss={close}
      className="entity-sheet" actions={<Button onClick={close}>닫기</Button>}>
      <div className="detail-content">
        <dl className="detail-periods">
          <div><dt>{periodLabels.baseline}</dt><dd>{format.range(comparison.baseline)}</dd></div>
          <div><dt>{periodLabels.current}</dt><dd>{format.range(comparison.current)}</dd></div>
        </dl>
        {entity.type === "Service" ? (
          <>
            {changedServiceMetrics(serviceMetrics).length > 0 && (
              <RequestEvidence serviceId={entity.id} metrics={entity.metrics} comparison={comparison} format={format} demo={demo} />
            )}
            <div className="comparison-motion-controls">
              <Button onClick={() => setAnimate(previous => !previous)}>{animate ? "그래프 효과 끄기" : "그래프 효과 켜기"}</Button>
            </div>
            {serviceMetrics.map(delta => (
              <section key={delta.metric}>
                <Heading level={3} as="h2">{metricLabels[delta.metric]} 비교</Heading>
                <MetricValues delta={delta} format={format} />
                <ServiceComparisonChart delta={delta} totalMinutes={hours * 60} format={format} animate={animate} />
              </section>
            ))}
            <details className="detail-counts" onToggle={event => setShowCounts(event.currentTarget.open)}>
              <summary>요청 수와 실패 요청 수</summary>
              {showCounts && <SelectableComparison metrics={countMetrics} initialMetric="requests" hours={hours} format={format} />}
            </details>
          </>
        ) : <SelectableComparison metrics={entity.metrics} initialMetric={entity.primary.metric} hours={hours} format={format} />}
      </div>
    </Sheet>
  );
}
