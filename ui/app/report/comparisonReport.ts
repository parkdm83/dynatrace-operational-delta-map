import { minute } from "../analysis/periods.ts";
import type { Comparison, Direction, Point } from "../analysis/types.ts";
import type { DisplayEntity } from "../components/entityPresentation";
import type { Formatters } from "../components/format";
import { metricLabels } from "../components/labels.ts";
import type { ServiceOption } from "../components/ServiceScope";

export const reportDirections = ["Improved", "Degraded", "Stable", "Traffic change", "Insufficient data"] as const;
const metricKeys = ["latency", "failureRate", "requests"] as const;

export interface ReportMetric {
  name: string;
  unit: string;
  baseline: string;
  current: string;
  change: string;
  baselinePoints: Point[];
  currentPoints: Point[];
}

export interface ReportService {
  name: string;
  direction: Direction;
  metrics: ReportMetric[];
}

export function buildComparisonReport({ selection, rows, comparison, format, demo, incomplete }: {
  selection: ServiceOption[]; rows: DisplayEntity[]; comparison: Comparison; format: Formatters; demo: boolean; incomplete: boolean;
}) {
  const byId = new Map(rows.filter(row => row.type === "Service").map(row => [row.id, row]));
  const services: ReportService[] = selection.map(option => {
    const row = byId.get(option.id);
    const name = row?.name ?? option.name;
    const shortId = row?.shortId ?? option.shortId;
    return {
      name: shortId ? `${name} · ${shortId}` : name,
      direction: row?.direction ?? "Insufficient data",
      metrics: metricKeys.map(metric => {
        const delta = row?.metrics.find(item => item.metric === metric);
        return {
          name: metricLabels[metric],
          unit: format.unit(metric) || "건",
          baseline: format.value(metric, delta?.baseline?.value),
          current: format.value(metric, delta?.current?.value),
          change: delta ? format.change(delta) : "데이터 없음",
          baselinePoints: delta?.baseline?.points ?? [],
          currentPoints: delta?.current?.points ?? [],
        };
      }),
    };
  });

  return {
    baseline: format.range(comparison.baseline),
    current: format.range(comparison.current),
    timeZone: format.timeZone,
    totalMinutes: (comparison.current.end - comparison.current.start) / minute,
    services,
    demo,
    incomplete,
  };
}

export type ComparisonReport = ReturnType<typeof buildComparisonReport>;
