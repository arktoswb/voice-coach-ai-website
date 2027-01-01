// The themes tool: every value of configs/content/themes.json in an editor, drawn at
// once in the real app and in a specimen of every variable a theme makes. The edited
// file is copied or downloaded, to replace configs/content/themes.json by hand.

import { useState, type ReactNode } from "react";
import { config, THEME_SLOTS, type Theme, type ThemeSlot } from "../../src/core/config";
import { text } from "../../src/core/text";
import { Dialog } from "../../src/shell/Dialog";
import { Button, IconButton } from "../../src/shell/Button";
import { CloseIcon, MenuIcon } from "../../src/shell/icons";
import { themeVariables } from "../../src/theme/themeCss";
import { bundledThemes, checkDraft, copyThemes, draftJson, parseAlphas, parseColorRef, type Draft } from "./draft";
import { PreviewApp, usePreviewApp } from "./PreviewApp";

type Width = keyof (typeof config)["web_tools/replay.json"]["frames"];

interface Edit {
  draft: Draft;
  /** The last valid draft and its stylesheet, which the previews draw. */
  shown: { themes: Draft; css: string };
  errors: string | null;
}

function editOf(draft: Draft, previous?: Edit["shown"]): Edit {
  const checked = checkDraft(draft);
  return checked.ok
    ? { draft, shown: { themes: checked.themes, css: checked.css }, errors: null }
    : { draft, shown: previous ?? { themes: bundledThemes, css: "" }, errors: checked.errors };
}

export function ThemesPage() {
  const [edit, setEdit] = useState<Edit>(() => editOf(copyThemes(bundledThemes)));
  // Bumped on reset, so fields that keep their own text start again from the file.
  const [generation, setGeneration] = useState(0);
  const [themeId, setThemeId] = useState(bundledThemes.default);
  const [copied, setCopied] = useState(false);
  const { draft, shown } = edit;

  const edited = draftJson(draft) !== draftJson(bundledThemes);
  const update = (change: (next: Draft) => void) => {
    setCopied(false);
    setEdit((previous) => {
      const next = structuredClone(previous.draft);
      change(next);
      return editOf(next, previous.shown);
    });
  };
  const updateTheme = (change: (theme: Theme) => void) =>
    update((next) => change(next.themes.find((t) => t.id === themeId)!));

  const copy = async () => {
    await navigator.clipboard.writeText(draftJson(draft));
    setCopied(true);
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([draftJson(draft)], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "themes.json";
    link.click();
    URL.revokeObjectURL(url);
  };
  const reset = () => {
    setEdit(editOf(copyThemes(bundledThemes)));
    setGeneration((g) => g + 1);
    setCopied(false);
  };

  const theme = draft.themes.find((t) => t.id === themeId)!;
  const shownTheme = shown.themes.themes.find((t) => t.id === themeId) ?? shown.themes.themes[0];

  return (
    <div className="themes-tool">
      <style>{shown.css}</style>
      <header className="themes-bar">
        <a className="tools-back" href="../">
          {text("web_tools.back")}
        </a>
        <h1 className="themes-title">{text("web_tools.themes.title")}</h1>
        <div className="themes-tabs" role="tablist" aria-label={text("themes_tool.theme")}>
          {draft.themes.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={t.id === themeId}
              className={`themes-tab${t.id === themeId ? " themes-tab--current" : ""}`}
              onClick={() => setThemeId(t.id)}
            >
              {t.name}
            </button>
          ))}
        </div>
        {edited && <span className="themes-edited">{text("themes_tool.edited")}</span>}
        <div className="themes-actions">
          <button type="button" className="tool-btn" onClick={() => void copy()}>
            {text("themes_tool.copy")}
          </button>
          <button type="button" className="tool-btn" onClick={download}>
            {text("themes_tool.download")}
          </button>
          <button type="button" className="tool-btn" onClick={reset} disabled={!edited}>
            {text("themes_tool.reset")}
          </button>
        </div>
      </header>
      {copied && <p className="themes-note">{text("themes_tool.copied")}</p>}
      {edit.errors && <p className="themes-error">{text("themes_tool.invalid", { errors: edit.errors })}</p>}
      <div className="themes-main">
        <Editor
          key={`${generation}-${themeId}`}
          draft={draft}
          theme={theme}
          updateTheme={updateTheme}
          update={update}
        />
        <div className="themes-previews">
          <AppPreview themeId={themeId} onPickTheme={setThemeId} />
          <Specimen theme={shownTheme} themes={shown.themes} />
          <AllThemes themes={shown.themes} current={themeId} onPick={setThemeId} />
        </div>
      </div>
    </div>
  );
}

