import React, { useCallback, useMemo, useState } from "react";
import { Button } from "@dynatrace/strato-components/buttons";
import { ProgressCircle } from "@dynatrace/strato-components/content";
import { ToggleButtonGroup } from "@dynatrace/strato-components/forms";
import { Surface } from "@dynatrace/strato-components/layouts";
import { Heading } from "@dynatrace/strato-components/typography";
import { analyzeEntities } from "../analysis/deltas.ts";
import { presetComparison } from "../analysis/periods.ts";
import { scoring } from "../analysis/scoringConfig";
import type { Direction, EntityDelta } from "../analysis/types.ts";
import { EntityDetail } from "../components/EntityDetail";
import { withShortServiceIds } from "../components/entityPresentation";
import { createFormatters } from "../components/format";
import { Heatmap } from "../components/Heatmap";
import { directionLabels, entityTypeLabels, periodLabels } from "../components/labels";
import { PeriodControls, type Preset } from "../components/PeriodControls";
import { initialFilters, Ranking, RankingFilters } from "../components/Ranking";
import { entityLimit, problemLimit } from "../data/queries";
import { useSnapshot } from "../data/useSnapshot";
import "../operational-delta-map.css";

const summaryFilters = [
  { label: "분석 대상", direction: "all", tone: "accent" },
  { label: "악화된 대상", direction: "Degraded", tone: "degraded" },
  { label: "개선된 대상", direction: "Improved", tone: "improved" },
  { label: "주요 변화", direction: "significant", tone: "traffic" },
  { label: "높은 사용률", direction: "high-usage", tone: "insufficient" },
  { label: "데이터 부족", direction: "Insufficient data", tone: "insufficient" },
] as const;

const significantDirections = new Set<Direction>(["Degraded", "Improved", "Traffic change"]);

function matchesDirection(row: EntityDelta, filter: string) {
  if (filter === "all") return true;
  if (filter === "high-usage") return row.highUsage.length > 0;
  return filter === "significant" ? significantDirections.has(row.direction) : row.direction === filter;
}

