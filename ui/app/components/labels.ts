import type { Direction, EntityType, Metric, MetricDelta, Priority } from "../analysis/types.ts";

export const koreanLocale = "ko-KR";

export const periodLabels = { baseline: "기준 기간", current: "비교 기간" };

export const entityTypeLabels: Record<EntityType, string> = { Service: "서비스", Host: "호스트" };

export const metricLabels: Record<Metric, string> = {
  latency: "응답 시간(p95)",
  requests: "요청 수",
  failures: "실패 요청 수",
  failureRate: "실패율",
  cpuAverage: "평균 CPU 사용률",
  cpuPeak: "최대 CPU 사용률",
  memoryAverage: "평균 메모리 사용률",
  memoryPeak: "최대 메모리 사용률",
};

export const directionLabels: Record<Direction, string> = {
  Degraded: "악화됨",
  Improved: "개선됨",
  "Traffic change": "트래픽 변화",
  Stable: "변화 기준 이내",
  "Insufficient data": "데이터 부족",
};

export const directionIndicators = {
  Degraded: { tone: "degraded", symbol: "×" },
  Improved: { tone: "improved", symbol: "✓" },
  "Traffic change": { tone: "traffic", symbol: "↔" },
  Stable: { tone: "neutral", symbol: "=" },
  "Insufficient data": { tone: "insufficient", symbol: "?" },
} satisfies Record<Direction, { tone: string; symbol: string }>;

export const priorityLabels: Record<Priority, string> = {
  Critical: "긴급",
  High: "높음",
  Medium: "보통",
  Low: "낮음",
  "Insufficient Data": "데이터 부족",
};

export const comparisonStatusLabels: Record<MetricDelta["status"], string> = {
  Comparable: "비교 가능",
  New: "신규",
  "Zero baseline": "기준값 0",
  "No baseline": "기준 데이터 없음",
  "No current data": "비교 데이터 없음",
  "Outside result limit": "조회 범위 초과",
};
