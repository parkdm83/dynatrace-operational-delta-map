import React, { useMemo } from "react";
import { Button } from "@dynatrace/strato-components/buttons";
import { Select } from "@dynatrace/strato-components/forms";

export interface ServiceOption {
  id: string;
  label: string;
}

export function ServiceScope({ available, selected, onChange, status }: {
  available: ServiceOption[];
  selected: ServiceOption[];
  onChange: (selected: ServiceOption[]) => void;
  status?: string;
}) {
  const options = useMemo(() => {
    const byId = new Map([...selected, ...available].map(option => [option.id, option]));
    return [...byId.values()].sort((a, b) => a.label.localeCompare(b.label));
  }, [available, selected]);
  if (options.length === 0) return null;

  const selectionLabel = selected.length === 0 ? "전체 서비스"
    : selected.length === 1 ? selected[0].label : `서비스 ${selected.length}개 선택`;
  return (
    <div className="service-scope" role="group" aria-label="배포 대상 범위">
      <span className="service-scope-label">배포 대상 서비스</span>
      <Select<ServiceOption, true> className="service-scope-select" multiple clearable={false} compareBy="id" value={selected}
        onChange={onChange} aria-label="배포 대상 서비스">
        <Select.Trigger placeholder="전체 서비스">
          <Select.DisplayValue><span className="service-scope-selection">{selectionLabel}</span></Select.DisplayValue>
        </Select.Trigger>
        <Select.Content width="min(560px, calc(100vw - 32px))" showSelectedOptionsFirst>
          <Select.Filter />
          <Select.EmptyState>검색 조건에 맞는 서비스가 없습니다.</Select.EmptyState>
          {options.map(option => (
            <Select.Option key={option.id} value={option} textValue={`${option.label} ${option.id}`}>
              <span className="service-scope-option-label">{option.label}</span>
            </Select.Option>
          ))}
        </Select.Content>
      </Select>
      {selected.length > 0 && <Button onClick={() => onChange([])}>전체 보기</Button>}
      {status && <span className="service-scope-status" role="status">{status}</span>}
    </div>
  );
}
