import { hour } from "../analysis/periods.ts";
import { endpointCandidateLimit, traceScanLimitGB, type EvidenceEndpoint } from "../analysis/requestEvidence.ts";
import type { EntityType, Window } from "../analysis/types.ts";

export const entityLimit = 500;
export const problemLimit = 500;
export const problemRefreshInterval = 6 * hour;

const dimensions = { Service: "dt.smartscape.service", Host: "dt.smartscape.host" };
const aggregatesByType = {
  Service: [
    "latency = percentile(dt.service.request.response_time, 95)",
    "latencyTotal = percentile(dt.service.request.response_time, 95, scalar: true)",
    "requests = sum(dt.service.request.count)",
    "requestsTotal = sum(dt.service.request.count, scalar: true)",
    "failures = sum(dt.service.request.failure_count)",
  ],
  Host: [
    "cpuAverage = avg(dt.host.cpu.usage)",
    "cpuAverageTotal = avg(dt.host.cpu.usage, scalar: true)",
    "cpuPeak = max(dt.host.cpu.usage)",
    "cpuPeakTotal = max(dt.host.cpu.usage, scalar: true)",
    "memoryAverage = avg(dt.host.memory.usage)",
    "memoryAverageTotal = avg(dt.host.memory.usage, scalar: true)",
    "memoryPeak = max(dt.host.memory.usage)",
    "memoryPeakTotal = max(dt.host.memory.usage, scalar: true)",
  ],
};

export function metricsQuery(type: EntityType, intervalMinutes: number) {
  const dimension = dimensions[type];
  const aggregates = aggregatesByType[type];
  const sortField = type === "Service" ? "requestsTotal" : "hostUtilization";
  return [
    `timeseries {${aggregates.join(", ")}}, by: {${dimension}}, filter: isNotNull(${dimension}), union: true, interval: ${intervalMinutes}m`,
    `| fieldsAdd id = toString(${dimension})`,
    ...(type === "Host" ? ["| fieldsAdd hostUtilization = if(coalesce(cpuAverageTotal, -1) >= coalesce(memoryAverageTotal, -1), cpuAverageTotal, else: memoryAverageTotal)"] : []),
    `| sort ${sortField} desc, id asc`,
    `| limit ${entityLimit + 1}`,
    `| fieldsAdd name = getNodeName(${dimension}), firstBin = toLong(getStart(timeframe)) / 1000000.0, binMinutes = toLong(interval) / 60000000000.0`,
    `| fields id, name, firstBin, binMinutes, ${aggregates.map(aggregate => aggregate.split(" = ")[0]).join(", ")}`,
  ].join("\n");
}

export function serviceHostsQuery(serviceIds: readonly string[], hostIds: readonly string[]) {
  const services = serviceIds.map(id => JSON.stringify(id)).join(", ");
  const hosts = hostIds.map(id => JSON.stringify(id)).join(", ");
  const selectedServices = ["    smartscapeNodes SERVICE", `    | filter in(toString(id), {${services}})`];
  return [
    "smartscapeEdges runs_on",
    `| filter source_type == "SERVICE" and target_type == "HOST" and in(toString(source_id), {${services}})`,
    "| fields hostId = toString(target_id)",
    "| append [",
    ...selectedServices,
    "    | traverse runs_on, {PROCESS, CONTAINER}, direction: forward",
    "    | traverse runs_on, HOST, direction: forward",
    "    | fields hostId = toString(id)",
    "  ]",
    "| append [",
    ...selectedServices,
    "    | traverse runs_on, K8S_POD, direction: forward",
    "    | traverse runs_on, K8S_NODE, direction: forward",
    "    | traverse runs_on, HOST, direction: forward",
    "    | fields hostId = toString(id)",
    "  ]",
    `| filter in(hostId, {${hosts}})`,
    "| dedup hostId",
  ].join("\n");
}

export function endpointMetricsQuery(serviceId: string) {
  return [
    "timeseries {p95 = percentile(dt.service.request.response_time, 95, scalar: true), requests = sum(dt.service.request.count, scalar: true), failures = sum(dt.service.request.failure_count, scalar: true)},",
    `by: {endpoint.name}, filter: dt.smartscape.service == toSmartscapeId(${JSON.stringify(serviceId)}) and isNotNull(endpoint.name), union: true`,
    "| filter requests > 0",
    "| fields name = endpoint.name, requests, failures = coalesce(failures, 0), p95",
    "| sort requests desc, name asc",
    `| limit ${endpointCandidateLimit + 1}`,
  ].join("\n");
}

export function endpointTraceQuery(serviceId: string, endpoints: EvidenceEndpoint[], period: "baseline" | "current", window: Window) {
  const names = endpoints.map(endpoint => JSON.stringify(endpoint.name));
  const targets = endpoints.map(({ name, focus, [period]: reading }) => {
    const targetNs = reading?.p95 == null ? -1 : Math.round(reading.p95 * 1_000_000);
    const preferFailure = focus === "failureRate" && (reading?.failures ?? 0) > 0;
    return `record(name = ${JSON.stringify(name)}, targetNs = ${targetNs}, preferFailure = ${preferFailure})`;
  });
  const start = JSON.stringify(new Date(window.start).toISOString());
  const end = JSON.stringify(new Date(window.end).toISOString());
  return [
    `fetch spans, scanLimitGBytes: ${traceScanLimitGB}`,
    `| filter dt.smartscape.service == toSmartscapeId(${JSON.stringify(serviceId)}) and in(endpoint.name, {${names.join(", ")}})`,
    `| filter start_time >= toTimestamp(${start}) and start_time < toTimestamp(${end})`,
    "| filter coalesce(transaction.is_endpoint_request, request.is_root_span, false) and isNotNull(trace.id) and isNotNull(duration)",
    "| fields name = endpoint.name, traceId = toString(trace.id), spanId = toString(span.id), started = start_time, durationNs = toLong(duration), failed = coalesce(transaction.is_failed, request.is_failed, false)",
    `| lookup [data ${targets.join(", ")}], sourceField: name, lookupField: name, prefix: "target."`,
    "| fieldsAdd missFailure = if(target.preferFailure and failed == false, 1, else: 0), distance = if(target.targetNs >= 0, abs(durationNs - target.targetNs), else: -durationNs)",
    "| dedup name, sort: {missFailure asc, distance asc, started desc, traceId asc, spanId asc}",
    `| limit ${endpoints.length}`,
    "| fields name, traceId, spanId, started, durationNs, failed",
  ].join("\n");
}

export function problemsQuery(window: Window) {
  const start = JSON.stringify(new Date(window.start).toISOString());
  const end = JSON.stringify(new Date(window.end).toISOString());
  return [
    "fetch dt.davis.problems",
    "| filter coalesce(dt.davis.is_duplicate, false) == false",
    `| filter event.start < toTimestamp(${end}) and (event.status == "ACTIVE" or event.end > toTimestamp(${start}) or (isNull(event.end) and event.start >= toTimestamp(${start})))`,
    "| fields id = toString(event.id), displayId = display_id, title = event.name, severity = event.severity, status = event.status,",
    "    category = event.category, started = event.start, ended = if(event.status == \"CLOSED\", event.end),",
    "    affected = smartscape.affected_entities, root = root_cause.smartscape_entity",
    "| sort started desc, id asc",
    `| limit ${problemLimit + 1}`,
  ].join("\n");
}
