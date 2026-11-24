import React, { useId, useState } from "react";
import { Button } from "@dynatrace/strato-components/buttons";
import { FormField, Label, NumberInputV2 } from "@dynatrace/strato-components/forms";
import { Modal } from "@dynatrace/strato-components/overlays";
import { criteriaLimits, defaultComparisonCriteria, isComparisonCriteria, isCriterionValue,
  type ComparisonCriteria, type CriteriaKey } from "../analysis/scoringConfig";
import { metricLabels } from "./labels";

const storageKey = "my.operational.delta.map.comparison-criteria.v1";
const groups = [
  { title: "서비스", fields: [
    ["latency", metricLabels.latency, "%"],
    ["failureRate", metricLabels.failureRate, "%p"],
    ["trafficThreshold", "요청 수 변화", "%"],
  ] },
  { title: "호스트", fields: [
    ["cpuAverage", metricLabels.cpuAverage, "%p"],
    ["cpuPeak", metricLabels.cpuPeak, "%p"],
    ["memoryAverage", metricLabels.memoryAverage, "%p"],
    ["highHostUsage", "높은 사용률", "%"],
  ] },
  { title: "비교에 필요한 데이터", fields: [
    ["minimumRequests", "기간당 최소 서비스 요청", "건"],
    ["minimumCoveragePercent", "기간당 최소 수집률", "%"],
  ] },
] as const satisfies readonly { title: string; fields: readonly (readonly [CriteriaKey, string, string])[] }[];
const fields = groups.flatMap(group => [...group.fields]);

export function readStoredCriteria(): ComparisonCriteria {
  try {
    const stored: unknown = JSON.parse(window.localStorage.getItem(storageKey) ?? "null");
    if (isComparisonCriteria(stored)) return stored;
  } catch {
    // Storage can be unavailable in an embedded app.
  }
  return defaultComparisonCriteria;
}

export function storeCriteria(criteria: ComparisonCriteria) {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(criteria));
    return true;
  } catch {
    return false;
  }
}

export function CriteriaSettings({ criteria, apply, close }: {
  criteria: ComparisonCriteria; apply: (criteria: ComparisonCriteria) => void; close: () => void;
}) {
  const formId = useId();
  const [draft, setDraft] = useState<Record<CriteriaKey, number | null>>(criteria);
  const [invalidKey, setInvalidKey] = useState<CriteriaKey | null>(null);
  const invalidField = fields.find(([key]) => key === invalidKey);

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isComparisonCriteria(draft)) {
      apply(draft);
      return;
    }
    setInvalidKey(fields.find(([key]) => !isCriterionValue(key, draft[key]))?.[0] ?? null);
  };

  return (
    <Modal show size="large" title="기준 설정" onDismiss={close} footer={(
      <div className="criteria-footer">
        <Button onClick={() => { setDraft(defaultComparisonCriteria); setInvalidKey(null); }}>기본값 복원</Button>
        <div>
          <Button onClick={close}>취소</Button>
          <Button type="submit" form={formId} variant="accent" color="primary">적용</Button>
        </div>
      </div>
    )}>
      <form id={formId} className="criteria-form" onSubmit={submit} noValidate>
        <p>현재 조회한 데이터에 기준을 적용합니다. 설정은 이 브라우저에 저장됩니다.</p>
        <div className="criteria-groups">
          {groups.map(({ title, fields }) => (
            <fieldset key={title}>
              <legend>{title}</legend>
              {fields.map(([key, label, unit]) => (
                <FormField key={key}>
                  <Label>{label} ({unit})</Label>
                  <NumberInputV2 {...criteriaLimits[key]} value={draft[key]} aria-invalid={invalidKey === key}
                    onChange={value => { setDraft(previous => ({ ...previous, [key]: value })); setInvalidKey(null); }} />
                </FormField>
              ))}
            </fieldset>
          ))}
        </div>
        {invalidField && <p role="alert">{invalidField[1]} 값을 허용 범위에 맞게 입력해 주세요.</p>}
      </form>
    </Modal>
  );
}
