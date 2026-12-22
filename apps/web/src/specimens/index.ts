import { type ComponentType, lazy } from "react";
import { ChartsExploration } from "./charts.tsx";
import {
  CheckboxSpecimen,
  DateInputSpecimen,
  LookMenuSpecimen,
  MonthInputSpecimen,
  PopupSpecimen,
  SegmentedSpecimen,
  SelectSpecimen,
} from "./controls.tsx";
import { DarkRedContrast, ToolbarStability, VendorMarkSilhouettes } from "./explorations.tsx";
import { LookProfiles, SurfacesShell, TokensMatrix, Typography, VendorMarks } from "./foundations.tsx";
import { SkillSpecimen } from "./skill.tsx";

/** The live specimen of the agent skill page (/library/skill), which is not a catalogue part. */
export const SKILL_SPECIMEN: ComponentType = SkillSpecimen;

// The tiling dashboard brings @n-uf/hypr-tiling: its own chunk, loaded when the page opens.
const TilingDashboard = lazy(() => import("./tiling.tsx").then((module) => ({ default: module.TilingDashboard })));

/** One live specimen per catalogue part, keyed `<layer>/<part>`. The catalogue test holds the two in bijection. */
export const SPECIMENS: Readonly<Record<string, ComponentType>> = {
  "foundations/tokens-matrix": TokensMatrix,
  "foundations/look-profiles": LookProfiles,
  "foundations/surfaces-shell": SurfacesShell,
  "foundations/typography": Typography,
  "foundations/vendor-marks": VendorMarks,
  "controls/popup": PopupSpecimen,
  "controls/checkbox": CheckboxSpecimen,
  "controls/segmented": SegmentedSpecimen,
  "controls/select": SelectSpecimen,
  "controls/date-input": DateInputSpecimen,
  "controls/month-input": MonthInputSpecimen,
  "controls/look-menu": LookMenuSpecimen,
};

export const EXPLORATION_SPECIMENS: Readonly<Record<string, ComponentType>> = {
  "dark-red-contrast": DarkRedContrast,
  "vendor-mark-silhouettes": VendorMarkSilhouettes,
  "toolbar-stability": ToolbarStability,
  charts: ChartsExploration,
  "tiling-dashboard": TilingDashboard,
};
