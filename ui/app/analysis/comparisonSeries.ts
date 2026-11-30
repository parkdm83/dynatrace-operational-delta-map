import type { Point } from "./types.ts";

export function comparisonLine(points: Point[], x: (minute: number) => number, y: (value: number) => number) {
  const segments: string[] = [];
  const isolated: { x: number; y: number }[] = [];
  points.forEach((point, index) => {
    if (point.value == null) return;
    const before = points[index - 1];
    const after = points[index + 1];
    const connectsBefore = before?.value != null && before.elapsedEndMinutes === point.elapsedMinutes;
    const connectsAfter = after?.value != null && point.elapsedEndMinutes === after.elapsedMinutes;
    const position = { x: x(point.elapsedMinutes), y: y(point.value) };
    segments.push(`${connectsBefore ? "L" : "M"}${position.x.toFixed(2)} ${position.y.toFixed(2)}`);
    if (!connectsBefore && !connectsAfter) isolated.push(position);
  });
  return { path: segments.join(" "), isolated };
}
