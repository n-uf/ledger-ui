import { Segmented, Select } from "@n-uf/ledger-ui/controls";
import { type LookId, useLook } from "@n-uf/ledger-ui/foundations";
import { type MouseEvent, type ReactElement, type ReactNode, Suspense, useEffect, useRef, useState } from "react";
import {
  explorationPath,
  LIBRARY_EXPLORATIONS,
  LIBRARY_LAYERS,
  LIBRARY_SKILL,
  type LibraryLayer,
  type LibraryPart,
  type LibraryRoute,
  libraryPath,
  libraryRouteOf,
  SKILL_PATH,
} from "./catalogue.ts";
import { lookStore, navigate, usePath } from "./lab.ts";
import { LibrarySearch } from "./Search.tsx";
import { EXPLORATION_SPECIMENS, SKILL_SPECIMEN, SPECIMENS } from "./specimens/index.ts";
import { PropTable } from "./ui.tsx";

/**
 * One click between Light and Dim. Both icons are always drawn, stacked, and cross-fade, so the button never changes
 * size; its name says what a click does.
 */
function ThemeToggle(): ReactElement {
  const { theme, setTheme } = useLook(lookStore);
  const dim = theme === "dark";
  const label = dim ? "Switch to Light" : "Switch to Dim";
  return (
    <button
      type="button"
      className="lu-btn lab-theme-btn"
      aria-pressed={dim}
      aria-label={label}
      title={label}
      data-theme-state={dim ? "dark" : "light"}
      onClick={() => setTheme(dim ? "light" : "dark")}
    >
      <svg className="lab-theme-icon" data-icon="moon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <path
          d="M13.25 9.6A5.5 5.5 0 0 1 6.4 2.75a5.5 5.5 0 1 0 6.85 6.85Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
      </svg>
      <svg className="lab-theme-icon" data-icon="sun" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <circle cx="8" cy="8" r="2.9" fill="none" stroke="currentColor" strokeWidth="1.4" />
        <path
          d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.13 1.13M11.47 11.47l1.13 1.13M3.4 12.6l1.13-1.13M11.47 4.53l1.13-1.13"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinecap="round"
        />
      </svg>
    </button>
  );
}

const COMPACT_LOOK_BAR = "(max-width: 960px)";

/**
 * The look, straight from the top bar. A wide bar shows all five looks as one strip, one click each; a narrow bar
 * folds them into a select with a reserved width (two clicks), so no look moves its neighbours. Only one of the two is
 * mounted at a time.
 */
