export { KpiCard, type KpiCardProps, KpiGrid, type KpiGridProps } from "./KpiCard.tsx";
export {
  bandAnchorRect,
  barPath,
  type ColumnBand,
  clamp,
  clamp01,
  columnBandLayout,
  commonShares,
  type FillEdge,
  hitIndexAtX,
  insideShare,
  type LabelPlacement,
  linearScale,
  type MathRect,
  type MeterSegmentInput,
  monotonePath,
  type NiceScale,
  niceScale,
  pointAnchorRect,
  positiveBarHeights,
  pt,
  type ResolvedMeterSegment,
  resolveMeterSegments,
  type ScrubResult,
  type StackedColumnAlloc,
  scrubIndex,
  semanticKeys,
  seriesPeak,
  share,
  spreadLabels,
  stackedColumnHeights,
  type ThresholdLine,
  type ThresholdLineOptions,
  type ThresholdMark,
  thresholdLines,
  thresholdMarks,
  toggleLegendSeries,
  unionShares,
} from "./math.ts";
export {
  SeriesLegend,
  type SeriesLegendItem,
  type SeriesLegendProps,
  SeriesSwatch,
  type SeriesSwatchProps,
} from "./SeriesLegend.tsx";
export {
  type SparkBarBucket,
  type SparkBarSegment,
  SparkBars,
  type SparkBarsProps,
  type SparkBarTick,
} from "./SparkBars.tsx";
export { StackedBar, type StackedBarProps, type StackedBarSegment } from "./StackedBar.tsx";
export type { FillPattern, PatternTone } from "./svg.ts";
export { type UseChartScrubOptions, type UseChartScrubResult, useChartScrub } from "./useChartScrub.ts";
export { useElementWidth } from "./useElementWidth.ts";
export {
  type MeterFill,
  MeterGroup,
  type MeterGroupProps,
  type MeterMark,
  MeterRow,
  type MeterRowProps,
  type MeterZone,
  ZonedMeter,
  type ZonedMeterProps,
} from "./ZonedMeter.tsx";
