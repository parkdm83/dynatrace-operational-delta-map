import assert from "node:assert/strict";
import { test } from "node:test";
import { queryExecutionClient } from "@dynatrace-sdk/client-query";
import { scopeRowsToServices, withShortServiceIds } from "../components/entityPresentation.ts";
import { createFormatters } from "../components/format.ts";
import { decodeEndpoint, decodeEntity, decodeProblem, decodeTraceExample } from "../data/decode.ts";
import { demoServiceHosts, demoSnapshot } from "../data/demo.ts";
import { loadEndpointTraces, loadIntervalRequestEvidence, loadSnapshot, searchServices } from "../data/grail.ts";
import { endpointMetricsQuery, endpointTraceQuery, entityLimit, metricsQuery, serviceHostsQuery, serviceSearchQuery } from "../data/queries.ts";
import { analyzeEntities, compareMetric, failureRate } from "./deltas.ts";
import { suggestInvestigationRange, type InvestigationMetric } from "./investigationRanges.ts";
import { binMinutes, comparisonForElapsedRange, elapsedBinAt, hour, includesStart, maxDuration, minute, presetComparison, rangeFromBins, windowError } from "./periods.ts";
import { changedServiceMetrics, compareEndpointWindows, distributedTraceUrl, requestEvidenceLimit, selectEvidenceEndpoints } from "./requestEvidence.ts";
import { defaultComparisonCriteria, isComparisonCriteria, scoring } from "./scoringConfig.ts";
import type { EntityPeriod, Observation, Problem } from "./types.ts";

function reading(value: number | null, coverage = 1): Observation {
  return { value, coverage, points: [] };
}
const now = Date.parse("2026-11-18T10:42:32.000Z");
const comparison = presetComparison(24, now);
const complete = { baseline: false, current: false, problems: false };

function service(latency: number, volume: number, rate: number, coverage = 1): EntityPeriod {
  return {
    id: "test-service", name: "test-service", type: "Service",
    observations: { latency: reading(latency, coverage), requests: reading(volume, coverage), failureRate: reading(rate, coverage) },
  };
}

test("same-name services get distinct ID suffixes, including when the last six characters collide", () => {
  const base = analyzeEntities([service(200, 2000, 0)], [service(200, 2000, 0)], [], comparison, complete)[0];
  const rows = withShortServiceIds([
    { ...base, name: "shared", id: "SERVICE-00000000AA123456" },
    { ...base, name: "shared", id: "SERVICE-00000000BB123456" },
    { ...base, name: "shared", id: "HOST-0000000000123456", type: "Host" },
    { ...base, name: "unique", id: "SERVICE-0000000000123456" },
  ]);
  assert.deepEqual(rows.map(row => row.shortId), ["AA123456", "BB123456", undefined, undefined]);
});

test("deployment scope keeps selected services and the union of their measured hosts", () => {
  const snapshot = demoSnapshot(comparison);
  const rows = snapshot.metrics.flatMap(source => source.current.rows);
  const selected = ["checkout-api", "identity-gateway"];
  assert.deepEqual(scopeRowsToServices(rows, new Set(selected), demoServiceHosts(selected)).map(row => row.id), [
    "checkout-api", "identity-gateway", "compute-prod-07", "compute-prod-11",
  ]);
  const serverless = ["recommendation-job"];
  assert.deepEqual(scopeRowsToServices(rows, new Set(serverless), demoServiceHosts(serverless)).map(row => row.id), serverless);
  assert.deepEqual(scopeRowsToServices(rows, new Set(["service-without-metrics"]), new Set()), []);
  assert.equal(scopeRowsToServices(rows, new Set(), new Set()), rows);
});