export function Home() {
  const [comparison, setComparison] = useState(() => presetComparison(24));
  const [preset, setPreset] = useState<Preset>("24");
  const [demo, setDemo] = useState(false);
  const [refresh, setRefresh] = useState(() => Date.now());
  const [filters, setFilters] = useState(initialFilters);
  const [resultView, setResultView] = useState("heatmap");
  const [selected, setSelected] = useState<string | null>(null);
  const [format] = useState(createFormatters);
  const { snapshot, loading, error } = useSnapshot(comparison, demo, refresh);
  const comparisonProblemsComplete = snapshot != null && !snapshot.currentProblems.limited;

  const rows = useMemo(() => withShortServiceIds(snapshot?.metrics.flatMap(source => analyzeEntities(
    source.baseline.rows, source.current.rows, snapshot.problems, comparison,
    { baseline: source.baseline.limited, current: source.current.limited, problems: snapshot.currentProblems.limited },
  )).sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.name.localeCompare(b.name)) ?? []), [snapshot, comparison]);

  const search = filters.name.trim().toLocaleLowerCase();
  const visible = useMemo(() => rows.filter(row =>
    (filters.type === initialFilters.type || filters.type === row.type)
    && matchesDirection(row, filters.direction)
    && (filters.priority === initialFilters.priority || filters.priority === row.priority)
    && (row.name.toLocaleLowerCase().includes(search) || row.id.toLocaleLowerCase().includes(search))), [filters, rows, search]);
  const sources = snapshot ? [
    ...snapshot.metrics.flatMap(source => [
      { label: `${entityTypeLabels[source.type]} 지표 · ${periodLabels.baseline}`, data: source.baseline, limit: entityLimit },
      { label: `${entityTypeLabels[source.type]} 지표 · ${periodLabels.current}`, data: source.current, limit: entityLimit },
    ]),
    { label: `Davis 문제 · ${periodLabels.baseline}`, data: snapshot.baselineProblems, limit: problemLimit },
    { label: `Davis 문제 · ${periodLabels.current}`, data: snapshot.currentProblems, limit: problemLimit },
  ] : [];
  const issues = sources.filter(({ data }) => data.limited);
  const metricFailures = snapshot?.metrics.some(source =>
    source.current.error || source.baseline.error || source.current.notice || source.baseline.notice);
  const entity = rows.find(row => row.id === selected);
  const selectEntity = useCallback((id: string) => setSelected(id), []);

  const refreshData = () => {
    setSelected(null);
    if (preset !== "custom") setComparison(presetComparison(Number(preset)));
    setRefresh(Date.now());
  };
  const changePreset = (next: Preset) => {
    setPreset(next);
    if (next !== "custom") {
      setSelected(null);
      setComparison(presetComparison(Number(next)));
      setRefresh(Date.now());
    }
  };
  const problemCount = (slice: { rows: unknown[]; limited: boolean; error?: string }) => {
    if (slice.error) return "조회 불가";
    return format.integer(slice.rows.length) + (slice.limited ? "+" : "");
  };

  return (
    <div className="delta-workspace">
      <PeriodControls comparison={comparison} preset={preset} format={format} onPreset={changePreset}
        onApply={next => { setSelected(null); setComparison(next); setRefresh(Date.now()); }}
        actions={(
          <div className="comparison-actions">
            <span className={demo ? "mode mode-demo" : "mode"} key={String(demo)}><i className="dot" aria-hidden="true" />{demo ? "예시 데이터" : "실데이터"}</span>
            <Button onClick={() => { setSelected(null); setDemo(value => !value); }}>{demo ? "실데이터 보기" : "예시 보기"}</Button>
            <Button variant="emphasized" onClick={refreshData} disabled={loading}>새로고침</Button>
          </div>
        )} />

      {loading && <Surface className="data-state loading-state" padding={24}><ProgressCircle aria-label="비교 데이터 조회 중" /><p role="status">Grail 지표와 Davis 문제를 조회하는 중입니다…</p></Surface>}
      {error && <Surface className="data-state" padding={24}><p role="alert" className="text-error">{error}</p></Surface>}

      {snapshot && (
        <>
          {issues.length > 0 && (
            <Surface padding={16} className="issues">
              <div role="status">
                <strong>일부 조회 결과가 누락되었습니다</strong>
                <ul>{issues.map(({ label, data, limit }) => <li key={label}>
                  <strong>{label}</strong> · {data.error ?? data.notice ?? `최대 ${format.integer(limit)}개까지 표시합니다.`}
                </li>)}</ul>
              </div>
            </Surface>
          )}

          {rows.length > 0 && (
            <div className="result-controls">
              <RankingFilters filters={filters} onChange={setFilters} />
              <div className="summary-filters" role="group" aria-label="변화 상태 빠른 필터">
                {summaryFilters.map(({ label, direction, tone }) => (
                  <button type="button" className={`summary-filter ${tone}`} key={direction}
                    aria-pressed={filters.direction === direction}
                    onClick={() => setFilters({ ...initialFilters, direction })}>
                    <span>{label}</span>
                    <strong>{format.integer(rows.filter(row => matchesDirection(row, direction)).length)}</strong>
                  </button>
                ))}
              </div>
            </div>
          )}
          <details className="comparison-guide">
            <summary>판정 기준 및 조회 정보</summary>
            <div className="comparison-guide-content">
              <p><strong>{directionLabels.Degraded}</strong> 비교 기간의 지표가 기준 기간보다 정해진 기준 이상 나빠졌습니다.</p>
              <p><strong>{directionLabels.Improved}</strong> 비교 기간의 지표가 기준 기간보다 정해진 기준 이상 좋아졌습니다.</p>
              <p>서비스는 응답 시간(p95) {scoring.latency.threshold}% 또는 실패율 {format.number(scoring.failureRate.threshold)}%p의 변화를 봅니다.</p>
              <p>호스트는 평균 CPU {scoring.cpuAverage.threshold}%p, 최대 CPU {scoring.cpuPeak.threshold}%p 또는 평균 메모리 {scoring.memoryAverage.threshold}%p의 변화를 봅니다.</p>
              <p>같은 대상에서 악화와 개선이 함께 나타나면 악화를 우선 표시합니다.</p>
              <p>기준 기간에 장애가 있었다면 개선 수치는 장애 당시와 비교한 변화입니다.</p>
              <p>{demo ? "비교 설정 시각" : "최근 조회"} {format.date(snapshot.queriedAt)}</p>
              <p>기간 중 새로 시작한 Davis 문제 · {periodLabels.baseline} {problemCount(snapshot.baselineProblems)} · {periodLabels.current} {problemCount(snapshot.currentProblems)}</p>
            </div>
          </details>

          {rows.length === 0 ? <Surface className="data-state" padding={24}>
            <Heading level={2}>{metricFailures ? "지표를 비교할 수 없습니다" : "선택한 기간에 지표가 없습니다"}</Heading>
            <p>{metricFailures ? "위 조회 메시지를 확인한 다음 새로고침하세요." : "선택한 두 기간에 조회할 수 있는 서비스 또는 호스트 지표가 없습니다."}</p>
          </Surface> : (
            <section aria-label="기간 비교 결과" className="comparison-results">
              <div className="results-toolbar">
                <ToggleButtonGroup name="result-view" aria-label="결과 보기" value={resultView} onChange={setResultView}>
                  <ToggleButtonGroup.Item value="heatmap">히트맵</ToggleButtonGroup.Item>
                  <ToggleButtonGroup.Item value="ranking">순위표</ToggleButtonGroup.Item>
                </ToggleButtonGroup>
                <span role="status">전체 {format.integer(rows.length)}개 중 {format.integer(visible.length)}개</span>
              </div>
              {resultView === "heatmap"
                ? <Heatmap key={JSON.stringify(filters)} rows={visible} select={selectEntity} format={format} />
                : <Ranking rows={visible} select={selectEntity} comparison={comparison} format={format} problemsComplete={comparisonProblemsComplete} demo={demo} />}
            </section>
          )}
        </>
      )}

      {entity && <EntityDetail key={entity.id} entity={entity} comparison={comparison} format={format} demo={demo}
        close={() => setSelected(null)} />}
    </div>
  );
}
