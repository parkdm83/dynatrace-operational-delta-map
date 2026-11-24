import { includesStart, minute } from "../analysis/periods.ts";
import type { Comparison, EntityType, Problem, Window } from "../analysis/types.ts";
import { decodeEntity } from "./decode.ts";
import type { Snapshot } from "./grail";

const services = [
  { name: "checkout-api", latency: [210, 580], requests: [24_000, 27_000], failures: [48, 270] },
  { name: "identity-gateway", latency: [102, 117], requests: [31_000, 30_000], failures: [93, 1_350] },
  { name: "catalog-search", latency: [360, 189], requests: [19_000, 23_000], failures: [285, 69] },
  { name: "telemetry-router", latency: [90, 93], requests: [20_000, 43_000], failures: [40, 86] },
  { name: "inventory-sync", latency: [255, 260], requests: [1_920, 1_960], failures: [0, 0] },
  { name: "recommendation-job", latency: [null, 139], requests: [null, 76], failures: [null, 0] },
];
const hosts = [
  { name: "compute-prod-07", average: [42, 85], peak: [64, 98], memory: [72, 84] },
  { name: "compute-prod-11", average: [72, 39], peak: [96, 64], memory: [80, 61] },
  { name: "edge-worker-03", average: [34, 38], peak: [50, 61], memory: [90, 92] },
  { name: "batch-node-02", average: [23, 49], peak: [41, 77], memory: [46, 51] },
  { name: "compute-prod-14", average: [36, 37], peak: [61, 62], memory: [49, 73] },
];

const serviceHosts = new Map([
  ["checkout-api", ["compute-prod-07", "compute-prod-11"]],
  ["identity-gateway", ["compute-prod-07"]],
  ["catalog-search", ["compute-prod-11", "compute-prod-14"]],
  ["telemetry-router", ["edge-worker-03"]],
  ["inventory-sync", ["batch-node-02"]],
]);

export function demoServiceHosts(serviceIds: readonly string[]) {
  return new Set(serviceIds.flatMap(id => serviceHosts.get(id) ?? []));
}

function bins(value: number | null, index: number, isCount = false) {
  if (value == null) return Array<null>(24).fill(null);
  return Array.from({ length: 24 }, (_, bin) => isCount
    ? Math.floor(value * (bin + 1) / 24) - Math.floor(value * bin / 24)
    : Math.round(value * (1 + 0.05 * Math.sin(bin / 3 + index) + 0.03 * Math.cos(bin / 2))));
}

export function demoSnapshot(comparison: Comparison, queriedAt = Date.now()): Snapshot {
  const entities = (type: EntityType, window: Window, period: number) => {
    const timing = { firstBin: window.start, binMinutes: (window.end - window.start) / minute / 24 };
    const rows = type === "Service"
      ? services.map((service, index) => {
        const latency = service.latency[period];
        return {
          ...timing, id: service.name, name: service.name, latencyTotal: latency == null ? null : latency * 1000,
          latency: bins(latency == null ? null : latency * 1000, index),
          requests: bins(service.requests[period], index, true), requestsTotal: service.requests[period],
          failures: bins(service.failures[period], index, true).map(count => count === 0 ? null : count),
        };
      })
      : hosts.map((host, index) => {
        const memoryAverage = bins(host.memory[period], index);
        const memoryPeak = memoryAverage.map(value => value == null ? null : Math.min(100, value + 6));
        const observedPeaks = memoryPeak.filter(value => value != null);
        return {
          ...timing, id: host.name, name: host.name, cpuAverageTotal: host.average[period],
          cpuPeakTotal: host.peak[period], cpuAverage: bins(host.average[period], index),
          cpuPeak: bins(host.peak[period], index).map(value => value == null ? null : Math.min(host.peak[period], value)),
          memoryAverageTotal: host.memory[period], memoryAverage,
          memoryPeakTotal: observedPeaks.length > 0 ? Math.max(...observedPeaks) : null, memoryPeak,
        };
      });
    return { rows: rows.map(row => decodeEntity(row, type, window)).filter(row => row != null), limited: false };
  };
  const { current, baseline } = comparison;
  const duration = current.end - current.start;
  const problems: Problem[] = [
    { key: "demo-1", id: "DEMO-104", title: "Checkout response time degradation", status: "ACTIVE", severity: "2", category: "SLOWDOWN",
      start: current.start + duration * 0.3, end: null, entityIds: ["checkout-api"] },
    { key: "demo-2", id: "DEMO-107", title: "CPU saturation on compute node", status: "CLOSED", severity: "3", category: "RESOURCE",
      start: current.start + duration * 0.45, end: current.start + duration * 0.8, entityIds: ["compute-prod-07"] },
    { key: "demo-3", id: "DEMO-101", title: "Search endpoint failure rate increase", status: "CLOSED", severity: "3", category: "ERROR",
      start: baseline.start + duration * 0.4, end: baseline.start + duration * 0.7, entityIds: ["catalog-search"] },
  ];
  const types: EntityType[] = ["Service", "Host"];
  return {
    metrics: types.map(type => ({ type, baseline: entities(type, baseline, 0), current: entities(type, current, 1) })),
    problems,
    baselineProblems: { rows: problems.filter(problem => includesStart(baseline, problem.start)), limited: false },
    currentProblems: { rows: problems.filter(problem => includesStart(current, problem.start)), limited: false },
    queriedAt,
  };
}
