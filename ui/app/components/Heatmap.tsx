import React, { useState } from "react";
import { Button } from "@dynatrace/strato-components/buttons";
import { Surface } from "@dynatrace/strato-components/layouts";
import { Heading } from "@dynatrace/strato-components/typography";
import { scoring } from "../analysis/scoringConfig";
import { directionLabels, entityTypeLabels, metricLabels } from "./labels";
import type { Direction } from "../analysis/types.ts";
import type { DisplayEntity } from "./entityPresentation";
import type { Formatters } from "./format";

const styles: Record<Direction, { color: string; symbol: string; label: string }> = {
  Degraded: { color: "degraded", symbol: "↑", label: directionLabels.Degraded },
  Improved: { color: "improved", symbol: "↓", label: directionLabels.Improved },
  "Traffic change": { color: "traffic", symbol: "↔", label: directionLabels["Traffic change"] },
  Stable: { color: "neutral", symbol: "·", label: directionLabels.Stable },
  "Insufficient data": { color: "insufficient", symbol: "?", label: directionLabels["Insufficient data"] },
};
const pageSize = 32;

function EntityGroup({ label, rows, select, format }: {
  label: string; rows: DisplayEntity[]; select: (id: string) => void; format: Formatters;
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
          const tone = styles[row.direction];
          const strong = row.priority === "Critical" || row.priority === "High"
            || (row.direction === "Improved" && Math.abs(row.primary.percentage ?? 0) >= 35);
          const secondary = row.type === "Host" && row.metrics.find(({ metric }) =>
            metric === (row.primary.metric === "memoryAverage" ? "cpuAverage" : "memoryAverage"));
          return (
            <button key={row.id} className={`heat-tile ${tone.color}${strong ? " strong" : ""}`}
              style={{ animationDelay: `${Math.min(index, 8) * 22}ms` }} onClick={() => select(row.id)} type="button">
              <span className="tile-title" title={row.name}>{row.name}</span>
              {row.shortId && <span className="entity-short-id" title={row.id}>{row.shortId}</span>}
              <span className="tile-status"><span aria-hidden="true">{tone.symbol}</span> {tone.label}</span>
              <span className="tile-metric">{metricLabels[row.primary.metric]} <b>{format.change(row.primary)}</b></span>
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

export function Heatmap({ rows, select, format }: { rows: DisplayEntity[]; select: (id: string) => void; format: Formatters }) {
  const services = rows.filter(row => row.type === "Service");
  const hosts = rows.filter(row => row.type === "Host");
  return (
    <Surface as="section" aria-label="변화 히트맵" padding={12} className="workspace-panel">
      <div className="legend" role="group" aria-label="히트맵 범례">
        {Object.values(styles).map(tone => (
          <span className={tone.color} key={tone.color}><b aria-hidden="true">{tone.symbol}</b> {tone.label}</span>
        ))}
      </div>
      {rows.length === 0 && <p role="status">필터 조건에 맞는 대상이 없습니다.</p>}
      {services.length > 0 && <EntityGroup label={entityTypeLabels.Service} rows={services} select={select} format={format} />}
      {hosts.length > 0 && (
        <>
          <EntityGroup label={entityTypeLabels.Host} rows={hosts} select={select} format={format} />
          <p className="heat-usage-note">높은 사용률은 비교 기간 평균 CPU 또는 메모리 사용률이 {scoring.highHostUsage}% 이상인 경우에 표시합니다.</p>
        </>
      )}
    </Surface>
  );
}
