import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, PageSizes, rgb, type Color, type PDFFont, type PDFPage } from "pdf-lib";
import { comparisonLine } from "../analysis/comparisonSeries.ts";
import { directionLabels, koreanLocale, periodLabels } from "../components/labels.ts";
import { reportDirections, type ComparisonReport, type ReportMetric } from "./comparisonReport.ts";

const [pageWidth, pageHeight] = PageSizes.A4;
const margin = 40;
const contentWidth = pageWidth - margin * 2;
const contentBottom = pageHeight - 60;
const chartHeight = 142;
const ink = rgb(0.09, 0.15, 0.25);
const muted = rgb(0.32, 0.39, 0.48);
const grid = rgb(0.84, 0.88, 0.92);
const surface = rgb(0.95, 0.97, 0.99);
const accent = rgb(0.03, 0.41, 0.39);
const baselineColor = rgb(0.1, 0.37, 0.68);
const currentColor = rgb(0.68, 0.24, 0.11);
const chartNumber = new Intl.NumberFormat(koreanLocale, { maximumFractionDigits: 6 });

function write(page: PDFPage, font: PDFFont, value: string, x: number, top: number, size: number, color: Color = ink) {
  page.drawText(value, { font, x, y: pageHeight - top - size, size, color });
}

function box(page: PDFPage, x: number, top: number, width: number, height: number, color: Color) {
  page.drawRectangle({ x, y: pageHeight - top - height, width, height, color });
}

function line(page: PDFPage, x: number, endX: number, top: number, color: Color, dashArray?: number[]) {
  const y = pageHeight - top;
  page.drawLine({ start: { x, y }, end: { x: endX, y }, color, thickness: 1, dashArray });
}

function wrapName(value: string, font: PDFFont, size: number, width: number) {
  const lines: string[] = [];
  let current = "";
  for (const character of value.replace(/\s+/g, " ").trim()) {
    if (current && font.widthOfTextAtSize(current + character, size) > width) {
      const space = current.lastIndexOf(" ");
      lines.push(space > 0 ? current.slice(0, space) : current);
      current = space > 0 ? current.slice(space + 1) : "";
    }
    current += character;
  }
  lines.push(current.trim());
  return lines;
}

function addPage(pdf: PDFDocument, font: PDFFont) {
  const page = pdf.addPage(PageSizes.A4);
  box(page, margin, 30, 4, 12, accent);
  write(page, font, "Operational Data Map", margin + 12, 29, 11, accent);
  return page;
}

function drawSummary(pdf: PDFDocument, report: ComparisonReport, font: PDFFont) {
  let page = addPage(pdf, font);
  write(page, font, "배포 전후 비교 리포트", margin, 54, 25);
  write(page, font, `선택 서비스 ${report.services.length}개 · ${report.demo ? "예시 데이터" : "실데이터"} · ${report.timeZone}`, margin, 94, 11, muted);
  write(page, font, `${periodLabels.baseline}  ${report.baseline}`, margin, 116, 11);
  write(page, font, `${periodLabels.current}  ${report.current}`, margin, 135, 11);
  if (report.incomplete) {
    write(page, font, "일부 서비스 지표 조회가 불완전합니다. 화면의 조회 안내를 함께 확인하세요.", margin, 155, 10, currentColor);
  }

  const cardWidth = (contentWidth - 8 * (reportDirections.length - 1)) / reportDirections.length;
  reportDirections.forEach((direction, index) => {
    const x = margin + index * (cardWidth + 8);
    box(page, x, 180, cardWidth, 59, surface);
    write(page, font, directionLabels[direction], x + 9, 189, 9, muted);
    const count = report.services.filter(service => service.direction === direction).length;
    write(page, font, `${count}개`, x + 9, 206, 16);
  });

  const statusX = pageWidth - margin - 108;
  const tableHeader = (top: number) => {
    box(page, margin, top, contentWidth, 25, surface);
    write(page, font, "선택 서비스", margin + 8, top + 5, 10);
    write(page, font, "비교 판정", statusX, top + 5, 10);
    return top + 25;
  };

  write(page, font, "서비스별 판정", margin, 258, 15);
  let top = tableHeader(282);
  for (const service of report.services) {
    const names = wrapName(service.name, font, 10, statusX - margin - 20);
    const height = Math.max(25, 12 * names.length + 12);
    if (top + height > contentBottom) {
      page = addPage(pdf, font);
      write(page, font, "서비스별 판정 (계속)", margin, 54, 19);
      top = tableHeader(88);
    }
    names.forEach((name, index) => write(page, font, name, margin + 8, top + 6 + index * 12, 10));
    write(page, font, directionLabels[service.direction], statusX, top + 6, 10);
    top += height;
    line(page, margin, pageWidth - margin, top, grid);
  }
}

