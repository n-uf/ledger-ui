import type { ReactElement, ReactNode, Ref } from "react";
import { ariaOf, type ControlAriaProps, cx } from "../controls/parts.tsx";

export const ENV_BADGE_TONES = ["proto", "preview", "live"] as const;

export type EnvBadgeTone = (typeof ENV_BADGE_TONES)[number];

export interface EnvBadgeProps extends ControlAriaProps {
  /** The fill: magenta for a prototype, orange for a preview or sample data, green for the real thing. */
  tone: EnvBadgeTone;
  /** What it says. Default: the tone's own name. */
  children?: ReactNode;
  title?: string;
  id?: string;
  className?: string;
  ref?: Ref<HTMLSpanElement>;
}

/** The solid pill that says which environment a page shows. The same three colors in every look. */
export function EnvBadge(props: EnvBadgeProps): ReactElement {
  const { tone, children, title, id, className, ref } = props;
  return (
    <span ref={ref} id={id} title={title} className={cx("lu-env-badge", className)} data-tone={tone} {...ariaOf(props)}>
      {children ?? tone.toUpperCase()}
    </span>
  );
}
