import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { PDFDocument } from "pdf-lib";
import { comparisonLine } from "../analysis/comparisonSeries.ts";
import { analyzeEntities } from "../analysis/deltas.ts";
import { presetComparison } from "../analysis/periods.ts";
import { createFormatters } from "../components/format.ts";
import { demoSnapshot } from "../data/demo.ts";
import { createComparisonPdf } from "./comparisonPdf.ts";
import { buildComparisonReport } from "./comparisonReport.ts";

function fixture() {
  const comparison = presetComparison(24, Date.parse("2026-11-30T04:00:00Z"));
  const snapshot = demoSnapshot(comparison);
  const rows = snapshot.metrics.flatMap(({ baseline, current }) => analyzeEntities(
    baseline.rows, current.rows, snapshot.problems, comparison,
    { baseline: false, current: false, problems: false },
  ));
  return {
    selection: [{ id: "checkout-api", name: "checkout-api" }, { id: "inventory-sync", name: "inventory-sync" }],
    rows, comparison, format: createFormatters(), demo: true, incomplete: false,
  };
}

test("the report uses the selected services and the same period, values and statuses as the comparison", () => {
  const input = fixture();
  input.selection.push({ id: "missing-service", name: "수집되지 않은 서비스" });
  const report = buildComparisonReport({ ...input, incomplete: true });

  assert.deepEqual(report.services.map(service => service.name), ["checkout-api", "inventory-sync", "수집되지 않은 서비스"]);
  assert.equal(report.baseline, input.format.range(input.comparison.baseline));
  assert.equal(report.current, input.format.range(input.comparison.current));
  assert.equal(report.timeZone, input.format.timeZone);
  assert.equal(report.totalMinutes, 1440);
  assert.equal(report.incomplete, true);

  const checkout = input.rows.find(row => row.id === "checkout-api")!;
  assert.equal(report.services[0].direction, checkout.direction);
  for (const [index, metric] of (["latency", "failureRate", "requests"] as const).entries()) {
    const source = checkout.metrics.find(delta => delta.metric === metric)!;
    const target = report.services[0].metrics[index];
    assert.equal(target.baseline, input.format.value(metric, source.baseline?.value));
    assert.equal(target.current, input.format.value(metric, source.current?.value));
    assert.equal(target.change, input.format.change(source));
    assert.deepEqual(target.currentPoints, source.current?.points);
  }
  assert.equal(report.services[1].metrics[1].current, "0%");
  assert.equal(report.services[2].direction, "Insufficient data");
  assert.equal(report.services[2].metrics[1].current, "—");
});

test("the shared chart renderer retains observed zeroes and breaks the line at missing bins", () => {
  const points = [
    { elapsedMinutes: 0, elapsedEndMinutes: 1, value: 0 },
    { elapsedMinutes: 1, elapsedEndMinutes: 2, value: null },
    { elapsedMinutes: 2, elapsedEndMinutes: 3, value: 0 },
    { elapsedMinutes: 3, elapsedEndMinutes: 4, value: 3 },
  ];
  const drawing = comparisonLine(points, minute => minute, value => value);
  assert.equal(drawing.path, "M0.00 0.00 M2.00 0.00 L3.00 3.00");
  assert.deepEqual(drawing.isolated, [{ x: 0, y: 0 }]);
});

test("the PDF embeds the Korean font and includes a summary and each selected service in one file", async () => {
  const input = fixture();
  input.rows = input.rows.map(row => row.id === "checkout-api" ? { ...row, name: "결제 게이트웨이" } : row);
  const font = await readFile(new URL("../../assets/report/NotoSansKR-Regular.ttf", import.meta.url));
  const report = buildComparisonReport(input);
  const pdf = await PDFDocument.load(await createComparisonPdf(report, font));
  assert.equal(pdf.getTitle(), "Operational Data Map - 배포 전후 비교 리포트");
  assert.equal(pdf.getPageCount(), 3);
  assert.ok(pdf.getPages().every(page => page.node.Contents() != null));

  const many = [
    ...input.selection,
    ...Array.from({ length: 20 }, (_, index) => ({
      id: `report-service-${index}`,
      name: `서비스 ${index} · 지역별 요청 처리 게이트웨이 · 롱네임`,
    })),
  ];
  const paginated = await PDFDocument.load(await createComparisonPdf(buildComparisonReport({ ...input, selection: many }), font));
  assert.equal(paginated.getPageCount(), many.length + 2);
});