function drawChart(page: PDFPage, font: PDFFont, metric: ReportMetric, totalMinutes: number, top: number) {
  const left = margin + 66;
  const width = contentWidth - 84;
  const plotTop = top + 38;
  const plotHeight = 72;
  const values = [...metric.baselinePoints, ...metric.currentPoints].flatMap(point => point.value == null ? [] : [point.value]);
  box(page, margin, top, contentWidth, chartHeight - 8, surface);
  write(page, font, `${metric.name} 추이 (${metric.unit})`, margin + 11, top + 8, 11);
  if (values.length === 0) {
    write(page, font, "두 기간에 수집된 지표가 없습니다.", margin + 11, top + 54, 10, muted);
    return;
  }

  const peak = Math.max(0, ...values);
  const magnitude = peak > 0 ? 10 ** Math.floor(Math.log10(peak)) : 1;
  const maximum = Math.max(metric.unit === "건" ? 2 : 0, peak > 0 ? Math.ceil(peak / magnitude) * magnitude : 1);
  const x = (elapsed: number) => width * elapsed / totalMinutes;
  const y = (value: number) => plotHeight * (1 - value / maximum);
  for (const value of [0, maximum / 2, maximum]) {
    const label = chartNumber.format(value);
    line(page, left, left + width, plotTop + y(value), grid);
    write(page, font, label, left - 7 - font.widthOfTextAtSize(label, 8), plotTop + y(value) - 5, 8, muted);
  }

  const series = [
    { label: periodLabels.current, points: metric.currentPoints, color: currentColor, dashes: undefined, legendX: pageWidth - margin - 106 },
    { label: periodLabels.baseline, points: metric.baselinePoints, color: baselineColor, dashes: [4, 3], legendX: pageWidth - margin - 208 },
  ];
  for (const { label, points, color, dashes, legendX } of series) {
    const drawing = comparisonLine(points, x, y);
    line(page, legendX, legendX + 16, top + 16, color, dashes);
    write(page, font, drawing.path ? label : `${label} · 없음`, legendX + 22, top + 10, 8, muted);
    if (!drawing.path) continue;
    page.drawSvgPath(drawing.path, {
      x: left, y: pageHeight - plotTop, borderColor: color, borderWidth: 1.45, borderDashArray: dashes,
    });
    for (const dot of drawing.isolated) {
      page.drawCircle({ x: left + dot.x, y: pageHeight - plotTop - dot.y, size: 1.7, color });
    }
  }

  const useHours = totalMinutes >= 120;
  for (let index = 0; index <= 4; index++) {
    const elapsed = totalMinutes * index / 4;
    const label = `${chartNumber.format(useHours ? elapsed / 60 : elapsed)}${useHours ? "시간" : "분"}`;
    const width = font.widthOfTextAtSize(label, 8);
    write(page, font, label, Math.min(left + x(elapsed) - width / 2, pageWidth - margin - 8 - width), plotTop + plotHeight + 7, 8, muted);
  }
}

function drawDetails(pdf: PDFDocument, report: ComparisonReport, font: PDFFont) {
  for (const service of report.services) {
    let page = addPage(pdf, font);
    const names = wrapName(service.name, font, 19, contentWidth);
    names.forEach((name, index) => write(page, font, name, margin, 54 + index * 24, 19));
    let top = 58 + names.length * 24;
    write(page, font, directionLabels[service.direction], margin, top, 11, accent);
    top += 28;

    const columns = [margin + 8, margin + 137, margin + 269, margin + 398];
    box(page, margin, top, contentWidth, 26, surface);
    ["지표", periodLabels.baseline, periodLabels.current, "변화"].forEach((label, index) =>
      write(page, font, label, columns[index], top + 6, 10));
    top += 26;
    for (const metric of service.metrics) {
      [metric.name, metric.baseline, metric.current, metric.change].forEach((value, index) =>
        write(page, font, value, columns[index], top + 6, 10));
      top += 25;
      line(page, margin, pageWidth - margin, top, grid);
    }
    top += 16;
    write(page, font, "지표 추이 · 가로축은 각 기간의 시작 후 경과 시간입니다.", margin, top, 10, muted);
    top += 22;
    for (const metric of service.metrics) {
      if (top + chartHeight > contentBottom - 19) {
        page = addPage(pdf, font);
        write(page, font, "서비스 지표 추이 (계속)", margin, 53, 16);
        top = 82;
      }
      drawChart(page, font, metric, report.totalMinutes, top);
      top += chartHeight;
    }
    write(page, font, "공백과 — 표시는 수집되지 않은 데이터를 뜻합니다.", margin, top, 9, muted);
  }
}

export async function createComparisonPdf(report: ComparisonReport, fontBytes: Uint8Array) {
  const pdf = await PDFDocument.create();
  pdf.registerFontkit(fontkit);
  // Keep the full font and avoid glyph substitutions that PDF readers cannot map back to text.
  const font = await pdf.embedFont(fontBytes, { features: { locl: false, calt: false, liga: false, clig: false } });
  pdf.setTitle("Operational Data Map - 배포 전후 비교 리포트");
  pdf.setLanguage(koreanLocale);
  drawSummary(pdf, report, font);
  drawDetails(pdf, report, font);

  const pages = pdf.getPages();
  pages.forEach((page, index) => {
    line(page, margin, pageWidth - margin, pageHeight - 47, grid);
    const label = `${index + 1} / ${pages.length}`;
    write(page, font, label, pageWidth - margin - font.widthOfTextAtSize(label, 9), pageHeight - 40, 9, muted);
    if (report.demo) write(page, font, "예시 데이터", margin, pageHeight - 40, 9, muted);
  });
  return pdf.save();
}
