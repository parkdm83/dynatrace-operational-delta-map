import React, { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@dynatrace/strato-components/buttons";
import { ProgressCircle } from "@dynatrace/strato-components/content";
import { ToggleButtonGroup } from "@dynatrace/strato-components/forms";
import { AppHeader, PageLayout, Surface } from "@dynatrace/strato-components/layouts";
import { Heading } from "@dynatrace/strato-components/typography";
import { analyzeEntities } from "../analysis/deltas.ts";
import { presetComparison } from "../analysis/periods.ts";
import type { ComparisonCriteria } from "../analysis/scoringConfig";
import type { Direction, EntityDelta } from "../analysis/types.ts";
import { CriteriaSettings, readStoredCriteria, storeCriteria } from "../components/CriteriaSettings";
import { EntityDetail } from "../components/EntityDetail";
import { scopeRowsToServices, withShortServiceIds } from "../components/entityPresentation";
import { createFormatters } from "../components/format";
import { Heatmap } from "../components/Heatmap";
import { directionIndicators, directionLabels, entityTypeLabels, periodLabels } from "../components/labels";
import { PeriodControls, type Preset } from "../components/PeriodControls";
import { initialFilters, Ranking, RankingFilters } from "../components/Ranking";
import { ServiceScope, type ServiceOption } from "../components/ServiceScope";
import { demoServiceHosts } from "../data/demo";
import { entityLimit, problemLimit } from "../data/queries";
import { useSnapshot } from "../data/useSnapshot";
import { buildComparisonReport } from "../report/comparisonReport";
import "../operational-delta-map.css";

const summaryFilters = [
  { label: "분석 대상", direction: "all", tone: "neutral", symbol: "◎" },
  { label: "악화된 대상", direction: "Degraded", ...directionIndicators.Degraded },
  { label: "개선된 대상", direction: "Improved", ...directionIndicators.Improved },
  { label: "주요 변화", direction: "significant", tone: "traffic", symbol: "↕" },
  { label: "높은 사용률", direction: "high-usage", tone: "degraded", symbol: "!" },
  { label: "데이터 부족", direction: "Insufficient data", ...directionIndicators["Insufficient data"] },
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
  const [selectedServices, setSelectedServices] = useState<ServiceOption[]>([]);
  const [criteria, setCriteria] = useState(readStoredCriteria);
  const [showCriteria, setShowCriteria] = useState(false);
  const [criteriaStored, setCriteriaStored] = useState(true);
  const [reportStatus, setReportStatus] = useState<"idle" | "loading" | "error">("idle");
  const [resultView, setResultView] = useState("heatmap");
  const [selected, setSelected] = useState<string | null>(null);
  const overviewRef = useRef<HTMLDivElement>(null);
  const selectionTrigger = useRef<HTMLElement | null>(null);
  const [format] = useState(createFormatters);
  const serviceIds = useMemo(() => selectedServices.map(service => service.id).sort(), [selectedServices]);
  const serviceScopeKey = JSON.stringify(serviceIds);
  const { snapshot, overview: overviewSnapshot, loading, error } = useSnapshot(comparison, demo, refresh, serviceIds);
  const comparisonProblemsComplete = snapshot != null && !snapshot.currentProblems.limited;

  const rows = useMemo(() => withShortServiceIds(snapshot?.metrics.flatMap(source => analyzeEntities(
    source.baseline.rows, source.current.rows, snapshot.problems, comparison,
    { baseline: source.baseline.limited, current: source.current.limited, problems: snapshot.currentProblems.limited },
    criteria,
  )).sort((a, b) => (b.rawScore ?? -1) - (a.rawScore ?? -1) || a.name.localeCompare(b.name)) ?? []), [snapshot, comparison, criteria]);

  const services = useMemo(() => {
    const source = overviewSnapshot?.metrics.find(metric => metric.type === "Service");
    return [...(source?.baseline.rows ?? []), ...(source?.current.rows ?? [])].map(({ id, name }) => ({ id, name }));
  }, [overviewSnapshot]);
  const scopedRows = useMemo(() => demo ? scopeRowsToServices(rows, new Set(serviceIds), demoServiceHosts(serviceIds))
    : rows, [demo, rows, serviceIds]);
  const topology = snapshot?.topology;
  const scopeStatus = topology?.limited ? `연결된 호스트 조회가 완전하지 않습니다. ${topology.error ?? topology.notice ?? "조회된 호스트만 표시합니다."}`
    : topology?.rows.length === 0 ? "두 기간에서 연결된 호스트를 찾지 못했습니다." : undefined;
  const search = filters.name.trim().toLocaleLowerCase();
  const visible = useMemo(() => scopedRows.filter(row =>
    (filters.type === initialFilters.type || filters.type === row.type)
    && matchesDirection(row, filters.direction)
    && (filters.priority === initialFilters.priority || filters.priority === row.priority)
    && (row.name.toLocaleLowerCase().includes(search) || row.id.toLocaleLowerCase().includes(search))), [filters, scopedRows, search]);
  const sources = snapshot ? [
    ...snapshot.metrics.flatMap(source => [
      { label: `${entityTypeLabels[source.type]} 지표 · ${periodLabels.baseline}`, data: source.baseline, limit: serviceIds.length ? undefined : entityLimit },
      { label: `${entityTypeLabels[source.type]} 지표 · ${periodLabels.current}`, data: source.current, limit: serviceIds.length ? undefined : entityLimit },
    ]),
    { label: `Davis 문제 · ${periodLabels.baseline}`, data: snapshot.baselineProblems, limit: problemLimit },
    { label: `Davis 문제 · ${periodLabels.current}`, data: snapshot.currentProblems, limit: problemLimit },
  ] : [];
  const issues = sources.filter(({ data }) => data.limited);
  const metricFailures = snapshot?.metrics.some(source =>
    source.current.error || source.baseline.error || source.current.notice || source.baseline.notice);
  const entity = rows.find(row => row.id === selected);
  const detailOpen = entity != null;
  const selectEntity = useCallback((id: string, trigger: HTMLElement) => {
    selectionTrigger.current = trigger;
    setSelected(id);
  }, []);
  const closeEntity = () => setSelected(null);
  useLayoutEffect(() => {
    if (overviewRef.current) overviewRef.current.inert = detailOpen;
    if (!detailOpen) {
      selectionTrigger.current?.focus({ preventScroll: true });
      selectionTrigger.current = null;
    }
  }, [detailOpen]);
  const applyCriteria = (next: ComparisonCriteria) => {
    setCriteria(next);
    setCriteriaStored(storeCriteria(next));
    setShowCriteria(false);
  };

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
  const downloadReport = async () => {
    if (!snapshot || selectedServices.length === 0 || reportStatus === "loading") return;
    setReportStatus("loading");
    try {
      const report = buildComparisonReport({
        selection: selectedServices,
        rows: scopedRows,
        comparison,
        format,
        demo,
        incomplete: snapshot.metrics.some(source => source.type === "Service" && (source.baseline.limited || source.current.limited)),
      });
      const { downloadComparisonReport } = await import("../report/downloadComparisonReport");
      await downloadComparisonReport(report);
      setReportStatus("idle");
    } catch {
      setReportStatus("error");
    }
  };

  const overview = (
    <div className="delta-workspace" ref={overviewRef}>
      <header className="comparison-intro">
        <Heading>Operational Data Map</Heading>
        <p className="muted">배포 전후나 장애 전후의 두 기간을 비교해, 먼저 조사할 대상을 찾습니다.</p>
      </header>
      <PeriodControls comparison={comparison} preset={preset} format={format} onPreset={changePreset}
        onApply={next => { setSelected(null); setComparison(next); setRefresh(Date.now()); }}
        actions={(
          <div className="comparison-actions">
            <span className={demo ? "mode mode-demo" : "mode"} key={String(demo)}><i className="dot" aria-hidden="true" />{demo ? "예시 데이터" : "실데이터"}</span>
            <Button onClick={() => { setSelected(null); setSelectedServices([]); setDemo(value => !value); }}>{demo ? "실데이터 보기" : "예시 보기"}</Button>
            <Button aria-haspopup="dialog" onClick={() => setShowCriteria(true)}>기준 설정</Button>
            <Button disabled={!snapshot || selectedServices.length === 0} loading={reportStatus === "loading"}
              title={selectedServices.length === 0 ? "배포 대상 서비스를 선택하세요." : undefined}
              onClick={() => { void downloadReport(); }}>PDF 다운로드</Button>
            <Button variant="emphasized" onClick={refreshData} disabled={loading}>새로고침</Button>
          </div>
        )} />
      <ServiceScope key={String(demo)} available={services} selected={selectedServices} comparison={comparison} demo={demo}
        onChange={services => { setSelected(null); setSelectedServices(services); }} status={scopeStatus} />
      {!demo && serviceIds.length === 0 && (
        <p className="service-scope-status">전체 보기 · 기간별 서비스와 호스트 각각 최대 {format.integer(entityLimit)}개를 조회합니다.</p>
      )}
      {!criteriaStored && <p role="status">기준은 현재 화면에 적용됐습니다. 브라우저에 저장하지 못했습니다.</p>}
      {loading && <Surface className="data-state loading-state" padding={24}><ProgressCircle aria-label="비교 데이터 조회 중" /><p role="status">Grail 지표와 Davis 문제를 조회하는 중입니다…</p></Surface>}
      {error && <Surface className="data-state" padding={24}><p role="alert" className="text-error">{error}</p></Surface>}
      {reportStatus === "error" && <p role="alert" className="text-error">PDF를 만들지 못했습니다. 다시 시도하세요.</p>}

      {snapshot && (
        <>
          {issues.length > 0 && (
            <Surface padding={16} className="issues">
              <div role="status">
                <strong>일부 조회 결과가 누락되었습니다</strong>
                <ul>{issues.map(({ label, data, limit }) => <li key={label}>
                  <strong>{label}</strong> · {data.error ?? data.notice ?? (limit == null
                    ? "선택 범위의 일부 지표만 표시합니다." : `최대 ${format.integer(limit)}개까지 표시합니다.`)}
                </li>)}</ul>
              </div>
            </Surface>
          )}
          {scopedRows.length > 0 && (
            <div className="result-controls">
              <RankingFilters filters={filters} onChange={setFilters} />
              <div className="summary-filters" role="group" aria-label="변화 상태 빠른 필터">
                {summaryFilters.map(({ label, direction, tone, symbol }) => (
                  <button type="button" className={`summary-filter ${tone}`} key={direction}
                    aria-pressed={filters.direction === direction}
                    onClick={() => setFilters({ ...initialFilters, direction })}>
                    <span className="summary-filter-symbol" aria-hidden="true">{symbol}</span>
                    <span>{label}</span>
                    <strong>{format.integer(scopedRows.filter(row => matchesDirection(row, direction)).length)}</strong>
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
              <p>서비스는 응답 시간(p95) {format.number(criteria.latency)}% 또는 실패율 {format.number(criteria.failureRate)}%p의 변화를 봅니다.</p>
              <p>호스트는 평균 CPU {format.number(criteria.cpuAverage)}%p, 최대 CPU {format.number(criteria.cpuPeak)}%p 또는 평균 메모리 {format.number(criteria.memoryAverage)}%p의 변화를 봅니다.</p>
              <p>같은 대상에서 악화와 개선이 함께 나타나면 악화를 우선 표시합니다.</p>
              <p>기준 기간에 장애가 있었다면 개선 수치는 장애 당시와 비교한 변화입니다.</p>
              <p>{demo ? "비교 설정 시각" : "최근 조회"} {format.date(snapshot.queriedAt)}</p>
              <p>기간 중 새로 시작한 Davis 문제 · {periodLabels.baseline} {problemCount(snapshot.baselineProblems)} · {periodLabels.current} {problemCount(snapshot.currentProblems)}</p>
            </div>
          </details>
        </>
      )}

      {snapshot && (scopedRows.length === 0 ? (
        <Surface className="data-state" padding={24}>
          <Heading level={2}>{metricFailures ? "지표를 비교할 수 없습니다" : "선택한 기간에 지표가 없습니다"}</Heading>
          <p>{metricFailures ? "위 조회 메시지를 확인한 다음 새로고침하세요." : "선택한 범위와 기간에 조회할 서비스 또는 호스트 지표가 없습니다."}</p>
        </Surface>
      ) : (
        <section aria-label="기간 비교 결과" className="comparison-results">
          <div className="results-toolbar">
            <ToggleButtonGroup name="result-view" aria-label="결과 보기" value={resultView} onChange={setResultView}>
              <ToggleButtonGroup.Item value="heatmap">히트맵</ToggleButtonGroup.Item>
              <ToggleButtonGroup.Item value="ranking">순위표</ToggleButtonGroup.Item>
            </ToggleButtonGroup>
            <span role="status">{serviceIds.length ? "선택 범위" : "전체"} {format.integer(scopedRows.length)}개 중 {format.integer(visible.length)}개</span>
          </div>
          {resultView === "heatmap"
            ? <Heatmap key={JSON.stringify([serviceScopeKey, filters])} rows={visible} selectedId={selected} select={selectEntity} format={format} criteria={criteria} />
            : <Ranking key={serviceScopeKey} rows={visible} selectedId={selected} select={selectEntity} comparison={comparison} format={format} criteria={criteria}
              problemsComplete={comparisonProblemsComplete} demo={demo} />}
        </section>
      ))}

      {showCriteria && <CriteriaSettings criteria={criteria} apply={applyCriteria} close={() => setShowCriteria(false)} />}
    </div>
  );

  return (
    <PageLayout>
      <PageLayout.Header>
        <AppHeader>
          <AppHeader.Navigation>
            <AppHeader.Logo as={Link} to="/" appName="Operational Data Map" />
          </AppHeader.Navigation>
        </AppHeader>
      </PageLayout.Header>
      <PageLayout.Content className="delta-canvas" aria-label="서비스와 호스트 기간 비교">
        {overview}
        {detailOpen && <div className="entity-detail-backdrop" aria-hidden="true" onClick={closeEntity} />}
      </PageLayout.Content>
      {entity && (
        <PageLayout.Details aria-label="대상 기간 비교 상세" className="entity-detail-overlay" layout="overlay"
          defaultWidth="68%" minWidth={560} maxWidth="72%" resizable={false}
          breakpoint={900} collapsed={false} onCollapsedChange={collapsed => { if (collapsed) closeEntity(); }}>
          <EntityDetail key={entity.id} entity={entity} comparison={comparison} format={format} demo={demo} close={closeEntity}
            latencyThreshold={criteria.latency} />
        </PageLayout.Details>
      )}
    </PageLayout>
  );
}
