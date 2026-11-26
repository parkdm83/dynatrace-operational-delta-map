import { useEffect, useMemo, useState } from "react";
import type { Comparison } from "../analysis/types.ts";
import { demoSnapshot } from "./demo";
import { loadSnapshot, searchServices, type Snapshot } from "./grail";

interface Result {
  key: string;
  snapshot?: Snapshot;
  error?: string;
}

export function useSnapshot(comparison: Comparison, demo: boolean, refresh: number, serviceIds: readonly string[]) {
  const overviewKey = JSON.stringify([comparison, refresh]);
  const slot = serviceIds.length ? "scope" : "overview";
  const key = slot === "scope" ? JSON.stringify([overviewKey, serviceIds]) : overviewKey;
  const [results, setResults] = useState<Partial<Record<"overview" | "scope", Result>>>({});
  const cached = results[slot];
  const demoData = useMemo(() => demo ? demoSnapshot(comparison, refresh) : null, [comparison, demo, refresh]);

  useEffect(() => {
    if (demo || cached?.key === key) return;
    const controller = new AbortController();
    void loadSnapshot(comparison, controller.signal, serviceIds).then(snapshot => {
      if (controller.signal.aborted) return;
      setResults(previous => ({ ...previous, [slot]: { key, snapshot } }));
    }).catch(() => {
      if (controller.signal.aborted) return;
      setResults(previous => ({ ...previous, [slot]: { key, error: "비교 데이터를 불러오지 못했습니다. 새로고침 후 다시 시도하세요." } }));
    });
    return () => controller.abort();
  }, [cached, comparison, demo, key, serviceIds, slot]);

  if (demoData) return { snapshot: demoData, overview: demoData, loading: false };
  const latest = cached?.key === key ? cached : null;
  const overview = results.overview?.key === overviewKey ? results.overview.snapshot : undefined;
  return { snapshot: latest?.snapshot, error: latest?.error, overview, loading: latest == null };
}

export function useServiceSearch(comparison: Comparison, term: string, demo: boolean) {
  const request = useMemo(() => !demo && term ? { comparison, term } : null, [comparison, demo, term]);
  const [result, setResult] = useState<{
    request: NonNullable<typeof request>;
    data: Awaited<ReturnType<typeof searchServices>>;
  }>();

  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void searchServices(request.term, request.comparison, controller.signal).then(data => {
        if (!controller.signal.aborted) setResult({ request, data });
      }).catch(() => {
        if (!controller.signal.aborted) setResult({ request, data: { rows: [], limited: true, error: "서비스 검색에 실패했습니다." } });
      });
    }, 250);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [request]);

  const data = result?.request === request ? result.data : undefined;
  return { data, loading: request != null && data == null };
}
