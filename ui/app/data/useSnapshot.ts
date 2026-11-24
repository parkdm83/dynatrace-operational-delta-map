import { useEffect, useMemo, useRef, useState } from "react";
import type { Comparison } from "../analysis/types.ts";
import { demoServiceHosts, demoSnapshot } from "./demo";
import { loadServiceHosts, loadSnapshot, type Snapshot } from "./grail";

interface Result {
  key: string;
  snapshot?: Snapshot;
  error?: string;
}

export function useSnapshot(comparison: Comparison, demo: boolean, refresh: number) {
  const key = JSON.stringify([comparison, refresh]);
  const [result, setResult] = useState<Result>();
  const ready = useRef<Result>();
  const demoData = useMemo(() => demo ? demoSnapshot(comparison, refresh) : null, [comparison, demo, refresh]);

  useEffect(() => {
    if (demo) return;
    const cached = ready.current;
    if (cached?.key === key && cached.snapshot) {
      setResult(cached);
      return;
    }
    const controller = new AbortController();
    void loadSnapshot(comparison, controller.signal).then(snapshot => {
      if (controller.signal.aborted) return;
      const next = { key, snapshot };
      ready.current = next;
      setResult(next);
    }).catch(() => {
      if (controller.signal.aborted) return;
      setResult({ key, error: "비교 데이터를 불러오지 못했습니다. 새로고침 후 다시 시도하세요." });
    });
    return () => controller.abort();
  }, [comparison, demo, key]);

  if (demoData) return { snapshot: demoData, loading: false };
  const latest = result?.key === key ? result : null;
  return { snapshot: latest?.snapshot, error: latest?.error, loading: latest == null };
}

export function useServiceHosts(serviceIds: readonly string[], comparison: Comparison, snapshot: Snapshot | undefined, demo: boolean) {
  const request = useMemo(() => {
    if (demo || !snapshot || serviceIds.length === 0) return null;
    const hosts = snapshot.metrics.find(source => source.type === "Host");
    const hostIds = [...new Set([...(hosts?.baseline.rows ?? []), ...(hosts?.current.rows ?? [])].map(host => host.id))];
    return hostIds.length > 0 ? { comparison, serviceIds, hostIds } : null;
  }, [comparison, demo, serviceIds, snapshot]);
  const [result, setResult] = useState<{
    request: NonNullable<typeof request>;
    data: Awaited<ReturnType<typeof loadServiceHosts>>;
  }>();

  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    void loadServiceHosts(request.serviceIds, request.hostIds, request.comparison, controller.signal).then(data => {
      if (!controller.signal.aborted) setResult({ request, data });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ request, data: { ids: new Set(), incomplete: true } });
    });
    return () => controller.abort();
  }, [request]);

  const data = result?.request === request ? result.data : undefined;
  const ids = useMemo(() => demo ? demoServiceHosts(serviceIds) : data?.ids ?? new Set<string>(), [data, demo, serviceIds]);
  return {
    ids,
    loading: request != null && data == null,
    incomplete: data?.incomplete === true,
  };
}
