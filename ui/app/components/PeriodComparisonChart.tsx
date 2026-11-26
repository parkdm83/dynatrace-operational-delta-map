import React, { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { elapsedBinAt, rangeFromBins, type ElapsedRange } from "../analysis/periods";
import type { MetricDelta, Point } from "../analysis/types";
import type { Formatters } from "./format";
import { metricLabels, periodLabels } from "./labels";

const chartHeight = 160;
const plotLeft = 60;
const plotTop = 18;
const plotBottom = chartHeight - 36;
const tickNumber = new Intl.NumberFormat("ko-KR", { maximumFractionDigits: 6 });

export interface ChartSelection {
  interval: number;
  range: ElapsedRange | null;
  onSelect: (range: ElapsedRange) => void;
}

function makeLine(points: Point[], x: (minute: number) => number, y: (value: number) => number) {
  const segments: string[] = [];
  const isolated: { x: number; y: number }[] = [];
  points.forEach((point, index) => {
    if (point.value == null) return;
    const before = points[index - 1];
    const after = points[index + 1];
    const connectsBefore = before?.value != null && before.elapsedEndMinutes === point.elapsedMinutes;
    const connectsAfter = after?.value != null && point.elapsedEndMinutes === after.elapsedMinutes;
    const position = { x: x(point.elapsedMinutes), y: y(point.value) };
    segments.push(`${connectsBefore ? "L" : "M"}${position.x.toFixed(2)} ${position.y.toFixed(2)}`);
    if (!connectsBefore && !connectsAfter) isolated.push(position);
  });
  return { path: segments.join(" "), isolated };
}

export function PeriodComparisonChart({ delta, totalMinutes, format, selection }: {
  delta: MetricDelta; totalMinutes: number; format: Formatters; selection?: ChartSelection;
}) {
  const id = useId();
  const container = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [cursor, setCursor] = useState<{ index: number; keyboard: boolean } | null>(null);
  const drag = useRef<{ id: number; anchor: number } | null>(null);
  const [pointerRange, setPointerRange] = useState<ElapsedRange | null>(null);
  const [keyboardAnchor, setKeyboardAnchor] = useState<number | null>(null);
  useLayoutEffect(() => {
    const node = container.current;
    if (!node) return;
    const resize = (pixels: number) => setWidth(Math.max(210, Math.round(pixels)));
    resize(node.getBoundingClientRect().width);
    const observer = new ResizeObserver(([entry]) => resize(entry.contentRect.width));
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const plotWidth = width - plotLeft - 30;
  const x = (minute: number) => plotLeft + minute / totalMinutes * plotWidth;
  const unit = format.unit(delta.metric);
  const axisUnit = unit === "%" ? "" : unit || "건";
  const model = useMemo(() => {
    const baselinePoints = delta.baseline?.points ?? [];
    const currentPoints = delta.current?.points ?? [];
    const values = [...baselinePoints, ...currentPoints].flatMap(point => point.value == null ? [] : [point.value]);
    const peak = Math.max(0, ...values);
    const targetStep = peak > 0 ? peak / 4 : 0.25;
    const scale = 10 ** Math.floor(Math.log10(targetStep));
    const niceStep = ([1, 2, 2.5, 5].find(n => n * scale >= targetStep) ?? 10) * scale;
    const step = unit === "" ? Math.max(1, Math.ceil(niceStep)) : niceStep;
    const levels = Math.ceil(peak / step) || 4;
    const y = (value: number) => plotBottom - (plotBottom - plotTop) * value / (levels * step);
    const toX = (minute: number) => plotLeft + minute / totalMinutes * plotWidth;
    const times = [...new Set([...baselinePoints, ...currentPoints].map(point => point.elapsedMinutes))].sort((a, b) => a - b);
    return {
      ticks: Array.from({ length: levels + 1 }, (_, index) => index * step), y, times,
      hasData: values.length > 0,
      baseline: makeLine(baselinePoints, toX, y), current: makeLine(currentPoints, toX, y),
      baselineValues: new Map(baselinePoints.map(point => [point.elapsedMinutes, point.value])),
      currentValues: new Map(currentPoints.map(point => [point.elapsedMinutes, point.value])),
    };
  }, [delta, totalMinutes, plotWidth, unit]);

  const elapsed = cursor == null ? undefined : model.times[cursor.index];
  const cursorBin = selection && elapsed != null ? Math.round(elapsed / selection.interval) : null;
  const keyboardRange = selection && keyboardAnchor != null && cursorBin != null
    ? rangeFromBins(keyboardAnchor, cursorBin, selection.interval) : null;
  const highlighted = pointerRange ?? keyboardRange ?? selection?.range;
  const tickCount = width < 400 ? 3 : 6;
  const graphLabel = `경과 시간별 ${metricLabels[delta.metric]} 비교 그래프`;
  const series = [
    { id: "baseline", line: model.baseline, label: periodLabels.baseline },
    { id: "current", line: model.current, label: periodLabels.current },
  ];

  const pointerPosition = (event: React.PointerEvent<SVGSVGElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return {
      elapsed: ((event.clientX - bounds.left) * width / bounds.width - plotLeft) / plotWidth * totalMinutes,
      y: (event.clientY - bounds.top) * chartHeight / bounds.height,
    };
  };

  const resetDrag = (event: React.PointerEvent<SVGSVGElement>) => {
    if (drag.current?.id !== event.pointerId) return;
    drag.current = null;
    setPointerRange(null);
  };

  return (
    <div ref={container} className="period-comparison-chart">
      {!model.hasData ? <p role="status">두 기간 모두 이 지표의 데이터가 없습니다.</p> : (
        <>
          <div className="comparison-chart-legend" aria-label="그래프 범례">
            {series.map(item => (
              <span key={item.id}><i className={item.id} aria-hidden="true" />{item.label}{item.line.path ? "" : " · 데이터 없음"}</span>
            ))}
          </div>
          <div className="comparison-plot" role="group" tabIndex={0}
            aria-label={`${graphLabel}. 좌우 방향키로 값 확인${selection ? ", Enter 키를 두 번 눌러 시작과 끝 선택" : ""}`}
            onFocus={() => setCursor(previous => ({ index: previous?.index ?? 0, keyboard: true }))}
            onBlur={() => { setCursor(null); setKeyboardAnchor(null); }}
            onPointerLeave={() => setCursor(previous => previous?.keyboard ? previous : null)}
            onKeyDown={event => {
              if (event.key === "Escape" && keyboardAnchor != null) {
                event.preventDefault();
                setKeyboardAnchor(null);
                return;
              }
              if (event.key === "Enter" && selection && cursorBin != null) {
                event.preventDefault();
                if (event.repeat) return;
                if (keyboardRange) {
                  selection.onSelect(keyboardRange);
                  setKeyboardAnchor(null);
                } else {
                  setKeyboardAnchor(cursorBin);
                }
                return;
              }
              if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
              event.preventDefault();
              const step = event.key === "ArrowRight" ? 1 : -1;
              setCursor(previous => ({
                index: Math.max(0, Math.min(model.times.length - 1, (previous?.index ?? 0) + step)), keyboard: true,
              }));
            }}>
            <svg className="comparison-graph" width="100%" height={chartHeight}
              data-baseline={Boolean(model.baseline.path)}
              data-selectable={Boolean(selection)}
              viewBox={`0 0 ${width} ${chartHeight}`} role="img" aria-label={graphLabel}
              onPointerDown={event => {
                if (!selection || !event.isPrimary || event.button !== 0) return;
                const { elapsed, y } = pointerPosition(event);
                if (elapsed < 0 || elapsed > totalMinutes || y < plotTop || y > plotBottom) return;
                event.currentTarget.setPointerCapture(event.pointerId);
                const anchor = elapsedBinAt(elapsed, totalMinutes, selection.interval);
                drag.current = { id: event.pointerId, anchor };
                setKeyboardAnchor(null);
                setPointerRange(rangeFromBins(anchor, anchor, selection.interval));
              }}
              onPointerMove={event => {
                if (!event.isPrimary) return;
                const { elapsed } = pointerPosition(event);
                if (selection && drag.current?.id === event.pointerId) {
                  const { interval } = selection;
                  const head = elapsedBinAt(elapsed, totalMinutes, interval);
                  setPointerRange(rangeFromBins(drag.current.anchor, head, interval));
                }
                const index = model.times.findIndex((time, i) => {
                  const next = model.times[i + 1];
                  return next == null || elapsed < (time + next) / 2;
                });
                setCursor(previous => previous?.index === index && !previous.keyboard ? previous : { index, keyboard: false });
              }}
              onPointerUp={event => {
                if (!selection || drag.current?.id !== event.pointerId) return;
                const head = elapsedBinAt(pointerPosition(event).elapsed, totalMinutes, selection.interval);
                selection.onSelect(rangeFromBins(drag.current.anchor, head, selection.interval));
                resetDrag(event);
              }}
              onPointerCancel={resetDrag} onLostPointerCapture={resetDrag}>
              <defs>
                {series.map(item => (
                  <clipPath key={item.id} id={`${id}-${item.id}`}>
                    <rect className={`series-reveal ${item.id}`} x={plotLeft - 5} y={plotTop - 8} width={plotWidth + 10} height={plotBottom - plotTop + 16} />
                  </clipPath>
                ))}
              </defs>
              {selection && <rect x={plotLeft} y={plotTop} width={plotWidth} height={plotBottom - plotTop} fill="transparent" aria-hidden="true" />}
              {model.ticks.map(tick => (
                <g className="comparison-gridline" key={tick}>
                  <line x1={plotLeft} x2={plotLeft + plotWidth} y1={model.y(tick)} y2={model.y(tick)} />
                  <text x={plotLeft - 8} y={model.y(tick)} textAnchor="end" dominantBaseline="middle">
                    {tickNumber.format(tick)}{unit === "%" ? "%" : ""}
                  </text>
                </g>
              ))}
              {highlighted && (
                <rect className="comparison-range" x={x(highlighted.startMinute)} y={plotTop}
                  width={x(highlighted.endMinute) - x(highlighted.startMinute)} height={plotBottom - plotTop}
                  data-preview={Boolean(pointerRange ?? keyboardRange)} aria-hidden="true" />
              )}
              {axisUnit && <text x={plotLeft - 8} y={10} textAnchor="end">{axisUnit}</text>}
              <g aria-label="경과 시간">
                {Array.from({ length: tickCount + 1 }, (_, index) => {
                  const minute = totalMinutes * index / tickCount;
                  const label = totalMinutes <= 120 ? `${format.number(minute)}분` : `${format.number(minute / 60)}시간`;
                  return <text key={index} x={x(minute)} y={plotBottom + 16} textAnchor="middle">{label}</text>;
                })}
                <text x={x(totalMinutes / 2)} y={chartHeight - 5} textAnchor="middle">경과 시간</text>
              </g>
              {elapsed != null && <line className="comparison-crosshair" x1={x(elapsed)} x2={x(elapsed)} y1={plotTop} y2={plotBottom} />}
              {series.map(item => (
                <g className={`comparison-series ${item.id}`} key={item.id} clipPath={`url(#${id}-${item.id})`}>
                  {item.id === "current" && (
                    <g className="comparison-glow">
                      <path d={item.line.path} />
                      {item.line.isolated.map(point => <circle key={point.x} cx={point.x} cy={point.y} r={4} />)}
                    </g>
                  )}
                  <path d={item.line.path} />
                  {item.line.isolated.map(point => <circle key={point.x} cx={point.x} cy={point.y} r={3} />)}
                </g>
              ))}
            </svg>
            {elapsed != null && (
              <div className="comparison-tooltip" role={cursor?.keyboard ? "status" : undefined}>
                <strong>경과 {format.number(elapsed)}분</strong>
                {keyboardRange && <span>선택 {format.number(keyboardRange.startMinute)}–{format.number(keyboardRange.endMinute)}분</span>}
                <span>{periodLabels.baseline} {format.value(delta.metric, model.baselineValues.get(elapsed))}</span>
                <span>{periodLabels.current} {format.value(delta.metric, model.currentValues.get(elapsed))}</span>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
