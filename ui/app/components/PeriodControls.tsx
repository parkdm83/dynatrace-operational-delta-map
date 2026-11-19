import React, { useState } from "react";
import { Button } from "@dynatrace/strato-components/buttons";
import { Select } from "@dynatrace/strato-components/forms";
import { windowError } from "../analysis/periods.ts";
import type { Comparison } from "../analysis/types.ts";
import type { Formatters } from "./format";
import { periodLabels } from "./labels";

export type Preset = "6" | "24" | "168" | "custom";

const dates = [
  ["current", "start", "비교 기간 시작"], ["current", "end", "비교 기간 종료"],
  ["baseline", "start", "기준 기간 시작"], ["baseline", "end", "기준 기간 종료"],
] as const;

function dateInput(value: number) {
  const date = new Date(value);
  return new Date(value - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

interface Props {
  comparison: Comparison;
  preset: Preset;
  onPreset: (preset: Preset) => void;
  onApply: (comparison: Comparison) => void;
  format: Formatters;
  actions: React.ReactNode;
}

export function PeriodControls({ comparison, preset, onPreset, onApply, format, actions }: Props) {
  const [draft, setDraft] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const choose = (value: string | null) => {
    if (value !== "6" && value !== "24" && value !== "168" && value !== "custom") return;
    setError(null);
    if (value === "custom") setDraft(dates.map(([period, edge]) => dateInput(comparison[period][edge])));
    onPreset(value);
  };
  const apply = (event: React.FormEvent) => {
    event.preventDefault();
    const [currentStart, currentEnd, baselineStart, baselineEnd] = draft.map(date => new Date(date).getTime());
    const chosen = { current: { start: currentStart, end: currentEnd }, baseline: { start: baselineStart, end: baselineEnd } };
    const problem = windowError(chosen);
    setError(problem);
    if (!problem) onApply(chosen);
  };

  return (
    <section className="comparison-toolbar" aria-label="기간 및 데이터 설정">
      <div className="comparison-toolbar-row">
        <div className="period-select">
          <span>비교 기간</span>
          <Select aria-label="비교 기간" value={preset} onChange={choose}>
            <Select.Content>
              <Select.Option value="6">최근 6시간과 직전 6시간</Select.Option>
              <Select.Option value="24">최근 24시간과 직전 24시간</Select.Option>
              <Select.Option value="168">최근 7일과 직전 7일</Select.Option>
              <Select.Option value="custom">사용자 지정</Select.Option>
            </Select.Content>
          </Select>
        </div>
        {actions}
      </div>
      <dl className="period-ranges">
        <div><dt><i className="dot current" aria-hidden="true" />{periodLabels.current}</dt><dd key={`${comparison.current.start}-${comparison.current.end}`}>{format.range(comparison.current)}</dd></div>
        <div><dt><i className="dot baseline" aria-hidden="true" />{periodLabels.baseline}</dt><dd key={`${comparison.baseline.start}-${comparison.baseline.end}`}>{format.range(comparison.baseline)}</dd></div>
        <div><dt>시간대</dt><dd>{format.timeZone}</dd></div>
      </dl>
      {preset === "custom" && (
        <form className="period-form" onSubmit={apply} noValidate>
          <p>기기 시간대({Intl.DateTimeFormat().resolvedOptions().timeZone})를 기준으로 두 기간을 입력하세요.</p>
          <div className="period-inputs">
            {dates.map(([, , label], index) => (
              <label key={label}>{label}
                <input type="datetime-local" required value={draft[index] ?? ""} onChange={event => {
                  setDraft(previous => previous.map((entry, i) => i === index ? event.target.value : entry));
                  setError(null);
                }} />
              </label>
            ))}
            <Button type="submit" variant="accent">기간 적용</Button>
          </div>
          {error && <p role="alert" className="text-error">{error}</p>}
        </form>
      )}
    </section>
  );
}
