import React from "react";
import type { Direction } from "../analysis/types.ts";
import { directionIndicators, directionLabels } from "./labels";

export function DirectionBadge({ direction }: { direction: Direction }) {
  const { tone, symbol } = directionIndicators[direction];
  return (
    <span className={`direction-badge ${tone}`}>
      <span className="direction-symbol" aria-hidden="true">{symbol}</span>
      {directionLabels[direction]}
    </span>
  );
}
