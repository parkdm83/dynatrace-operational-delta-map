import { getTimezone } from "@dynatrace-sdk/user-preferences";
import type { Metric, MetricDelta, Window } from "../analysis/types.ts";
import { comparisonStatusLabels, koreanLocale } from "./labels.ts";

function dateFormatter() {
  const options = { dateStyle: "medium", timeStyle: "short" } as const;
  try {
    return new Intl.DateTimeFormat(koreanLocale, { ...options, timeZone: getTimezone() || undefined });
  } catch {
    return new Intl.DateTimeFormat(koreanLocale, options);
  }
}

export function createFormatters() {
  const number = new Intl.NumberFormat(koreanLocale, { maximumFractionDigits: 2 });
  const integer = new Intl.NumberFormat(koreanLocale, { maximumFractionDigits: 0 });
  const signed = new Intl.NumberFormat(koreanLocale, { maximumFractionDigits: 2, signDisplay: "exceptZero" });
  const preciseSigned = new Intl.NumberFormat(koreanLocale, { maximumFractionDigits: 4, signDisplay: "exceptZero" });
  const coverage = new Intl.NumberFormat(koreanLocale, { style: "percent", maximumFractionDigits: 0 });
  const percentageValue = new Intl.NumberFormat(koreanLocale, { style: "percent", maximumFractionDigits: 2 });
  const date = dateFormatter();
  const unit = (metric: Metric) => metric === "latency" ? "ms"
    : metric === "requests" || metric === "failures" ? "" : "%";
  const changeValue = (delta: MetricDelta) => unit(delta.metric) === "%" ? delta.absolute : delta.percentage;
  const value = (metric: Metric, value?: number | null) => {
    if (value == null) return "—";
    if (unit(metric) === "%") {
      return percentageValue.format(value / 100);
    }
    return unit(metric) === "ms" ? `${number.format(value)} ms` : integer.format(value);
  };
  return {
    number: (value: number) => number.format(value),
    integer: (value: number) => integer.format(value),
    date: (value: number) => date.format(value),
    timeZone: date.resolvedOptions().timeZone,
    range: ({ start, end }: Window) => `${date.format(start)} → ${date.format(end)}`,
    value,
    unit,
    coverage: (value: number | null) => value == null ? "—" : coverage.format(value),
    changeValue,
    change: (delta: MetricDelta) => {
      const change = changeValue(delta);
      if (change == null) return comparisonStatusLabels[delta.status];
      const suffix = unit(delta.metric) === "%" ? "%p" : "%";
      const magnitude = Math.abs(change);
      const rounded = signed.format(change);
      if (magnitude === 0 || rounded !== "0") return `${rounded}${suffix}`;
      const precise = preciseSigned.format(change);
      if (precise !== "0") return `${precise}${suffix}`;
      return `0.0001${suffix} 미만 ${change > 0 ? "증가" : "감소"}`;
    },
    absolute: ({ metric, absolute }: MetricDelta) => absolute == null ? "—" :
      `${signed.format(absolute)}${unit(metric) === "%" ? "%p" : unit(metric) === "ms" ? " ms" : "건"}`,
  };
}

export type Formatters = ReturnType<typeof createFormatters>;
