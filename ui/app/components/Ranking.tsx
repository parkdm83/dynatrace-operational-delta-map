import React, { useMemo, useState } from "react";
import { Select, TextInput } from "@dynatrace/strato-components/forms";
import { Surface } from "@dynatrace/strato-components/layouts";
import { DataTable, type DataTableColumnDef } from "@dynatrace/strato-components/tables";
import type { ComparisonCriteria } from "../analysis/scoringConfig";
import type { Comparison } from "../analysis/types";
import { DirectionBadge } from "./DirectionBadge";
import type { DisplayEntity } from "./entityPresentation";
import type { Formatters } from "./format";
import { directionLabels, entityTypeLabels, metricLabels, priorityLabels } from "./labels";
import { ProblemSummary, RankingPopup } from "./RankingPopup";
import { useDataReveal } from "./useDataReveal";

export const initialFilters = { name: "", type: "all", direction: "all", priority: "all" };
export type Filters = typeof initialFilters;
const typeOptions = { all: "전체 유형", ...entityTypeLabels };
const directionOptions = { all: "전체 상태", significant: "주요 변화", "high-usage": "높은 사용률", ...directionLabels };
const priorityOptions = { all: "전체 우선순위", ...priorityLabels };
const rankingTitle = "대상별 변화와 우선순위";
const problemColumnLabel = "비교 기간 Problem";

export function RankingFilters({ filters, onChange }: {
  filters: Filters; onChange: (filters: Filters) => void;
}) {
  const select = (label: string, field: "type" | "direction" | "priority", options: Record<string, string>) => (
    <Select aria-label={label} value={filters[field]} onChange={value => {
      if (value != null) onChange({ ...filters, [field]: value });
    }}>
      <Select.Content>
        {Object.entries(options).map(([value, text]) => <Select.Option key={value} value={value}>{text}</Select.Option>)}
      </Select.Content>
    </Select>
  );
  return (
    <div className="filterbar" role="group" aria-label="대상 필터">
      <TextInput aria-label="대상 이름 또는 ID로 검색" placeholder="대상 이름 또는 ID 검색" value={filters.name}
        onChange={name => onChange({ ...filters, name })} />
      {select("대상 유형", "type", typeOptions)}
      {select("변화 및 사용률", "direction", directionOptions)}
      {select("우선순위", "priority", priorityOptions)}
    </div>
  );
}

