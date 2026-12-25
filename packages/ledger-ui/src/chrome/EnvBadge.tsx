import type { HTMLAttributes, ReactElement, ReactNode, Ref } from "react";
import { cx } from "../controls/parts.tsx";

export const ENV_BADGE_TONES = ["proto", "preview", "live"] as const;

export type EnvBadgeTone = (typeof ENV_BADGE_TONES)[number];

/** Any other span attribute or handler goes on the pill, so a `Tooltip` can take it as its child. */
export interface EnvBadgeProps extends HTMLAttributes<HTMLSpanElement> {
  /** The fill: magenta for a prototype, orange for a preview or sample data, green for the real thing. */
  tone: EnvBadgeTone;
  /** What it says. Default: the tone's own name. */
  children?: ReactNode;
  ref?: Ref<HTMLSpanElement>;
}

/** The solid pill that says which environment a page shows. The same three colors in every look. */
export function EnvBadge(props: EnvBadgeProps): ReactElement {
  const { tone, children, className, ref, ...rest } = props;
  return (
    <span {...rest} ref={ref} className={cx("lu-env-badge", className)} data-tone={tone}>
      {children ?? tone.toUpperCase()}
    </span>
  );
}