// The editor.

function Editor({
  draft,
  theme,
  updateTheme,
  update,
}: {
  draft: Draft;
  theme: Theme;
  updateTheme: (change: (theme: Theme) => void) => void;
  update: (change: (next: Draft) => void) => void;
}) {
  const fonts = Object.keys(config["content/fonts.json"].fonts);
  const card = theme.action_card;
  return (
    <aside className="themes-editor">
      <Section title={`${theme.name}: ${text("themes_tool.colors")}`}>
        {THEME_SLOTS.map((slot) => (
          <HexField
            key={slot}
            label={slot}
            hint={draft.slots[slot]}
            value={theme.colors[slot]}
            onChange={(value) => updateTheme((t) => (t.colors[slot] = value))}
          />
        ))}
      </Section>
      <Section title={text("themes_tool.font")}>
        <Field label="font">
          <select value={theme.font} onChange={(e) => updateTheme((t) => (t.font = e.target.value))}>
            {fonts.map((font) => (
              <option key={font}>{font}</option>
            ))}
          </select>
        </Field>
      </Section>
      <Section title={text("themes_tool.font_sizes")}>
        {(["small", "body", "title"] as const).map((size) => (
          <NumberField
            key={size}
            label={size}
            value={theme.font_sizes[size]}
            onChange={(value) => updateTheme((t) => (t.font_sizes[size] = value))}
          />
        ))}
      </Section>
      <Section title={text("themes_tool.shape")}>
        {(
          ["control_radius", "round_radius_percent", "panel_radius", "control_padding_y", "control_padding_x"] as const
        ).map((key) => (
          <NumberField
            key={key}
            label={key}
            value={theme.shape[key]}
            onChange={(value) => updateTheme((t) => (t.shape[key] = value))}
          />
        ))}
      </Section>
      <Section title={text("themes_tool.lines")} hint={text("themes_tool.lines_hint")}>
        {(["border", "selection"] as const).map((key) => (
          <TextField
            key={key}
            label={key}
            value={theme[key] ?? ""}
            onChange={(raw) =>
              updateTheme((t) => {
                const value = parseColorRef(raw);
                if (value === null) delete t[key];
                else t[key] = value;
              })
            }
          />
        ))}
      </Section>
      <Section title={text("themes_tool.action_card")} hint={text("themes_tool.color_ref_hint")}>
        <NumberField
          label="radius"
          value={card.radius}
          onChange={(value) => updateTheme((t) => (t.action_card.radius = value))}
        />
        <NumberField
          label="tile_radius"
          value={card.tile_radius}
          onChange={(value) => updateTheme((t) => (t.action_card.tile_radius = value))}
        />
        {(["border", "fill", "frame_color"] as const).map((key) => (
          <TextField
            key={key}
            label={key}
            value={card[key] ?? ""}
            onChange={(raw) =>
              updateTheme((t) => {
                const value = parseColorRef(raw);
                if (key === "frame_color" && value === null) delete t.action_card.frame_color;
                else t.action_card[key] = value;
              })
            }
          />
        ))}
        <Field label="frame">
          <select
            value={card.frame}
            onChange={(e) =>
              updateTheme((t) => (t.action_card.frame = e.target.value as Theme["action_card"]["frame"]))
            }
          >
            <option>none</option>
            <option>corner_brackets</option>
          </select>
        </Field>
      </Section>

      <h2 className="themes-shared">{text("themes_tool.shared")}</h2>
      <Section title={text("themes_tool.alphas")} hint={text("themes_tool.alphas_hint")}>
        {THEME_SLOTS.filter((slot) => draft.alphas[slot]).map((slot) => (
          <TextField
            key={slot}
            label={slot}
            value={draft.alphas[slot]!.join(", ")}
            onChange={(raw) => update((next) => (next.alphas[slot as ThemeSlot] = parseAlphas(raw)))}
          />
        ))}
      </Section>
      <Section title={text("themes_tool.icon_alphas")}>
        {Object.entries(draft.icon_alphas).map(([name, value]) => (
          <NumberField
            key={name}
            label={name}
            value={value}
            onChange={(next) => update((d) => (d.icon_alphas[name] = next))}
          />
        ))}
      </Section>
      <Section title={text("themes_tool.error")} hint={draft.error.description}>
        <HexField
          label="color"
          value={draft.error.color}
          onChange={(value) => update((d) => (d.error.color = value))}
        />
        <NumberField
          label="bg_alpha"
          value={draft.error.bg_alpha}
          onChange={(value) => update((d) => (d.error.bg_alpha = value))}
        />
        <NumberField
          label="border_alpha"
          value={draft.error.border_alpha}
          onChange={(value) => update((d) => (d.error.border_alpha = value))}
        />
      </Section>
    </aside>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="themes-section">
      <h2>{title}</h2>
      {hint && <p className="themes-hint">{hint}</p>}
      {children}
    </section>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="themes-field" title={hint}>
      <span className="themes-label">{label}</span>
      {children}
    </label>
  );
}