test("deployment topology starts from the selected services without filtering to overview host IDs", () => {
  const query = serviceHostsQuery(["SERVICE-001", "SERVICE-002"]);
  assert.match(query, /source_type == "SERVICE" and target_type == "HOST"/);
  assert.match(query, /in\(toString\(source_id\), \{"SERVICE-001", "SERVICE-002"\}\)/);
  assert.match(query, /traverse edgeTypes: \{runs_on\}, targetTypes: \{PROCESS, CONTAINER\}/);
  assert.match(query, /targetTypes: \{K8S_POD\}[^\n]*\n[^\n]*targetTypes: \{K8S_NODE\}[^\n]*\n[^\n]*targetTypes: \{HOST\}/);
  assert.doesNotMatch(query, /in\(hostId,/);
  assert.match(query, /\| dedup hostId\n\| sort hostId asc$/);
});

test("service search escapes the entered text and scoped metrics filter typed IDs before aggregation", () => {
  const term = 'service "west" | limit 1';
  const searchQuery = serviceSearchQuery(term);
  assert.ok(searchQuery.startsWith("smartscapeNodes SERVICE\n"));
  assert.ok(searchQuery.includes(`contains(name, ${JSON.stringify(term)}, caseSensitive: false)`));
  assert.ok(searchQuery.includes(`contains(id, ${JSON.stringify(term)}, caseSensitive: false)`));
  const scoped = metricsQuery("Service", 60, ["SERVICE-001", "SERVICE-002"]);
  assert.ok(scoped.includes('filter: {dt.smartscape.service == toSmartscapeId("SERVICE-001") or dt.smartscape.service == toSmartscapeId("SERVICE-002")}'));
  assert.doesNotMatch(scoped, /\| limit /);
  assert.match(metricsQuery("Host", 60, []), /filter: \{false\}/);
  assert.ok(metricsQuery("Service", 60).includes(`| limit ${entityLimit + 1}`));
  assert.ok(metricsQuery("Host", 60).includes(`| limit ${entityLimit + 1}`));
});

test("search and scoped snapshots find a service outside the overview and compare the union of its hosts", async t => {
  const serviceId = "SERVICE-0000000000001234";
  const beforeHost = "HOST-0000000000000001";
  const afterHost = "HOST-0000000000000002";
  const calls: Parameters<typeof queryExecutionClient.queryExecute>[0]["body"][] = [];
  const interval = binMinutes(comparison)!;
  t.mock.method(queryExecutionClient, "queryExecute", ({ body }: Parameters<typeof queryExecutionClient.queryExecute>[0]) => {
    calls.push(body);
    const start = Date.parse(body.defaultTimeframeStart!);
    const metric = (id: string) => ({ id, firstBin: start, binMinutes: interval });
    const records = body.query.startsWith("smartscapeNodes SERVICE") ? [{ id: serviceId, name: "rare-service" }]
      : body.query.startsWith("smartscapeEdges runs_on") ? [{ hostId: start === comparison.baseline.start ? beforeHost : afterHost }]
      : body.query.includes(`dt.smartscape.service == toSmartscapeId("${serviceId}")`) ? [metric(serviceId)]
      : body.query.includes(`dt.smartscape.host == toSmartscapeId("${beforeHost}")`) ? [metric(beforeHost), metric(afterHost)] : [];
    return Promise.resolve({ state: "SUCCEEDED", result: { records, metadata: {} } });
  });

  const signal = new AbortController().signal;
  const matches = await searchServices("rare-service", comparison, signal);
  assert.deepEqual(matches.rows, [{ id: serviceId, name: "rare-service" }]);
  const snapshot = await loadSnapshot(comparison, signal, matches.rows.map(({ id }) => id));
  assert.deepEqual(snapshot.topology?.rows, [beforeHost, afterHost]);
  assert.deepEqual(snapshot.metrics.map(({ baseline, current }) => [baseline.rows.map(row => row.id), current.rows.map(row => row.id)]), [
    [[serviceId], [serviceId]], [[beforeHost, afterHost], [beforeHost, afterHost]],
  ]);
  const hostCalls = calls.filter(({ query }) => query.includes("by: {dt.smartscape.host}"));
  assert.deepEqual(hostCalls.map(call => call.defaultTimeframeStart), [comparison.baseline, comparison.current].map(window => new Date(window.start).toISOString()));
  assert.ok(hostCalls.every(({ query }) => query.includes(beforeHost) && query.includes(afterHost)));
  assert.ok(calls.filter(({ query }) => query.startsWith("timeseries")).every(({ query }) => !query.includes(`| limit ${entityLimit + 1}`)));
});

test("an incomplete topology with no host IDs never falls back to the overview host query", async t => {
  const calls: string[] = [];
  t.mock.method(queryExecutionClient, "queryExecute", ({ body }: Parameters<typeof queryExecutionClient.queryExecute>[0]) => {
    calls.push(body.query);
    const metadata = body.query.startsWith("smartscapeEdges") ? { grail: { notifications: [{ severity: "WARN" }] } } : {};
    return Promise.resolve({ state: "SUCCEEDED", result: { records: [], metadata } });
  });
  const signal = new AbortController().signal;
  const snapshot = await loadSnapshot(comparison, signal, ["SERVICE-0000000000001234"]);
  assert.equal(snapshot.topology?.limited, true);
  assert.ok(calls.every(query => !query.includes("by: {dt.smartscape.host}")));
  assert.deepEqual(snapshot.metrics.find(result => result.type === "Host")?.current.rows, []);

  await loadSnapshot(comparison, signal);
  const overview = calls.filter(query => query.startsWith("timeseries") && query.includes(`| limit ${entityLimit + 1}`));
  assert.equal(overview.length, 4);
  assert.ok(overview.every(query => !query.includes("toSmartscapeId(")));
});

test("small changes keep their direction when two decimal places would round to zero", () => {
  const { change } = createFormatters();
  assert.equal(change(compareMetric("requests", reading(11520), reading(11523))), "+0.03%");
  assert.equal(change(compareMetric("requests", reading(11523), reading(11520))), "-0.03%");
  assert.equal(change(compareMetric("requests", reading(77779), reading(77780))), "+0.0013%");
  assert.equal(change(compareMetric("requests", reading(10000000), reading(9999999))), "0.0001% 미만 감소");
  assert.equal(change(compareMetric("requests", reading(11520), reading(11520))), "0%");
});

test("failure rate and host utilization show percentage-point changes, including from zero", () => {
  const { change, changeValue } = createFormatters();
  assert.equal(change(compareMetric("failureRate", reading(0), reading(0.5))), "+0.5%p");
  assert.equal(change(compareMetric("failureRate", reading(0), reading(0))), "0%p");
  const cpu = compareMetric("cpuPeak", reading(90), reading(74));
  assert.equal(change(cpu), "-16%p");
  assert.equal(changeValue(cpu), -16);
  assert.equal(change(compareMetric("memoryAverage", reading(70), reading(70.0001))), "+0.0001%p");
  assert.equal(change(compareMetric("memoryAverage", null, reading(85))), "기준 데이터 없음");
});

test("zero, positive, and null baselines preserve distinct statuses", () => {
  const current = reading(4);
  assert.deepEqual(compareMetric("failures", reading(0), current), {
    metric: "failures", baseline: reading(0), current, absolute: 4, percentage: null, status: "New",
  });
  assert.equal(compareMetric("failures", reading(0), reading(0)).status, "Zero baseline");
  assert.equal(compareMetric("failures", reading(null), current).status, "No baseline");
  assert.equal(compareMetric("failures", current, reading(null)).status, "No current data");
});

test("absolute and relative change use current minus baseline", () => {
  const increase = compareMetric("latency", reading(200), reading(250));
  const decrease = compareMetric("latency", reading(200), reading(100));
  assert.equal(increase.absolute, 50);
  assert.equal(increase.percentage, 25);
  assert.equal(decrease.absolute, -100);
  assert.equal(decrease.percentage, -50);
});

test("failure rate divides total failures by total requests", () => {
  assert.equal(failureRate(5, 200), 2.5);
  assert.equal(failureRate(0, 200), 0);
  assert.equal(failureRate(0, 0), null);
  assert.equal(failureRate(null, 200), null);
  assert.equal(failureRate(7, 4), null);
});

test("trace evidence favors impactful, same-direction endpoint changes and caps the result", () => {
  const endpoints = Array.from({ length: 8 }, (_, index) => ({
    name: `request ${index}`, requests: 100 + index * 100, failures: 0, p95: 100,
  }));
  const after = endpoints.map(endpoint => ({ ...endpoint, p95: 125 }));
  after[0].p95 = 200;
  after[6].p95 = 50;
  after[1].failures = 30;
  const metrics = [compareMetric("latency", reading(100), reading(125)),
    compareMetric("failureRate", reading(0), reading(0.75)), compareMetric("requests", reading(4000), reading(4000))];
  const selected = selectEvidenceEndpoints(endpoints, after, metrics, true);
  assert.equal(selected.length, requestEvidenceLimit);
  assert.deepEqual(selected.slice(0, 2).map(({ name, focus }) => [name, focus]), [["request 1", "failureRate"], ["request 7", "latency"]]);
  assert.equal(selected.some(row => row.name === "request 6"), false);
  assert.deepEqual(changedServiceMetrics([compareMetric("latency", reading(100), reading(100))]), []);
});

test("failure evidence accounts for total service traffic and keeps missing periods unknown when incomplete", () => {
  const prior = [{ name: "rare", requests: 50, failures: 20, p95: 100 }];
  const metrics = [compareMetric("failureRate", reading(1), reading(0)), compareMetric("requests", reading(2000), reading(2000))];
  assert.equal(selectEvidenceEndpoints(prior, [], metrics, true)[0]?.name, "rare");
  assert.deepEqual(selectEvidenceEndpoints(prior, [], metrics, false), []);
});

test("trace evidence has a per-period scan limit and uses the representative trace ID for navigation", () => {
  const serviceId = "SERVICE-0000000000000010";
  const endpoint = decodeEndpoint({ name: 'POST /items "v2"', requests: 50, failures: 10, p95: 125_000 });
  assert.equal(endpoint?.p95, 125);
  assert.ok(endpoint);
  const endpointQuery = endpointMetricsQuery(serviceId);
  assert.match(endpointQuery, /dt\.smartscape\.service == toSmartscapeId\("SERVICE-0000000000000010"\)/);
  assert.match(endpointQuery, /by: \{endpoint\.name\}/);
  const tracesQuery = endpointTraceQuery(serviceId, [{ name: endpoint.name, baseline: endpoint, current: endpoint, focus: "failureRate" }], "current", comparison.current);
  assert.match(tracesQuery, /fetch spans, scanLimitGBytes: 1/);
  assert.ok(tracesQuery.includes(JSON.stringify(endpoint.name)));
  assert.match(tracesQuery, /targetNs = 125000000, preferFailure = true/);
  assert.match(tracesQuery, /dedup name, sort: \{missFailure asc, distance asc/);

  const traceId = "0d6bc1bd2f374279a64c963e518e873a";
  const started = "2026-11-18T01:02:03.000Z";
  const trace = decodeTraceExample({ name: endpoint.name, traceId, spanId: "30293f118049000a", started, durationNs: 125_000_000, failed: true });
  assert.equal(trace?.durationMs, 125);
  assert.ok(trace);
  const link = new URL(distributedTraceUrl("https://example.invalid/", trace));
  assert.equal(link.pathname, "/ui/intent/dynatrace.distributedtracing/view-trace");
  assert.deepEqual(JSON.parse(decodeURIComponent(link.hash.slice(1))), { trace_id: traceId, span_id: trace.spanId, start_time: started });
});

test("graph selections include the final bin and align separated periods by elapsed time", () => {
  const total = 120;
  const interval = 5;
  assert.equal(elapsedBinAt(-1, total, interval), 0);
  assert.equal(elapsedBinAt(total, total, interval), 23);
  assert.deepEqual(rangeFromBins(23, 23, interval), { startMinute: 115, endMinute: 120 });

  const selection = rangeFromBins(elapsedBinAt(47, total, interval), elapsedBinAt(35, total, interval), interval);
  assert.deepEqual(selection, { startMinute: 35, endMinute: 50 });
  assert.deepEqual(comparisonForElapsedRange({
    baseline: { start: 0, end: 2 * hour },
    current: { start: 72 * hour, end: 74 * hour },
  }, selection), {
    baseline: { start: 35 * minute, end: 50 * minute },
    current: { start: 72 * hour + 35 * minute, end: 72 * hour + 50 * minute },
  });
});

function pairedBins(metric: InvestigationMetric, before: (number | null)[], after: (number | null)[]) {
  const observation = (values: (number | null)[]): Observation => ({
    ...reading(null),
    points: values.map((value, index) => ({ elapsedMinutes: index * 5, elapsedEndMinutes: (index + 1) * 5, value })),
  });
  return compareMetric(metric, observation(before), observation(after));
}

test("the p95 suggestion picks the largest qualifying peak and respects the active latency threshold", () => {
  const delta = pairedBins("latency", [100, 100, 100, 100, 100, 100, 0, 100], [130, 150, null, 110, 160, 125, 1000, 122]);
  assert.deepEqual(suggestInvestigationRange(delta, 15), { startMinute: 20, endMinute: 30 });
  assert.deepEqual(suggestInvestigationRange(delta, 60), { startMinute: 20, endMinute: 25 });
  assert.equal(suggestInvestigationRange(delta, 61), null);
});

test("failure suggestions sum increases across adjacent observed bins and preserve gaps and zero counts", () => {
  const delta = pairedBins("failures", [0, 0, 0, null, 1, 1, 1], [4, 0, 3, 20, 4, 4, 1]);
  assert.deepEqual(suggestInvestigationRange(delta, 15), { startMinute: 20, endMinute: 30 });
  assert.deepEqual(suggestInvestigationRange(pairedBins("failures", [0], [1]), 15), { startMinute: 0, endMinute: 5 });
  assert.equal(suggestInvestigationRange(pairedBins("failures", [null, 1], [9, 0]), 15), null);
});

test("interval evidence queries only the selected windows and searches traces only for the chosen endpoint", async t => {
  const serviceId = "SERVICE-0000000000000010";
  const windows = comparisonForElapsedRange(comparison, rangeFromBins(7, 8, 1));
  const calls: Parameters<typeof queryExecutionClient.queryExecute>[0]["body"][] = [];
  t.mock.method(queryExecutionClient, "queryExecute", ({ body }: Parameters<typeof queryExecutionClient.queryExecute>[0]) => {
    calls.push(body);
    const firstBin = Date.parse(body.defaultTimeframeStart!);
    const endBin = Date.parse(body.defaultTimeframeEnd!);
    const baseline = firstBin === windows.baseline.start;
    const records = body.query.startsWith("timeseries") ? [
      { name: "GET /orders", requests: baseline ? 75 : 90, failures: baseline ? 0 : 7, p95: baseline ? 50_000 : 125_000, firstBin, endBin },
      ...(baseline ? [
        { name: "GET /history", requests: 10, failures: 0, p95: null, firstBin, endBin },
        { name: "GET /misaligned", requests: 5, failures: 0, p95: 50_000, firstBin, endBin: endBin + minute },
      ] : []),
    ] : [
      { name: "GET /orders", traceId: "0d6bc1bd2f374279a64c963e518e873a", started: body.defaultTimeframeStart, durationNs: 125_000_000, failed: !baseline },
    ];
    return Promise.resolve({ state: "SUCCEEDED", result: { records, metadata: {} } });
  });

  const signal = new AbortController().signal;
  const result = await loadIntervalRequestEvidence(serviceId, windows, 1, signal);
  assert.deepEqual(calls.map(call => call.query), [endpointMetricsQuery(serviceId, 1), endpointMetricsQuery(serviceId, 1)]);
  assert.match(calls[0].query, /interval: 1m/);
  assert.ok(result.endpointWarning);
  assert.deepEqual(result.endpoints.map(row => row.name), ["GET /orders", "GET /history"]);
  assert.equal(result.endpoints[0].baseline?.failures, 0);
  assert.equal(result.endpoints[0].current?.failures, 7);
  assert.equal(result.endpoints[0].current?.p95, 125);
  assert.equal(result.endpoints[1].current, null);

  const traces = await loadEndpointTraces(serviceId, [result.endpoints[0]], windows, signal);
  assert.equal(traces.baseline.rows[0].failed, false);
  assert.equal(traces.current.rows[0].failed, true);
  assert.deepEqual(calls.map(({ defaultTimeframeStart, defaultTimeframeEnd }) => [defaultTimeframeStart, defaultTimeframeEnd]),
    [windows.baseline, windows.current, windows.baseline, windows.current].map(({ start, end }) => [new Date(start).toISOString(), new Date(end).toISOString()]));
  for (const { query, defaultTimeframeStart, defaultTimeframeEnd } of calls.slice(2)) {
    assert.match(query, /in\(endpoint\.name, \{"GET \/orders"\}\)/);
    assert.ok(query.includes(`start_time >= toTimestamp("${defaultTimeframeStart}")`));
    assert.ok(query.includes(`start_time < toTimestamp("${defaultTimeframeEnd}")`));
  }
});

test("trace lookup uses the selected investigation metric for both periods", async t => {
  const queries: string[] = [];
  t.mock.method(queryExecutionClient, "queryExecute", ({ body }: Parameters<typeof queryExecutionClient.queryExecute>[0]) => {
    queries.push(body.query);
    return Promise.resolve({ state: "SUCCEEDED", result: { records: [], metadata: {} } });
  });

  const serviceId = "SERVICE-0000000000000010";
  const windows = comparisonForElapsedRange(comparison, rangeFromBins(7, 8, 1));
  const baseline = { name: "GET /orders", requests: 500, failures: 1, p95: 100 };
  const current = { ...baseline, p95: 900 };
  const endpoints = compareEndpointWindows([baseline], [current]);
  const signal = new AbortController().signal;
  assert.equal(endpoints[0].focus, "failureRate");

  await loadEndpointTraces(serviceId, endpoints, windows, signal, "latency");
  assert.match(queries[0], /targetNs = 100000000, preferFailure = false/);
  assert.match(queries[1], /targetNs = 900000000, preferFailure = false/);

  await loadEndpointTraces(serviceId, endpoints, windows, signal, "failures");
  assert.match(queries[2], /targetNs = 100000000, preferFailure = true/);
  assert.match(queries[3], /targetNs = 900000000, preferFailure = true/);

  const zeroBaselineFailures = compareEndpointWindows([{ ...baseline, failures: 0 }], [current]);
  await loadEndpointTraces(serviceId, zeroBaselineFailures, windows, signal, "failures");
  assert.match(queries[4], /targetNs = 100000000, preferFailure = false/);
  assert.match(queries[5], /targetNs = 900000000, preferFailure = true/);

  await loadEndpointTraces(serviceId, endpoints, windows, signal);
  assert.deepEqual(queries.slice(6), queries.slice(2, 4));
});

test("Grail decoding keeps missing request bins null and recognizes suppressed zero failures", () => {
  const window = { start: 0, end: 3 * hour };
  const service = decodeEntity({
    id: "s", firstBin: "0", binMinutes: 60, latency: ["1000", null, 2000], latencyTotal: 1800,
    requests: ["100", null, "300"], requestsTotal: "400", failures: [null, null, "20"],
  }, "Service", window);
  assert.equal(service?.observations.latency?.value, 1.8);
  assert.equal(service?.observations.failureRate?.value, 5);
  assert.deepEqual(service?.observations.failures?.points.map(point => point.value), [0, null, 20]);
  assert.deepEqual(service?.observations.requests?.points.map(point => point.elapsedMinutes), [0, 60, 120]);
  assert.equal(service?.observations.failureRate?.coverage, 2 / 3);
});

test("coverage accounts for a clipped first and last bin by duration", () => {
  const row = {
    id: "h", firstBin: 0, binMinutes: 60, cpuAverage: [40, null, 60], cpuAverageTotal: 50, cpuPeak: [60, null, 80], cpuPeakTotal: 80,
    memoryAverage: ["72", null, 88], memoryAverageTotal: "80",
    memoryPeak: ["79", null, 95], memoryPeakTotal: "95",
  };
  const period = { start: hour / 2, end: hour * 2.5 };
  const host = decodeEntity(row, "Host", period);
  assert.equal(host?.observations.cpuAverage?.coverage, 0.5);
  assert.equal(host?.observations.memoryAverage?.value, 80);
  assert.equal(host?.observations.memoryAverage?.coverage, 0.5);
  assert.deepEqual(host?.observations.memoryAverage?.points.map(point => point.value), [72, null, 88]);
  assert.equal(host?.observations.memoryPeak?.value, 95);
  assert.equal(host?.observations.memoryPeak?.coverage, 0.5);
  assert.deepEqual(host?.observations.memoryPeak?.points.map(point => point.value), [79, null, 95]);
  assert.deepEqual(host?.observations.cpuAverage?.points.map(point => point.elapsedMinutes), [0, 30, 90]);
  assert.equal(decodeEntity(row, "Host", period, 60), null);
});

test("host query returns the bin and full-period maximum memory usage", () => {
  const query = metricsQuery("Host", 60);
  assert.match(query, /memoryPeak = max\(dt\.host\.memory\.usage\)/);
  assert.match(query, /memoryPeakTotal = max\(dt\.host\.memory\.usage, scalar: true\)/);
  assert.match(query, /\| fields [^\n]+, memoryPeak, memoryPeakTotal$/);
});

test("Problem decoder deduplicates topology links and preserves event severity and timestamps", () => {
  const problem = decodeProblem({
    id: "internal", displayId: "TEST-1", severity: 2, affected: [{ id: "h" }, { id: "s" }], root: { id: "h" },
    started: "2026-11-18T10:00:00Z", ended: "2026-11-18T10:30:00Z",
  });
  assert.deepEqual(problem?.entityIds, ["h", "s"]);
  assert.equal(problem?.severity, "2");
  assert.equal(problem?.start, Date.parse("2026-11-18T10:00:00Z"));
  assert.equal(problem?.end, Date.parse("2026-11-18T10:30:00Z"));
});

test("service scoring enforces minimum volume in both periods", () => {
  const [row] = analyzeEntities([service(10, defaultComparisonCriteria.minimumRequests - 1, 0)], [service(200, 1000, 10)], [], comparison, complete);
  assert.equal(row.priority, "Insufficient Data");
  assert.equal(row.score, null);
});

test("low data coverage and a result-limited period do not imply stability", () => {
  const before = service(10, 1000, 0, defaultComparisonCriteria.minimumCoveragePercent / 100 - 0.1);
  const after = service(200, 1000, 10);
  const [sparse] = analyzeEntities([before], [after], [], comparison, complete);
  const [limited] = analyzeEntities([], [after], [], comparison, { ...complete, baseline: true });
  assert.equal(sparse.direction, "Insufficient data");
  assert.equal(limited.primary.status, "Outside result limit");
  assert.equal(limited.coverage, null);
});

test("a documented failure-rate change contributes points even with a zero baseline", () => {
  const [row] = analyzeEntities([service(100, 1000, 0)], [service(100, 1000, 2)], [], comparison, complete);
  assert.equal(row.direction, "Degraded");
  assert.equal(row.priority, "High");
  assert.equal(row.score, scoring.failureRate.maximum + 5);
  assert.equal(row.primary.status, "New");
  assert.equal(row.primary.absolute, 2);
  assert.deepEqual(row.reasons.find(reason => reason.kind === "serviceImpact"), {
    kind: "serviceImpact", points: 5, traffic: null, additionalFailures: { count: 20, points: 5 },
  });
});

test("a missing signal does not imply stability but permits scoring an observed degradation", () => {
  const before = service(100, 1000, 1);
  delete before.observations.failureRate;
  const [unchanged] = analyzeEntities([before], [service(100, 1000, 1)], [], comparison, complete);
  const [degraded] = analyzeEntities([before], [service(200, 1000, 1)], [], comparison, complete);
  assert.equal(unchanged.direction, "Insufficient data");
  assert.equal(degraded.direction, "Degraded");
  assert.equal(degraded.score, scoring.latency.maximum + 5);
});

test("priority includes applicable Problem points and caps the score", () => {
  const problem: Problem = {
    key: "1", id: "TEST-1", title: "Service slowdown", status: "ACTIVE", severity: "3", category: "SLOWDOWN",
    start: comparison.current.start + hour, end: null, entityIds: ["test-service"],
  };
  const before = service(100, 10_000, 0);
  const after = service(200, 10_000, 5);
  const [completeRow] = analyzeEntities([before], [after], [problem], comparison, complete);
  const [partialRow] = analyzeEntities([before], [after], [problem], comparison, { ...complete, problems: true });
  assert.equal(completeRow.score, 100);
  assert.equal(completeRow.priority, "Critical");
  assert.deepEqual(completeRow.reasons.filter(reason => reason.kind === "metric" || reason.kind === "problem"), [
    { kind: "metric", metric: "failureRate", coverage: 1, points: 55 },
    { kind: "metric", metric: "latency", coverage: 1, points: 45 },
    { kind: "problem", points: 25 },
  ]);
  assert.ok(completeRow.reasons.some(reason => reason.kind === "scoreCap"));
  assert.equal(completeRow.rawScore, 137);
  assert.ok(partialRow.reasons.some(reason => reason.kind === "incompleteProblems"));
  assert.equal(partialRow.reasons.some(reason => reason.kind === "problem"), false);
});

test("a baseline-only failure problem does not appear in the comparison or add points", () => {
  const problem: Problem = {
    key: "1", id: "TEST-1", title: "Failure rate increase", status: "CLOSED", severity: "3", category: "ERROR",
    start: comparison.current.start - hour, end: comparison.current.start, entityIds: ["test-service"],
  };
  const [row] = analyzeEntities([service(29.73, 1000, 1)], [service(33.13, 1000, 1)], [problem], comparison, complete);
  assert.equal(row.primary.metric, "latency");
  assert.equal(row.score, 0);
  assert.deepEqual(row.comparisonProblems, []);
  assert.equal(row.reasons.some(reason => reason.kind === "problem"), false);
});

test("an ongoing problem and a new comparison-period problem contribute one bonus per entity", () => {
  const ongoing: Problem = {
    key: "1", id: "TEST-1", title: "Failure rate increase", status: "ACTIVE", severity: "3", category: "ERROR",
    start: comparison.current.start - hour, end: null, entityIds: ["test-service"],
  };
  const newProblem = { ...ongoing, key: "2", id: "TEST-2", start: comparison.current.start };
  const afterPeriod = { ...ongoing, key: "3", id: "TEST-3", start: comparison.current.end };
  const [row] = analyzeEntities([service(100, 1000, 1)], [service(100, 1000, 1)],
    [ongoing, newProblem, afterPeriod], comparison, complete);
  assert.deepEqual(row.comparisonProblems, [ongoing, newProblem]);
  assert.deepEqual(row.reasons.filter(reason => reason.kind === "problem"), [{ kind: "problem", points: scoring.problemPoints }]);
  assert.equal(row.score, scoring.problemPoints);
});

test("traffic alone does not count as degradation", () => {
  const [row] = analyzeEntities([service(100, 2_000, 1)], [service(100, 8_000, 1)], [], comparison, complete);
  assert.equal(row.direction, "Traffic change");
  assert.equal(row.primary.metric, "requests");
  assert.equal(row.score, 0);
  assert.equal(row.reasons.some(reason => reason.kind === "serviceImpact"), false);
});

test("equal latency regressions rank higher with more requests, normalized to a day", () => {
  const score = (volume: number, windows = comparison) =>
    analyzeEntities([service(500, volume, 1)], [service(1500, volume, 1)], [], windows, complete)[0];
  assert.equal(score(200).score, 45);
  const busy = score(50_000);
  const short = score(12_500, presetComparison(6, now));
  assert.equal(busy.score, 57);
  assert.equal(short.score, busy.score);
  assert.deepEqual(short.reasons.find(reason => reason.kind === "serviceImpact"), {
    kind: "serviceImpact", points: 12, traffic: { requests: 12_500, requestsPerDay: 50_000, points: 12 }, additionalFailures: null,
  });
});

test("additional failures use the comparison request count and share one impact bonus with traffic", () => {
  const [row] = analyzeEntities([service(500, 40_000, 1)], [service(1500, 50_000, 2)], [], comparison, complete);
  assert.deepEqual(row.reasons.find(reason => reason.kind === "serviceImpact"), {
    kind: "serviceImpact", points: 12, traffic: { requests: 50_000, requestsPerDay: 50_000, points: 12 },
    additionalFailures: { count: 500, points: 12 },
  });
  assert.equal(row.score, 97);
});

test("persistence counts the longest continuous degradation and excludes isolated coarse bins", () => {
  const periods = (values: (number | null)[], step = 5) => values.map((value, index) => ({
    value, elapsedMinutes: index * step, elapsedEndMinutes: (index + 1) * step,
  }));
  const score = (values: (number | null)[], step = 5) => {
    const before = service(100, 200, 1);
    const after = service(200, 200, 1);
    before.observations.latency = { ...reading(100), points: periods(values.map(() => 100), step) };
    after.observations.latency = { ...reading(200), points: periods(values, step) };
    return analyzeEntities([before], [after], [], comparison, complete)[0];
  };
  const contiguous = score(Array<number>(12).fill(200));
  assert.deepEqual(contiguous.reasons.find(reason => reason.kind === "persistence"), {
    kind: "persistence", metric: "latency", minutes: 60, points: 10,
  });
  assert.equal(contiguous.score, 55);
  const gap = score([200, 200, 200, null, 200, 200, 200]);
  assert.deepEqual(gap.reasons.find(reason => reason.kind === "persistence"), {
    kind: "persistence", metric: "latency", minutes: 15, points: 3,
  });
  assert.equal(score([200], 60).reasons.some(reason => reason.kind === "persistence"), false);
});

test("custom criteria reclassify existing service observations and update their score", () => {
  const before = [service(100, 800, 0)];
  const after = [service(110, 960, 0.25)];
  const classify = (overrides: Partial<typeof defaultComparisonCriteria>) =>
    analyzeEntities(before, after, [], comparison, complete, { ...defaultComparisonCriteria, ...overrides })[0];

  assert.equal(classify({}).direction, "Stable");
  assert.equal(classify({ trafficThreshold: 20 }).direction, "Traffic change");
  const latencyChange = classify({ latency: 10, trafficThreshold: 20 });
  assert.equal(latencyChange.direction, "Degraded");
  assert.equal(latencyChange.primary.metric, "latency");
  assert.equal(latencyChange.score, scoring.latency.points);
  assert.equal(classify({ failureRate: 0.25 }).primary.metric, "failureRate");
  assert.equal(classify({ minimumRequests: 801 }).direction, "Insufficient data");

  const [sparse] = analyzeEntities([service(100, 900, 0, 0.02)], [service(115, 900, 0, 0.02)], [], comparison, complete,
    { ...defaultComparisonCriteria, minimumCoveragePercent: 2 });
  assert.equal(sparse.direction, "Degraded");
  assert.equal(sparse.score, 1);
});

test("criteria validation rejects incomplete, out-of-range, and fractional request limits", () => {
  assert.ok(isComparisonCriteria(defaultComparisonCriteria));
  assert.ok(isComparisonCriteria({ ...defaultComparisonCriteria, failureRate: 0.03, minimumCoveragePercent: 75.5 }));
  assert.equal(isComparisonCriteria({ latency: 10 }), false);
  assert.equal(isComparisonCriteria({ ...defaultComparisonCriteria, cpuAverage: 0 }), false);
  assert.equal(isComparisonCriteria({ ...defaultComparisonCriteria, highHostUsage: 101 }), false);
  assert.equal(isComparisonCriteria({ ...defaultComparisonCriteria, minimumRequests: 20.5 }), false);
});

test("memory can drive host direction, while high usage is independent of a period change", () => {
  const host = (cpu: number, memory: Observation | undefined): EntityPeriod => ({
    id: "test-host", name: "test-host", type: "Host",
    observations: { cpuAverage: reading(cpu), cpuPeak: reading(cpu + 5), memoryAverage: memory },
  });
  const compareHost = (before: EntityPeriod, after: EntityPeriod) => analyzeEntities([before], [after], [], comparison, complete)[0];
  const degraded = compareHost(host(60, reading(60)), host(46, reading(83)));
  assert.equal(degraded.direction, "Degraded");
  assert.equal(degraded.primary.metric, "memoryAverage");
  assert.deepEqual(degraded.highUsage, [{ metric: "memoryAverage", value: 83 }]);

  const improved = compareHost(host(46, reading(97)), host(46, reading(84)));
  assert.equal(improved.direction, "Improved");
  assert.equal(improved.primary.metric, "memoryAverage");
  assert.deepEqual(improved.highUsage, [{ metric: "memoryAverage", value: 84 }]);

  const stable = compareHost(host(81, reading(86)), host(80, reading(87)));
  assert.equal(stable.direction, "Stable");
  assert.deepEqual(stable.highUsage, [{ metric: "cpuAverage", value: 80 }, { metric: "memoryAverage", value: 87 }]);

  const beforePeak = host(40, reading(55));
  const afterPeak = host(40, reading(55));
  beforePeak.observations.memoryPeak = reading(65);
  afterPeak.observations.memoryPeak = reading(98);
  const peakOnly = compareHost(beforePeak, afterPeak);
  assert.equal(peakOnly.metrics.find(metric => metric.metric === "memoryPeak")?.absolute, 33);
  assert.equal(peakOnly.direction, "Stable");
  assert.equal(peakOnly.score, 0);
  assert.deepEqual(peakOnly.highUsage, []);

  const partial = compareHost(host(52, undefined), host(37, reading(90, 0.25)));
  assert.equal(partial.direction, "Improved");
  assert.equal(partial.primary.metric, "cpuAverage");
  assert.deepEqual(partial.highUsage, []);

  const before = host(60, reading(70));
  const after = host(65, reading(74));
  for (const metric of ["cpuAverage", "cpuPeak", "memoryAverage"] as const) {
    const criteria = { ...defaultComparisonCriteria, [metric]: 4, highHostUsage: 65 };
    const [custom] = analyzeEntities([before], [after], [], comparison, complete, criteria);
    assert.equal(custom.direction, "Degraded");
    assert.equal(custom.primary.metric, metric);
    assert.deepEqual(custom.highUsage, [{ metric: "cpuAverage", value: 65 }, { metric: "memoryAverage", value: 74 }]);
  }
});

test("all presets and custom comparisons have equal nonoverlapping periods", () => {
  for (const hours of [6, 24, 168]) {
    const { current, baseline } = presetComparison(hours, now);
    assert.equal(current.start, baseline.end);
    assert.equal(current.end - current.start, hours * hour);
    assert.equal(baseline.end - baseline.start, hours * hour);
    assert.equal(windowError({ current, baseline }, now), null);
    assert.equal(includesStart(baseline, baseline.end), false);
    assert.equal(includesStart(current, current.start), true);
  }
  assert.match(windowError({ ...comparison, baseline: { ...comparison.baseline, start: comparison.baseline.start - hour } }, now) ?? "", /길이가 같아야/);
  const tooLong = { current: { start: now - maxDuration - hour, end: now }, baseline: comparison.baseline };
  assert.match(windowError(tooLong, now) ?? "", /1시간 이상 7일 이하/);
  const overlap = { ...comparison, baseline: { start: comparison.baseline.start + hour, end: comparison.baseline.end + hour } };
  assert.match(windowError(overlap, now) ?? "", /기준 기간은 비교 기간이 시작하기 전에/);
});

test("comparison windows align to complete bins without shifting the requested bounds", () => {
  assert.equal(binMinutes(presetComparison(6, 0)), 15);
  assert.equal(binMinutes(presetComparison(24, 0)), 60);
  assert.equal(binMinutes(presetComparison(168, 0)), 360);
  assert.equal(binMinutes(presetComparison(24, 10 * hour + 7 * minute)), 1);
  const longerWindow = { start: 7 * minute, end: 1517 * minute };
  assert.equal(binMinutes({ current: longerWindow, baseline: longerWindow }), undefined);
  const weekly = presetComparison(168, now);
  assert.equal(weekly.current.end % (15 * minute), 0);
  assert.ok(binMinutes(weekly));
});

test("Demo runs through the same decoder and analysis across the requested scenarios", () => {
  const demo = demoSnapshot(comparison);
  const rows = demo.metrics.flatMap(source => analyzeEntities(source.baseline.rows, source.current.rows, demo.problems, comparison, complete));
  const byName = new Map(rows.map(row => [row.name, row]));
  assert.equal(byName.get("checkout-api")?.primary.metric, "latency");
  assert.equal(byName.get("identity-gateway")?.primary.metric, "failureRate");
  assert.equal(byName.get("compute-prod-07")?.direction, "Degraded");
  assert.deepEqual(byName.get("compute-prod-07")?.metrics.map(metric => metric.metric),
    ["cpuAverage", "cpuPeak", "memoryAverage", "memoryPeak"]);
  assert.equal(byName.get("catalog-search")?.direction, "Improved");
  assert.equal(byName.get("telemetry-router")?.direction, "Traffic change");
  assert.equal(byName.get("recommendation-job")?.direction, "Insufficient data");
  assert.equal(byName.get("checkout-api")?.comparisonProblems.length, 1);
  assert.equal(byName.get("catalog-search")?.comparisonProblems.length, 0);
  assert.equal(demo.baselineProblems.rows.length, 1);
  assert.equal(demo.currentProblems.rows.length, 2);
});
