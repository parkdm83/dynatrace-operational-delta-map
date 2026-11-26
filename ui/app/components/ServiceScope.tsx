import React, { useMemo, useState } from "react";
import { Button } from "@dynatrace/strato-components/buttons";
import { Select } from "@dynatrace/strato-components/forms";
import type { Comparison } from "../analysis/types";
import { useServiceSearch } from "../data/useSnapshot";
import { withShortServiceIds } from "./entityPresentation";

export interface ServiceOption {
  id: string;
  name: string;
  shortId?: string;
}

function serviceLabel({ name, shortId }: ServiceOption) {
  return shortId ? `${name} · ${shortId}` : name;
}

export function ServiceScope({ available, selected, onChange, status, comparison, demo }: {
  available: ServiceOption[];
  selected: ServiceOption[];
  onChange: (selected: ServiceOption[]) => void;
  status?: string;
  comparison: Comparison;
  demo: boolean;
}) {
  const [search, setSearch] = useState("");
  const { data, loading } = useServiceSearch(comparison, search.trim(), demo);
  const options = useMemo(() => {
    const byId = new Map([...available, ...(data?.rows ?? []), ...selected].map(option => [option.id, option]));
    return withShortServiceIds([...byId.values()].map(option => ({ ...option, type: "Service" as const })))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  }, [available, data, selected]);

  const searchStatus = loading ? "Smartscape에서 서비스 검색 중…" : data?.limited
    ? data.error ?? data.notice ?? "일부 서비스만 표시됩니다. 이름을 구체적으로 입력하거나 ID로 검색하세요." : undefined;

  const selectionLabel = selected.length === 0 ? "전체 서비스"
    : selected.length === 1 ? serviceLabel(options.find(option => option.id === selected[0].id) ?? selected[0]) : `서비스 ${selected.length}개 선택`;
  return (
    <div className="service-scope" role="group" aria-label="배포 대상 범위">
      <span className="service-scope-label">배포 대상 서비스</span>
      <Select<ServiceOption, true> className="service-scope-select" multiple clearable={false} compareBy="id" value={selected}
        onChange={onChange} onOpenChange={open => { if (!open) setSearch(""); }} aria-label="배포 대상 서비스">
        <Select.Trigger placeholder="전체 서비스">
          <Select.DisplayValue><span className="service-scope-selection">{selectionLabel}</span></Select.DisplayValue>
        </Select.Trigger>
        <Select.Content width="min(560px, calc(100vw - 32px))" showSelectedOptionsFirst>
          <Select.Filter value={search} onChange={setSearch} />
          <Select.EmptyState>{searchStatus ?? (!demo && !search ? "서비스 이름 또는 ID를 입력하세요." : "검색 조건에 맞는 서비스가 없습니다.")}</Select.EmptyState>
          {options.map(option => (
            <Select.Option key={option.id} value={option} textValue={`${serviceLabel(option)} ${option.id}`}>
              <span className="service-scope-option-label">{serviceLabel(option)}</span>
            </Select.Option>
          ))}
        </Select.Content>
      </Select>
      {selected.length > 0 && <Button onClick={() => onChange([])}>전체 보기</Button>}
      {searchStatus && <span className="service-scope-status" role="status">{searchStatus}</span>}
      {status && <span className="service-scope-status" role="status">{status}</span>}
    </div>
  );
}