/** Text that keeps what is typed, even while it is not yet valid, such as "60, ". */
function TextField({ label, value, onChange }: { label: string; value: string; onChange: (raw: string) => void }) {
  const [raw, setRaw] = useState(value);
  return (
    <Field label={label}>
      <input
        type="text"
        value={raw}
        spellCheck={false}
        onChange={(e) => {
          setRaw(e.target.value);
          onChange(e.target.value);
        }}
      />
    </Field>
  );
}

function NumberField({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return (
    <Field label={label}>
      <input
        type="number"
        value={Number.isFinite(value) ? value : ""}
        onChange={(e) => onChange(e.target.value === "" ? NaN : Number(e.target.value))}
      />
    </Field>
  );
}

function HexField({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [raw, setRaw] = useState(value);
  const set = (next: string) => {
    setRaw(next);
    onChange(next);
  };
  return (
    <Field label={label} hint={hint}>
      <span className="themes-hex">
        <input
          type="color"
          value={/^#[0-9a-f]{6}$/i.test(value) ? value : "#000000"}
          onChange={(e) => set(e.target.value)}
        />
        <input type="text" value={raw} spellCheck={false} onChange={(e) => set(e.target.value)} />
      </span>
    </Field>
  );
}

// The previews.

function AppPreview({ themeId, onPickTheme }: { themeId: string; onPickTheme: (id: string) => void }) {
  const { value, actions } = usePreviewApp(themeId, onPickTheme);
  const frames = config["web_tools/replay.json"].frames;
  const [width, setWidth] = useState<Width>("desktop");
  const [dialog, setDialog] = useState(false);
  return (
    <section className="themes-preview">
      <div className="themes-preview-bar">
        <h2>{text("themes_tool.app")}</h2>
        <select value={width} onChange={(e) => setWidth(e.target.value as Width)}>
          {Object.keys(frames).map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
        <button type="button" className="tool-btn" onClick={() => actions.openOverlay("user_menu")}>
          {text("themes_tool.open_menu")}
        </button>
        <button type="button" className="tool-btn" onClick={() => actions.navigate({ screen: "artifact_list" })}>
          {text("themes_tool.open_list")}
        </button>
        <button type="button" className="tool-btn" onClick={() => actions.navigate({ screen: "session_log" })}>
          {text("themes_tool.open_session_log")}
        </button>
        <button
          type="button"
          className="tool-btn"
          onClick={() => actions.navigate({ screen: "settings", theme: themeId })}
        >
          {text("themes_tool.open_picker")}
        </button>
        <button type="button" className="tool-btn" onClick={() => actions.openOverlay("licenses")}>
          {text("themes_tool.open_licenses")}
        </button>
        <button type="button" className="tool-btn" onClick={() => setDialog(true)}>
          {text("themes_tool.open_dialog")}
        </button>
        <button type="button" className="tool-btn" onClick={() => actions.showToast(text("themes_tool.toast_message"))}>
          {text("themes_tool.toast")}
        </button>
        <button
          type="button"
          className="tool-btn"
          onClick={() => actions.showToast(text("themes_tool.error_toast_message"), "error")}
        >
          {text("themes_tool.error_toast")}
        </button>
      </div>
      <div className="themes-app" style={{ width: frames[width].width, height: Math.min(frames[width].height, 720) }}>
        <PreviewApp value={value}>
          {/* The bare dialog pattern, over the app. */}
          <div className={`themes-dialog-layer theme-${themeId}`}>
            <Dialog
              open={dialog}
              title={text("themes_tool.dialog_title")}
              message={text("themes_tool.dialog_message")}
              actions={[
                { label: text("common.cancel"), variant: "cancel", onClick: () => setDialog(false) },
                { label: text("common.ok"), onClick: () => setDialog(false) },
              ]}
              onClose={() => setDialog(false)}
            />
          </div>
        </PreviewApp>
      </div>
    </section>
  );
}

const isColor = (value: string) => /^(#|rgba?\(|transparent$)/.test(value);

/** Every variable the theme makes: each color as a swatch, then the elements built from them. */
function Specimen({ theme, themes }: { theme: Theme; themes: Draft }) {
  const variables = themeVariables(theme, themes, config["content/fonts.json"]);
  const colors = Object.entries(variables).filter(([, value]) => isColor(value));
  const others = Object.entries(variables).filter(([, value]) => !isColor(value));
  return (
    <section className="themes-preview">
      <div className="themes-preview-bar">
        <h2>{text("themes_tool.specimen")}</h2>
      </div>
      <div className={`themes-specimen theme-${theme.id}`}>
        <div className="specimen-swatches">
          {colors.map(([name, value]) => (
            <div key={name} className="specimen-swatch">
              <span className="specimen-chip" style={{ background: `var(${name})` }} />
              <code>{name.replace("--theme-", "")}</code>
              <small>{value}</small>
            </div>
          ))}
        </div>
        <dl className="specimen-values">
          {others.map(([name, value]) => (
            <div key={name}>
              <dt>{name.replace("--theme-", "")}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>

        <div className="specimen-row">
          {(["small", "body", "title"] as const).map((size) => (
            <p key={size} style={{ fontSize: `var(--theme-font-size-${size})` }}>
              {size}: {text("themes_tool.sample_text")}
            </p>
          ))}
        </div>

        <div className="specimen-row">
          {(themes.alphas.text ?? []).map((percent) => (
            <p key={percent} style={{ color: `var(--theme-text-${String(percent).padStart(2, "0")})` }}>
              text {percent}: {text("themes_tool.sample_text")}
            </p>
          ))}
        </div>

        <div className="specimen-row specimen-buttons">
          <Button>primary</Button>
          <Button variant="cancel">cancel</Button>
          <Button variant="danger">danger</Button>
          <IconButton label="menu">
            <MenuIcon />
          </IconButton>
          <IconButton label="close">
            <CloseIcon />
          </IconButton>
        </div>

        <div className="specimen-row specimen-cards">
          <div className="card">
            <p className="card-text">{text("themes_tool.sample_card")}</p>
          </div>
          <div className="card card--error">
            <p className="card-text">{text("themes_tool.sample_error")}</p>
          </div>
          <div className="specimen-highlight-card">
            <div className="specimen-highlight-tile" />
            <p>{text("themes_tool.highlight_card")}</p>
          </div>
        </div>

        <div className="specimen-window">
          <p style={{ color: "var(--theme-window-text)" }}>window_text: {text("themes_tool.sample_text")}</p>
          <p style={{ color: "var(--theme-window-highlight)" }}>window_highlight</p>
          <div className="specimen-window-line" />
        </div>
      </div>
    </section>
  );
}

/** Each theme's color slots side by side, to compare them; a click edits that theme. */
function AllThemes({ themes, current, onPick }: { themes: Draft; current: string; onPick: (id: string) => void }) {
  return (
    <section className="themes-preview">
      <div className="themes-preview-bar">
        <h2>{text("themes_tool.all_themes")}</h2>
      </div>
      <table className="themes-matrix">
        <thead>
          <tr>
            <th />
            {THEME_SLOTS.map((slot) => (
              <th key={slot}>{slot}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {themes.themes.map((theme) => (
            <tr key={theme.id} className={theme.id === current ? "themes-matrix-current" : undefined}>
              <th>
                <button type="button" onClick={() => onPick(theme.id)}>
                  {theme.name}
                </button>
              </th>
              {THEME_SLOTS.map((slot) => (
                <td key={slot} title={theme.colors[slot]}>
                  <span className="specimen-chip" style={{ background: theme.colors[slot] }} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
