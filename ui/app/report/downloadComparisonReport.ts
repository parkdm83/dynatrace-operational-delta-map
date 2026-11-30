import { createComparisonPdf } from "./comparisonPdf";
import type { ComparisonReport } from "./comparisonReport";

export async function downloadComparisonReport(report: ComparisonReport) {
  const font = await fetch(new URL("assets/report/NotoSansKR-Regular.ttf", document.baseURI));
  if (!font.ok) throw new Error("PDF 글꼴을 불러오지 못했습니다.");

  const pdf = await createComparisonPdf(report, new Uint8Array(await font.arrayBuffer()));
  const url = URL.createObjectURL(new Blob([new Uint8Array(pdf)], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "operational-data-map-report.pdf";
  document.body.append(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}