export function Ranking({ rows, selectedId, select, comparison, format, criteria, problemsComplete, demo }: {
  rows: DisplayEntity[]; selectedId: string | null; select: (id: string, trigger: HTMLElement) => void;
  comparison: Comparison; format: Formatters; problemsComplete: boolean; demo: boolean;
  criteria: ComparisonCriteria;
}) {
  const tableRef = useDataReveal(rows);
  const [popup, setPopup] = useState<{ kind: "score" | "problems"; id: string } | null>(null);
  const popupRow = rows.find(row => row.id === popup?.id);
  const columns = useMemo<DataTableColumnDef<DisplayEntity>[]>(() => [
    {
      id: "score", header: "우선순위 / 점수", accessor: row => row.score ?? -1,
      sortAccessor: row => row.rawScore ?? -1, width: 156, sortType: "number",
      cell: ({ rowData }) => (
        <button type="button" className={`priority ${rowData.priority.toLowerCase().replaceAll(" ", "-")}`}
          aria-haspopup="dialog" title="점수 산정 근거 보기" onClick={() => setPopup({ kind: "score", id: rowData.id })}>
          {priorityLabels[rowData.priority]}{rowData.score != null && ` · ${format.integer(rowData.score)}`}
        </button>
      ),
    },
    {
      id: "name", header: "대상 이름", accessor: "name", width: 188,
      cell: ({ rowData }) => (
        <button className="entity-link" type="button"
          aria-expanded={rowData.id === selectedId} aria-controls={rowData.id === selectedId ? "entity-period-detail" : undefined}
          title={rowData.shortId ? `${rowData.name} · ${rowData.id}` : rowData.name} onClick={event => select(rowData.id, event.currentTarget)}>
          <span className="entity-name-text">{rowData.name}</span>
          {rowData.shortId && <span className="entity-short-id">{rowData.shortId}</span>}
        </button>
      ),
    },
    { id: "type", header: "유형", accessor: row => entityTypeLabels[row.type], width: 84 },
    {
      id: "metric", header: "기간 비교 결과", accessor: row => metricLabels[row.primary.metric], width: 152,
      cell: ({ rowData }) => (
        <span className="period-result">
          <DirectionBadge direction={rowData.direction} />
          <small className="muted">{metricLabels[rowData.primary.metric]}</small>
        </span>
      ),
    },
    {
      id: "baseline", header: "기준값", accessor: row => row.primary.baseline?.value, width: 110, sortType: "number",
      cell: ({ rowData }) => <span>{format.value(rowData.primary.metric, rowData.primary.baseline?.value)}</span>,
    },
    {
      id: "current", header: "비교값", accessor: row => row.primary.current?.value, width: 110, sortType: "number",
      cell: ({ rowData }) => <span>{format.value(rowData.primary.metric, rowData.primary.current?.value)}</span>,
    },
    {
      id: "change", header: "변화", accessor: row => format.changeValue(row.primary) ?? undefined, width: 140, sortType: "number",
      cell: ({ rowData: { primary } }) => <span title={format.unit(primary.metric) === "%" ? undefined : `변화량 ${format.absolute(primary)}`}>
        {format.change(primary)}
      </span>,
    },
    {
      id: "problems", header: problemColumnLabel, width: 232, sortType: "number",
      accessor: row => row.comparisonProblems.length,
      cell: ({ rowData }) => {
        const problems = rowData.comparisonProblems;
        if (problems.length === 0) return <span>{problemsComplete ? "0건" : "일부 조회 누락"}</span>;
        const scored = rowData.reasons.some(reason => reason.kind === "problem");
        if (problems.length === 1 && !demo) return (
          <span className="related-problem">
            <ProblemSummary problem={problems[0]} scored={scored} demo={demo} />
            {!problemsComplete && <small className="related-problem-note">일부 조회 누락</small>}
          </span>
        );
        return (
          <span className="related-problem">
            <button type="button" className="table-text-button" aria-haspopup="dialog"
              aria-label={`${problemColumnLabel} ${format.integer(problems.length)}건${problemsComplete ? "" : " 이상"} 보기`}
              onClick={() => setPopup({ kind: "problems", id: rowData.id })}>
              {format.integer(problems.length)}건{problemsComplete ? "" : "+"} 보기
            </button>
            <small className="related-problem-note" data-scored={scored}>
              {scored ? "가점 대상" : "가점 없음"}
            </small>
          </span>
        );
      },
    },
    {
      id: "coverage", header: "데이터 수집률", accessor: row => row.coverage ?? undefined, width: 123, sortType: "number",
      cell: ({ rowData }) => <span>{format.coverage(rowData.coverage)}</span>,
    },
  ], [format, select, selectedId, problemsComplete, demo]);

  return (
    <Surface as="section" aria-label={rankingTitle} padding={12} className="workspace-panel">
      <p className="ranking-guide">비교 기간에 발생했거나 이어진 Davis 문제가 가점 대상입니다.</p>
      {rows.length > 0 ? (
        <div className="table-scroll" ref={tableRef}>
          <DataTable data={rows} columns={columns} sortable fullWidth aria-label={rankingTitle}>
            <DataTable.Pagination defaultPageSize={10} />
          </DataTable>
        </div>
      ) : <p role="status">필터 조건에 맞는 대상이 없습니다.</p>}
      {popup && popupRow && (
        <RankingPopup kind={popup.kind} row={popupRow} comparison={comparison.current} format={format} criteria={criteria}
          close={() => setPopup(null)} demo={demo} />
      )}
    </Surface>
  );
}
