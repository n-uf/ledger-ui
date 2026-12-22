import { ENV_BADGE_TONES, EnvBadge, type EnvBadgeTone } from "@n-uf/ledger-ui/chrome";
import { Checkbox, Segmented } from "@n-uf/ledger-ui/controls";
import { useLook } from "@n-uf/ledger-ui/foundations";
import type { ReactElement } from "react";
import { lookStore, useKnobs } from "../lab.ts";
import { Scope, Specimen } from "../ui.tsx";

const COPY: Readonly<Record<EnvBadgeTone, readonly string[]>> = {
  proto: ["Sketch", "Lab 3"],
  preview: ["Fixture", "Demo"],
  live: ["Main", "Production"],
};

/**
 * The badge where an app puts it: at the left of a top bar, on bare paper. An app shows one environment, so its badge
 * never changes width; here it does, and an invisible copy of every badge it can show holds the widest one's room.
 */
function SampleBar(props: { tone: EnvBadgeTone; custom: boolean }): ReactElement {
  return (
    <div className="lab-env-bar">
      <span className="lab-env-slot">
        <EnvBadge tone={props.tone}>{props.custom ? COPY[props.tone][0] : undefined}</EnvBadge>
        <span className="lab-env-room" aria-hidden="true">
          {ENV_BADGE_TONES.flatMap((tone) => [
            <EnvBadge key={tone} tone={tone} />,
            <EnvBadge key={`${tone}-own`} tone={tone}>
              {COPY[tone][0]}
            </EnvBadge>,
          ])}
        </span>
      </span>
      <strong>Ledger</strong>
      <span className="lab-muted">December 2026</span>
    </div>
  );
}

export function EnvBadgeSpecimen(): ReactElement {
  const { profile } = useLook(lookStore);
  const [knobs, setKnobs] = useKnobs("env-badge", { tone: "preview" as EnvBadgeTone, custom: false });
  return (
    <Specimen
      knobs={
        <>
          <span className="lab-knob">
            <span className="lu-lbl" id="env-tone">
              Tone
            </span>
            <Segmented<EnvBadgeTone>
              aria-labelledby="env-tone"
              size="sm"
              value={knobs.tone}
              options={ENV_BADGE_TONES.map((tone) => ({
                value: tone,
                label: `${tone[0]?.toUpperCase()}${tone.slice(1)}`,
              }))}
              onChange={(tone) => setKnobs({ tone })}
            />
          </span>
          <Checkbox label="Own copy" checked={knobs.custom} onChange={(custom) => setKnobs({ custom })} />
        </>
      }
    >
      <div className="lab-env" data-specimen="env-badge">
        <SampleBar tone={knobs.tone} custom={knobs.custom} />
        <div className="lab-demo-grid">
          <div className="lab-demo">
            <span className="lu-lbl">Default copy</span>
            <div className="lab-row" data-env-default="">
              {ENV_BADGE_TONES.map((tone) => (
                <EnvBadge key={tone} tone={tone} />
              ))}
            </div>
          </div>
          <div className="lab-demo">
            <span className="lu-lbl">Own copy</span>
            <div className="lab-row" data-env-custom="">
              {ENV_BADGE_TONES.flatMap((tone) =>
                COPY[tone].map((copy) => (
                  <EnvBadge key={copy} tone={tone} title={`${copy} environment`}>
                    {copy}
                  </EnvBadge>
                )),
              )}
            </div>
          </div>
        </div>
        <div className="lab-demo">
          <span className="lu-lbl">Every look, Light and Dim</span>
          <div className="lab-env-scopes">
            {lookStore.looks.flatMap((look) =>
              lookStore.themes.map((theme) => (
                <Scope
                  key={`${look.id}/${theme.id}`}
                  look={look.id}
                  theme={theme.id}
                  profile={profile}
                  className="lab-env-scope"
                >
                  <span className="lab-muted">
                    {look.label}, {theme.label}
                  </span>
                  <span className="lab-env-set">
                    {ENV_BADGE_TONES.map((tone) => (
                      <EnvBadge key={tone} tone={tone} />
                    ))}
                  </span>
                </Scope>
              )),
            )}
          </div>
        </div>
      </div>
    </Specimen>
  );
}
