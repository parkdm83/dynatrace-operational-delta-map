import { getEnvironmentUrl } from "@dynatrace-sdk/app-environment";
import { Button } from "@dynatrace/strato-components/buttons";
import { Modal } from "@dynatrace/strato-components/overlays";
import { Link } from "@dynatrace/strato-components/typography";
import React from "react";
import { scoring, type ComparisonCriteria } from "../analysis/scoringConfig";
import type { Problem, ScoreReason, Window } from "../analysis/types";
import type { DisplayEntity } from "./entityPresentation";
import type { Formatters } from "./format";
import { metricLabels, periodLabels, priorityLabels } from "./labels";

function ProblemLink({ problem }: { problem: Problem }) {
  const path = `/ui/apps/dynatrace.davis.problems/problem/${encodeURIComponent(problem.key)}`;
  return (
    <Link href={new URL(path, getEnvironmentUrl()).href} target="_blank" rel="noopener noreferrer"
      title={problem.title} aria-label={`${problem.id} 문제 상세 (새 탭)`}>
      {problem.id}
    </Link>
  );
}

export function ProblemSummary({ problem, scored, demo }: { problem: Problem; scored: boolean; demo: boolean }) {
  return (
    <span className="related-problem">
      <span className="related-problem-heading">
        {demo ? <strong>{problem.id}</strong> : <ProblemLink problem={problem} />}
        <span className="related-problem-title" title={problem.title}>{problem.title}</span>
      </span>
      <small className="related-problem-note" data-scored={scored}>
        {scored ? "가점 대상" : "가점 없음"}
      </small>
    </span>
  );
}

function explain(reason: ScoreReason, row: DisplayEntity, format: Formatters, criteria: ComparisonCriteria) {
  const coverage = `${format.number(criteria.minimumCoveragePercent)}%`;
  switch (reason.kind) {
    case "metric": {
      const delta = row.metrics.find(item => item.metric === reason.metric);
      const threshold = criteria[reason.metric];
      const unit = reason.metric === "latency" ? "%" : "%p";
      const change = delta ? ` ${format.change(delta)}` : "";
      return `${metricLabels[reason.metric]}${change} (악화 기준 ${format.number(threshold)}${unit}, 수집률 ${format.coverage(reason.coverage)}) · +${format.integer(reason.points)}점`;
    }
    case "serviceImpact": {
      const { traffic, additionalFailures } = reason;
      const evidence = [
        traffic && `비교 기간 요청 ${format.integer(traffic.requests)}건 · 24시간 환산 ${format.integer(traffic.requestsPerDay)}건 (+${traffic.points}점)`,
        additionalFailures && `추정 추가 실패 ${format.integer(additionalFailures.count)}건 (+${additionalFailures.points}점)`,
      ].filter(Boolean).join(" / ");
      const rule = traffic && additionalFailures ? " · 두 가점 중 큰 값 적용" : "";
      return `영향 가점 +${reason.points}점 · ${evidence}${rule}`;
    }
    case "persistence": return `${metricLabels[reason.metric]} 악화 연속 ${format.number(reason.minutes)}분 · 지속 가점 +${reason.points}점`;
    case "problem": return `비교 기간에 관련 Davis 문제 ${format.integer(row.comparisonProblems.length)}건 확인 · 대상당 한 번 +${format.integer(reason.points)}점`;
    case "volume": return `서비스 점수 산정에는 두 기간 각각 요청 ${format.integer(criteria.minimumRequests)}건 이상이 필요합니다.`;
    case "requestCoverage": return `두 기간 중 요청 수 지표의 수집률이 ${coverage} 미만인 기간이 있습니다.`;
    case "metricCoverage": return `일부 지표는 두 기간의 값과 ${coverage} 이상의 수집률이 확보되지 않아 비교에서 제외했습니다.`;
    case "incompleteProblems": return "관련 문제 조회가 일부 누락되어 Davis 문제 가점을 제외했습니다.";
    case "noDegradation": return "악화 기준을 넘은 지표가 없어 지표 점수는 0점입니다.";
    case "strongestHostSignal": return "호스트 지표 중 점수가 가장 높은 항목 하나를 반영했습니다.";
    case "scoreCap": return `합산 ${format.integer(reason.total)}점 · 표시 점수 상한 ${format.integer(scoring.maxScore)}점`;
  }
}

function RelatedProblems({ row, comparison, format, demo }: {
  row: DisplayEntity; comparison: Window; format: Formatters; demo: boolean;
}) {
  const bonus = row.reasons.find(reason => reason.kind === "problem");
  const bonusLabel = row.score == null ? "Davis 문제 가점 산정 보류"
    : `Davis 문제 가점 ${bonus ? "+" : ""}${format.integer(bonus?.points ?? 0)}점`;
  const explanation = bonus ? "비교 기간에 걸친 문제가 있어 대상당 한 번 가점을 적용합니다."
    : row.reasons.some(reason => reason.kind === "incompleteProblems") ? "비교 기간의 문제 조회가 일부 누락되어 Davis 가점을 적용하지 않았습니다."
      : "지표 데이터가 부족해 이 대상의 점수 산정이 보류됐습니다.";
  return (
    <>
      <dl className="problem-periods">
        <div><dt>{periodLabels.current}</dt><dd>{format.range(comparison)}</dd></div>
      </dl>
      <div className="problem-score-summary">
        <strong>{bonusLabel}</strong>
        <p>{explanation}</p>
      </div>
      <ul>
        {row.comparisonProblems.map(problem => (
          <li key={problem.key}>
            <ProblemSummary problem={problem} scored={bonus != null} demo={demo} />
            <small className="related-problem-note">
              발생 {format.date(problem.start)}{problem.end != null && ` · 종료 ${format.date(problem.end)}`}
              {problem.end == null && problem.status === "ACTIVE" && " · 진행 중"}
            </small>
          </li>
        ))}
      </ul>
    </>
  );
}

export function RankingPopup({ kind, row, comparison, format, criteria, close, demo }: {
  kind: "score" | "problems"; row: DisplayEntity; comparison: Window; format: Formatters; close: () => void; demo: boolean;
  criteria: ComparisonCriteria;
}) {
  const title = kind === "score" ? "우선순위 점수 근거" : "비교 기간 Problem";
  return (
    <Modal show onDismiss={close} title={title}
      footer={<Button onClick={close}>닫기</Button>}>
      <div className="ranking-popup">
        <strong>{row.shortId ? `${row.name} · ${row.shortId}` : row.name}</strong>
        {kind === "score" ? (
          <>
            <p>{priorityLabels[row.priority]}{row.score != null && ` · ${format.integer(row.score)}점`}</p>
            <ul>
              {row.reasons.map(reason => (
                <li key={reason.kind === "metric" ? reason.metric : reason.kind}>{explain(reason, row, format, criteria)}</li>
              ))}
              {row.comparisonProblems.length === 0 && !row.reasons.some(reason => reason.kind === "incompleteProblems") && (
                <li>비교 기간에 이 대상과 연결된 Davis 문제는 0건입니다.</li>
              )}
            </ul>
            {row.score != null && (
              <p>보통 {scoring.medium}점, 높음 {scoring.high}점, 긴급 {scoring.critical}점부터 적용됩니다.</p>
            )}
          </>
        ) : <RelatedProblems row={row} comparison={comparison} format={format} demo={demo} />}
      </div>
    </Modal>
  );
}
