import { type ComponentType, lazy } from "react";
import { DataTableSpecimen } from "./blocks.tsx";
import { ChartsExploration } from "./charts.tsx";
import { EnvBadgeSpecimen } from "./chrome.tsx";
import { ColumnWidthsSpecimen } from "./column-widths.tsx";
import {
  CheckboxSpecimen,
  DateInputSpecimen,
  LookMenuSpecimen,
  MonthInputSpecimen,
  PopupSpecimen,
  SegmentedSpecimen,
  SelectSpecimen,
} from "./controls.tsx";
import { CopyButtonSpecimen } from "./copy.tsx";
import { DarkRedContrast, ToolbarStability } from "./explorations.tsx";
import { LookProfiles, SurfacesShell, TokensMatrix, Typography } from "./foundations.tsx";
import { DrawerSpecimen, ModalSpecimen, PopoverSpecimen } from "./overlays.tsx";
import {
  KpiGridSpecimen,
  SeriesLegendSpecimen,
  SparkBarsSpecimen,
  StackedBarSpecimen,
  ZonedMeterSpecimen,
} from "./patterns.tsx";
import { SkillSpecimen } from "./skill.tsx";
import { TooltipSpecimen } from "./tooltip.tsx";

/** The live specimen of the agent skill page (/library/skill), which is not a catalogue part. */
export const SKILL_SPECIMEN: ComponentType = SkillSpecimen;

// The tiling pages bring @n-uf/hypr-tiling: their own chunks, loaded when the page opens.
const TilingDashboard = lazy(() => import("./tiling.tsx").then((module) => ({ default: module.TilingDashboard })));
const TilingChromeSpecimen = lazy(() =>
  import("./tiling-chrome.tsx").then((module) => ({ default: module.TilingChromeSpecimen })),
);

/** One live specimen per catalogue part, keyed `<layer>/<part>`. The catalogue test holds the two in bijection. */
export const SPECIMENS: Readonly<Record<string, ComponentType>> = {
  "foundations/tokens-matrix": TokensMatrix,
  "foundations/look-profiles": LookProfiles,
  "foundations/surfaces-shell": SurfacesShell,
  "foundations/typography": Typography,
  "controls/popup": PopupSpecimen,
  "controls/tooltip": TooltipSpecimen,
  "controls/popover": PopoverSpecimen,
  "controls/modal": ModalSpecimen,
  "controls/drawer": DrawerSpecimen,
  "controls/copy-button": CopyButtonSpecimen,
  "controls/checkbox": CheckboxSpecimen,
  "controls/segmented": SegmentedSpecimen,
  "controls/select": SelectSpecimen,
  "controls/date-input": DateInputSpecimen,
  "controls/month-input": MonthInputSpecimen,
  "controls/look-menu": LookMenuSpecimen,
  "chrome/env-badge": EnvBadgeSpecimen,
  "chrome/tiling-chrome": TilingChromeSpecimen,
  "blocks/data-table": DataTableSpecimen,
  "blocks/column-widths": ColumnWidthsSpecimen,
  "patterns/stacked-bar": StackedBarSpecimen,
  "patterns/zoned-meter": ZonedMeterSpecimen,
  "patterns/kpi-grid": KpiGridSpecimen,
  "patterns/spark-bars": SparkBarsSpecimen,
  "patterns/series-legend": SeriesLegendSpecimen,
};

export const EXPLORATION_SPECIMENS: Readonly<Record<string, ComponentType>> = {
  "dark-red-contrast": DarkRedContrast,
  "toolbar-stability": ToolbarStability,
  charts: ChartsExploration,
  "tiling-dashboard": TilingDashboard,
};
