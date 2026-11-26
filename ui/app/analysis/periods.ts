import type { Comparison, Window } from "./types.ts";

export const minute = 60_000;
export const hour = 60 * minute;
export const maxDuration = 7 * 24 * hour;
const supportedIntervals = [360, 240, 180, 120, 60, 30, 15, 10, 5, 3, 2, 1];

export function binMinutes({ current, baseline }: Comparison) {
  const duration = current.end - current.start;
  const minutes = duration / minute;
  return supportedIntervals.find(interval => minutes % interval === 0
    && current.start % (interval * minute) === 0 && baseline.start % (interval * minute) === 0
    && minutes / interval >= 24 && minutes / interval <= 1500);
}

export function presetComparison(hours: number, now = Date.now()): Comparison {
  // Seven days would exceed Grail's 1,500-slot limit at one-minute resolution.
  const step = hours > 24 ? 15 * minute : minute;
  const end = Math.floor(now / step) * step;
  const start = end - hours * hour;
  return { current: { start, end }, baseline: { start: start - hours * hour, end: start } };
}

export function windowError({ baseline, current }: Comparison, now = Date.now()) {
  if (![baseline.start, baseline.end, current.start, current.end].every(Number.isFinite)) {
    return "네 개의 날짜와 시간을 모두 입력하세요.";
  }
  const duration = current.end - current.start;
  if (duration < hour || duration > maxDuration) return "기간은 1시간 이상 7일 이하여야 합니다.";
  if (baseline.end - baseline.start !== duration) return "두 기간의 길이가 같아야 합니다.";
  if (baseline.end > current.start) return "기준 기간은 비교 기간이 시작하기 전에 끝나야 합니다. 두 기간의 경계가 맞닿는 경우도 가능합니다.";
  if (current.end > now) return "비교 기간 종료 시각은 현재 시각 이후일 수 없습니다.";
  if (!binMinutes({ current, baseline })) return "Grail의 UTC 집계 경계에 맞는 시각을 선택하세요. 15분 단위로 입력해 보세요.";
  return null;
}

export function includesStart(window: Window, start: number) {
  return start >= window.start && start < window.end;
}

export interface ElapsedRange {
  startMinute: number;
  endMinute: number;
}

export function elapsedBinAt(elapsed: number, totalMinutes: number, interval: number) {
  return Math.max(0, Math.min(Math.round(totalMinutes / interval) - 1, Math.floor(elapsed / interval)));
}

export function rangeFromBins(anchor: number, head: number, interval: number): ElapsedRange {
  return { startMinute: Math.min(anchor, head) * interval, endMinute: (Math.max(anchor, head) + 1) * interval };
}

export function comparisonForElapsedRange(comparison: Comparison, range: ElapsedRange): Comparison {
  const slice = (window: Window): Window => ({
    start: window.start + Math.round(range.startMinute * minute),
    end: window.start + Math.round(range.endMinute * minute),
  });
  return { baseline: slice(comparison.baseline), current: slice(comparison.current) };
}