function LookPicker(): ReactElement {
  const { look, setLook, looks } = useLook(lookStore);
  const [compactBar, setCompactBar] = useState(() => matchMedia(COMPACT_LOOK_BAR).matches);
  useEffect(() => {
    const media = matchMedia(COMPACT_LOOK_BAR);
    const onChange = (): void => setCompactBar(media.matches);
    onChange();
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
  const options = looks.map((meta) => ({ value: meta.id, label: meta.label }));
  return compactBar ? (
    <Select<LookId>
      aria-label="Look"
      size="sm"
      stableWidth
      align="left"
      className="lab-look-picker lab-look-select"
      value={look}
      options={options}
      onChange={setLook}
    />
  ) : (
    <Segmented<LookId>
      aria-label="Look"
      size="sm"
      className="lab-look-picker lab-look-seg"
      value={look}
      options={options}
      onChange={setLook}
    />
  );
}

function Link(props: { href: string; className?: string; children: ReactNode; current?: boolean }): ReactElement {
  const onClick = (event: MouseEvent<HTMLAnchorElement>): void => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    navigate(props.href);
  };
  return (
    <a
      href={props.href}
      className={props.className}
      aria-current={props.current ? "page" : undefined}
      onClick={onClick}
    >
      {props.children}
    </a>
  );
}

function groupRuns(parts: readonly LibraryPart[]): { group: string | undefined; parts: LibraryPart[] }[] {
  const runs: { group: string | undefined; parts: LibraryPart[] }[] = [];
  for (const part of parts) {
    const last = runs[runs.length - 1];
    if (last && last.group === part.group) last.parts.push(part);
    else runs.push({ group: part.group, parts: [part] });
  }
  return runs;
}

function Nav(props: { path: string }): ReactElement {
  return (
    <nav className="lab-nav" aria-label="Library">
      <Link href="/library" className="lab-nav-home" current={props.path === "/" || props.path === "/library"}>
        Overview
      </Link>
      <Link href={SKILL_PATH} className="lab-nav-home lab-nav-skill" current={props.path === SKILL_PATH}>
        {LIBRARY_SKILL.title}
      </Link>
      {LIBRARY_LAYERS.map((layer) => (
        <div key={layer.id} className="lab-nav-layer">
          <Link
            href={libraryPath(layer.id)}
            className="lab-nav-layer-title"
            current={props.path === libraryPath(layer.id)}
          >
            {layer.title}
            {layer.parts.length === 0 ? <span className="lab-nav-later">Later</span> : null}
          </Link>
          {groupRuns(layer.parts).map((run) => (
            <div key={`${layer.id}/${run.group ?? ""}/${run.parts[0]?.id}`} className="lab-nav-run">
              {run.group ? <span className="lab-nav-group">{run.group}</span> : null}
              {run.parts.map((part) => {
                const href = libraryPath(layer.id, part.id);
                return (
                  <Link key={part.id} href={href} className="lab-nav-item" current={props.path === href}>
                    {part.title}
                  </Link>
                );
              })}
            </div>
          ))}
        </div>
      ))}
      <div className="lab-nav-layer">
        <span className="lab-nav-layer-title lab-nav-static">Explorations</span>
        <div className="lab-nav-run">
          {LIBRARY_EXPLORATIONS.map((entry) => {
            const href = explorationPath(entry.id);
            return (
              <Link key={entry.id} href={href} className="lab-nav-item" current={props.path === href}>
                {entry.title}
              </Link>
            );
          })}
        </div>
      </div>
    </nav>
  );
}

function Crumbs(props: { items: readonly { label: string; href?: string }[] }): ReactElement {
  return (
    <div className="lab-crumbs">
      {props.items.map((item, i) => (
        <span key={item.label} className="lab-crumb">
          {i > 0 ? (
            <span className="lab-crumb-sep" aria-hidden="true">
              /
            </span>
          ) : null}
          {item.href ? <Link href={item.href}>{item.label}</Link> : <span>{item.label}</span>}
        </span>
      ))}
    </div>
  );
}

function Home(): ReactElement {
  return (
    <article className="lab-page">
      <header className="lab-page-head">
        <span className="lu-lbl">@n-uf/ledger-ui</span>
        <h1>Library</h1>
        <p className="lab-lede">
          Foundations and controls for dense ledger and console apps: five looks, Light and Dim, two profiles, and
          controls that never move their neighbours. Every page below is live and follows the top bar.
        </p>
      </header>
      <div className="lab-cards">
        <section className="lu-panel lab-card lab-card-skill" data-layer="skill">
          <div className="lu-panel-head">
            <Link href={SKILL_PATH} className="lab-card-title">
              {LIBRARY_SKILL.title}
            </Link>
            <span className="lu-chip">SKILL.md</span>
          </div>
          <div className="lab-card-body">
            <p className="lab-muted">{LIBRARY_SKILL.lede}</p>
            <div className="lab-card-links">
              <Link href={SKILL_PATH} className="lab-pill">
                Read the skill
              </Link>
            </div>
          </div>
        </section>
        {LIBRARY_LAYERS.map((layer) => (
          <section key={layer.id} className="lu-panel lab-card" data-layer={layer.id}>
            <div className="lu-panel-head">
              <Link href={libraryPath(layer.id)} className="lab-card-title">
                {layer.title}
              </Link>
              <span className="lu-chip">{layer.parts.length || "Later"}</span>
            </div>
            <div className="lab-card-body">
              <p className="lab-muted">{layer.lede}</p>
              {layer.parts.length > 0 ? (
                <div className="lab-card-links">
                  {layer.parts.map((part) => (
                    <Link key={part.id} href={libraryPath(layer.id, part.id)} className="lab-pill">
                      {part.title}
                    </Link>
                  ))}
                </div>
              ) : null}
            </div>
          </section>
        ))}
        <section className="lu-panel lab-card" data-layer="explorations">
          <div className="lu-panel-head">
            <span className="lab-card-title">Explorations</span>
            <span className="lu-chip">{LIBRARY_EXPLORATIONS.length}</span>
          </div>
          <div className="lab-card-body">
            <p className="lab-muted">Side-by-side audits behind the decisions; not parts of the kit.</p>
            <div className="lab-card-links">
              {LIBRARY_EXPLORATIONS.map((entry) => (
                <Link key={entry.id} href={explorationPath(entry.id)} className="lab-pill">
                  {entry.title}
                </Link>
              ))}
            </div>
          </div>
        </section>
      </div>
    </article>
  );
}

function LayerPage(props: { layer: LibraryLayer }): ReactElement {
  const { layer } = props;
  return (
    <article className="lab-page">
      <Crumbs items={[{ label: "Library", href: "/library" }, { label: layer.title }]} />
      <header className="lab-page-head">
        <h1>{layer.title}</h1>
        <p className="lab-lede">{layer.lede}</p>
      </header>
      {layer.parts.length === 0 ? (
        <p className="lab-empty lu-panel">Nothing here yet: this layer arrives in a later phase.</p>
      ) : (
        <div className="lab-cards">
          {layer.parts.map((part) => (
            <section key={part.id} className="lu-panel lab-card">
              <div className="lu-panel-head">
                <Link href={libraryPath(layer.id, part.id)} className="lab-card-title">
                  {part.title}
                </Link>
                {part.group ? <span className="lu-chip">{part.group}</span> : null}
              </div>
              <p className="lab-card-body lab-muted">{part.lede}</p>
            </section>
          ))}
        </div>
      )}
    </article>
  );
}

function PartPage(props: { layer: LibraryLayer; part: LibraryPart }): ReactElement {
  const { layer, part } = props;
  const Live = SPECIMENS[`${layer.id}/${part.id}`];
  return (
    <article className="lab-page" data-part={`${layer.id}/${part.id}`}>
      <Crumbs
        items={[
          { label: "Library", href: "/library" },
          { label: layer.title, href: libraryPath(layer.id) },
          ...(part.group ? [{ label: part.group }] : []),
        ]}
      />
      <header className="lab-page-head">
        <h1>{part.title}</h1>
        <p className="lab-lede">{part.lede}</p>
        {part.code ? <code className="lab-code lu-mono">{part.code}</code> : null}
      </header>
      {Live ? (
        <Suspense fallback={<div className="lab-specimen lu-panel lab-loading" aria-busy="true" />}>
          <Live />
        </Suspense>
      ) : null}
      {part.props ? (
        <section className="lab-section">
          <h2>Props</h2>
          <PropTable rows={part.props} />
        </section>
      ) : null}
    </article>
  );
}

function SkillPage(): ReactElement {
  const Live = SKILL_SPECIMEN;
  return (
    <article className="lab-page" data-skill="">
      <Crumbs items={[{ label: "Library", href: "/library" }, { label: LIBRARY_SKILL.title }]} />
      <header className="lab-page-head">
        <h1>{LIBRARY_SKILL.title}</h1>
        <p className="lab-lede">{LIBRARY_SKILL.lede}</p>
        <code className="lab-code lu-mono">skills/ledger-ui/SKILL.md</code>
      </header>
      <Live />
    </article>
  );
}

function ExplorationPage(props: { route: Extract<LibraryRoute, { kind: "exploration" }> }): ReactElement {
  const { exploration } = props.route;
  const Live = EXPLORATION_SPECIMENS[exploration.id];
  return (
    <article className="lab-page" data-exploration={exploration.id}>
      <Crumbs items={[{ label: "Library", href: "/library" }, { label: "Explorations" }]} />
      <header className="lab-page-head">
        <h1>{exploration.title}</h1>
        <p className="lab-lede">{exploration.lede}</p>
      </header>
      {Live ? (
        <Suspense fallback={<div className="lab-specimen lu-panel lab-loading" aria-busy="true" />}>
          <Live />
        </Suspense>
      ) : null}
    </article>
  );
}

function titleOf(route: LibraryRoute): string {
  switch (route.kind) {
    case "home":
      return "Library";
    case "skill":
      return LIBRARY_SKILL.title;
    case "layer":
      return route.layer.title;
    case "part":
      return route.part.title;
    case "exploration":
      return route.exploration.title;
    default:
      return "Not found";
  }
}

const NARROW = "(max-width: 900px)";

export function App(): ReactElement {
  const path = usePath();
  const route = libraryRouteOf(path);
  const [navOpen, setNavOpen] = useState(false);
  const main = useRef<HTMLElement | null>(null);

  const title = titleOf(route);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new path is the trigger, even with the same title
  useEffect(() => {
    setNavOpen(false);
    main.current?.scrollTo({ top: 0 });
    document.title = `${title} · @n-uf/ledger-ui`;
  }, [path, title]);

  useEffect(() => {
    const media = matchMedia(NARROW);
    const onChange = (): void => {
      if (!media.matches) setNavOpen(false);
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (!navOpen) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape" && !event.defaultPrevented) setNavOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navOpen]);

  return (
    <div className="lu-shell lab" data-nav={navOpen ? "open" : "closed"}>
      <header className="lab-top">
        <ThemeToggle />
        <LookPicker />
        <span className="lab-top-spacer" />
        <Link href="/library" className="lab-brand">
          <span className="lab-brand-mark" aria-hidden="true" />
          <span className="lab-brand-name">ledger-ui</span>
          <span className="lu-chip lab-brand-chip">Library</span>
        </Link>
        <LibrarySearch />
        <button
          type="button"
          className="lu-btn lab-nav-toggle"
          data-variant="ghost"
          aria-label={navOpen ? "Close navigation" : "Open navigation"}
          aria-expanded={navOpen}
          aria-controls="lab-nav"
          onClick={() => setNavOpen(!navOpen)}
        >
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
      </header>
      <div className="lu-shell-body lab-body">
        <main ref={main} className="lab-main">
          {route.kind === "home" ? <Home /> : null}
          {route.kind === "skill" ? <SkillPage key={path} /> : null}
          {route.kind === "layer" ? <LayerPage layer={route.layer} /> : null}
          {route.kind === "part" ? <PartPage key={path} layer={route.layer} part={route.part} /> : null}
          {route.kind === "exploration" ? <ExplorationPage key={path} route={route} /> : null}
          {route.kind === "missing" ? (
            <article className="lab-page">
              <header className="lab-page-head">
                <h1>Not found</h1>
                <p className="lab-lede">
                  Nothing lives at <code className="lu-mono">{route.path}</code>.{" "}
                  <Link href="/library">Back to the library</Link>.
                </p>
              </header>
            </article>
          ) : null}
        </main>
        <button
          type="button"
          className="lab-scrim"
          aria-label="Close navigation"
          tabIndex={navOpen ? 0 : -1}
          onClick={() => setNavOpen(false)}
        />
        <div id="lab-nav" className="lab-nav-wrap">
          <Nav path={path} />
        </div>
      </div>
    </div>
  );
}
