import React, { useId, useState } from "react";
import { Button } from "@dynatrace/strato-components/buttons";
import { Surface } from "@dynatrace/strato-components/layouts";
import { Tooltip } from "@dynatrace/strato-components/overlays";
import { Heading } from "@dynatrace/strato-components/typography";
import { HelpIcon } from "@dynatrace/strato-icons";
import type { ComparisonCriteria } from "../analysis/scoringConfig";
import { DirectionBadge } from "./DirectionBadge";
import { directionIndicators, directionLabels, entityTypeLabels, metricLabels } from "./labels";
import type { DisplayEntity } from "./entityPresentation";
import type { Formatters } from "./format";

const pageSize = 32;

function LegendCriteria({ format, criteria }: { format: Formatters; criteria: ComparisonCriteria }) {
  const id = useId();
  return (
    <Tooltip id={id} placement="right" style={{ maxWidth: "min(440px, calc(100vw - 24px))" }} text={(
      <div className="heat-legend-help">
        <dl>
          <dt>{directionLabels.Degraded}</dt>
          <dd>응답 시간, 실패율 또는 CPU·메모리 사용률이 기준 이상 증가한 경우입니다. 악화와 개선이 함께 있으면 악화를 우선합니다.</dd>
          <dt>{directionLabels.Improved}</dt>
          <dd>같은 지표가 기준 이상 감소한 경우입니다.</dd>
          <dt>{directionLabels["Traffic change"]}</dt>
          <dd>서비스 성능 변화가 기준 이내이고, 요청 수가 기준 기간보다 {format.number(criteria.trafficThreshold)}% 이상 늘거나 줄어든 경우입니다.</dd>
          <dt>{directionLabels.Stable}</dt>
          <dd>지표를 비교할 수 있고, 악화·개선·트래픽 변화 기준에 모두 못 미친 경우입니다.</dd>
          <dt>{directionLabels["Insufficient data"]}</dt>
          <dd>비교에 필요한 데이터가 부족한 경우입니다. 지표 수집률은 두 기간 모두 {format.number(criteria.minimumCoveragePercent)}% 이상이어야 하며, 서비스는 기간당 요청 {format.integer(criteria.minimumRequests)}건 이상이 필요합니다.</dd>
        </dl>
        <div className="heat-legend-thresholds">
          <p>서비스 · 응답 시간(p95) {format.number(criteria.latency)}%, 실패율 {format.number(criteria.failureRate)}%p</p>
          <p>호스트 · 평균 CPU {format.number(criteria.cpuAverage)}%p, 최대 CPU {format.number(criteria.cpuPeak)}%p, 평균 메모리 {format.number(criteria.memoryAverage)}%p</p>
        </div>
      </div>
    )}>
      <Button size="condensed" aria-label="히트맵 판정 기준" aria-describedby={id}>
        <HelpIcon aria-hidden="true" />
      </Button>
    </Tooltip>
  );
}

function EntityGroup({ label, rows, selectedId, select, format }: {
  label: string; rows: DisplayEntity[]; selectedId: string | null;
  select: (id: string, trigger: HTMLElement) => void; format: Formatters;
}) {
  const [requestedPage, setPage] = useState(0);
  const lastPage = Math.max(0, Math.ceil(rows.length / pageSize) - 1);
  const page = Math.min(requestedPage, lastPage);
  return (
    <section className="heat-group">
      <div className="group-heading">
        <Heading level={4} as="h2">{label}</Heading><span>{format.integer(rows.length)}</span>
      </div>
      <div className="heat-grid">
        {rows.slice(page * pageSize, (page + 1) * pageSize).map((row, index) => {
          const { tone } = directionIndicators[row.direction];
          const strong = row.priority === "Critical" || row.priority === "High"
            || (row.direction === "Improved" && Math.abs(row.primary.percentage ?? 0) >= 35);
          const secondary = row.type === "Host" && row.metrics.find(({ metric }) =>
            metric === (row.primary.metric === "memoryAverage" ? "cpuAverage" : "memoryAverage"));
          return (
            <button key={row.id} className={`heat-tile ${tone}${strong ? " strong" : ""}`}
              aria-expanded={row.id === selectedId} aria-controls={row.id === selectedId ? "entity-period-detail" : undefined}
              style={{ animationDelay: `${Math.min(index, 8) * 22}ms` }} onClick={event => select(row.id, event.currentTarget)} type="button">
              <span className="tile-heading">
                <span className="tile-title" title={row.name}>{row.name}</span>
                {row.shortId && <span className="entity-short-id" title={row.id}>{row.shortId}</span>}
              </span>
              <DirectionBadge direction={row.direction} />
              <span className="tile-metric tile-primary">{metricLabels[row.primary.metric]} <b>{format.change(row.primary)}</b></span>
              {secondary && <span className="tile-metric tile-secondary">{metricLabels[secondary.metric]} <b>{format.change(secondary)}</b></span>}
              {row.highUsage.length > 0 && (
                <span className="tile-usage">
                  <span className="tile-usage-label">높은 사용률</span>
                  {row.highUsage.map(({ metric, value }) => (
                    <span key={metric}>{metric === "cpuAverage" ? "CPU" : "메모리"} <b>{format.value(metric, value)}</b></span>
                  ))}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {rows.length > pageSize && (
        <div className="heat-pager">
          <Button disabled={page === 0} onClick={() => setPage(page - 1)} aria-label={`${label} 이전 페이지`}>이전</Button>
          <span>전체 {format.integer(rows.length)}개 중 {format.integer(page * pageSize + 1)}–{format.integer(Math.min((page + 1) * pageSize, rows.length))}</span>
          <Button disabled={page === lastPage} onClick={() => setPage(page + 1)} aria-label={`${label} 다음 페이지`}>다음</Button>
        </div>
      )}
    </section>
  );
}

export function Heatmap({ rows, selectedId, select, format, criteria }: {
  rows: DisplayEntity[]; selectedId: string | null; select: (id: string, trigger: HTMLElement) => void;
  format: Formatters; criteria: ComparisonCriteria;
}) {
  const services = rows.filter(row => row.type === "Service");
  const hosts = rows.filter(row => row.type === "Host");
  return (
    <Surface as="section" aria-label="변화 히트맵" padding={12} className="workspace-panel heatmap">
      <div className="heat-legend" role="group" aria-label="히트맵 범례">
        {(Object.keys(directionIndicators) as (keyof typeof directionIndicators)[]).map(direction => (
          <DirectionBadge key={direction} direction={direction} />
        ))}
        <LegendCriteria format={format} criteria={criteria} />
      </div>
      {rows.length === 0 && <p role="status">필터 조건에 맞는 대상이 없습니다.</p>}
      {services.length > 0 && <EntityGroup label={entityTypeLabels.Service} rows={services} selectedId={selectedId} select={select} format={format} />}
      {hosts.length > 0 && (
        <>
          <EntityGroup label={entityTypeLabels.Host} rows={hosts} selectedId={selectedId} select={select} format={format} />
          <p className="heat-usage-note">높은 사용률은 비교 기간 평균 CPU 또는 메모리 사용률이 {format.number(criteria.highHostUsage)}% 이상인 경우에 표시합니다.</p>
        </>
      )}
    </Surface>
  );
}
