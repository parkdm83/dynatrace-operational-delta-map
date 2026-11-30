export type EntityType = "Service" | "Host";
export type Metric = "latency" | "requests" | "failures" | "failureRate" | "cpuAverage" | "cpuPeak" | "memoryAverage" | "memoryPeak";
export type Priority = "Critical" | "High" | "Medium" | "Low" | "Insufficient Data";
export type Direction = "Degraded" | "Improved" | "Traffic change" | "Stable" | "Insufficient data";

export interface Window {
  start: number;
  end: number;
}
export interface Comparison {
  baseline: Window;
  current: Window;
}
export interface Point {
  elapsedMinutes: number;
  elapsedEndMinutes: number;
  value: number | null;
}
export interface Observation {
  value: number | null;
  coverage: number;
  points: Point[];
}
export interface EntityPeriod {
  id: string;
  name: string;
  type: EntityType;
  observations: Partial<Record<Metric, Observation>>;
}
export interface Problem {
  key: string;
  id: string;
  title: string;
  status: string | null;
  severity: string | null;
  category: string | null;
  start: number;
  end: number | null;
  entityIds: string[];
}
export interface MetricDelta {
  metric: Metric;
  baseline: Observation | null;
  current: Observation | null;
  absolute: number | null;
  percentage: number | null;
  status: "Comparable" | "New" | "Zero baseline" | "No baseline" | "No current data" | "Outside result limit";
}
export type ScoringMetric = "latency" | "failureRate" | "cpuAverage" | "cpuPeak" | "memoryAverage";
export type ScoreReason =
  | { kind: "metric"; metric: ScoringMetric; coverage: number; points: number }
  | { kind: "serviceImpact"; points: number;
      traffic: { requests: number; requestsPerDay: number; points: number } | null;
      additionalFailures: { count: number; points: number } | null }
  | { kind: "persistence"; metric: "latency" | "failureRate"; minutes: number; points: number }
  | { kind: "problem"; points: number }
  | { kind: "scoreCap"; total: number }
  | { kind: "volume" | "requestCoverage" | "metricCoverage" | "incompleteProblems" | "noDegradation" | "strongestHostSignal" };

export interface EntityDelta {
  id: string;
  name: string;
  type: EntityType;
  metrics: MetricDelta[];
  primary: MetricDelta;
  direction: Direction;
  score: number | null;
  rawScore: number | null;
  priority: Priority;
  reasons: ScoreReason[];
  coverage: number | null;
  highUsage: { metric: "cpuAverage" | "memoryAverage"; value: number }[];
  comparisonProblems: Problem[];
}
