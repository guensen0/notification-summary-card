/**
 * notification-summary-card
 *
 * Fasst beliebig viele "Meldungen" in Gruppen zusammen. Wenige Meldungen werden
 * als Liste gezeigt, viele als kompakte Zeile mit einem Chip pro Gruppe (Badge =
 * Anzahl). Ein Klick oeffnet einen Dialog mit den Meldungen - gesamt oder je
 * Gruppe.
 *
 * Bewusst ohne Build-Schritt und ohne Abhaengigkeiten: reine Web Components auf
 * Basis von HTMLElement. Benutzt aus Home Assistant nur <ha-card>, <ha-icon>,
 * <ha-dialog> und im Editor <ha-form> / <ha-expansion-panel>.
 *
 * Ablage: /config/www/notification-summary-card.js
 * Ressource: /local/notification-summary-card.js  (Typ: JavaScript-Modul)
 */

const VERSION = "0.1.26";
const CARD_TYPE = "notification-summary-card";
const EDITOR_TAG = "notification-summary-card-editor";

/* --------------------------------------------------------------------------
 * Konstanten
 * ----------------------------------------------------------------------- */

// Zustaende, die als "kein Wert" gelten
const NO_VALUE = ["unknown", "unavailable", "none", ""];

// Farbnamen -> CSS. Unbekannte Werte werden unveraendert als CSS-Farbe benutzt,
// '#ff9800' oder 'var(--my-color)' funktionieren also auch.
const PALETTE = {
  red: "var(--red-color, #f44336)",
  pink: "var(--pink-color, #e91e63)",
  purple: "var(--purple-color, #9c27b0)",
  indigo: "var(--indigo-color, #3f51b5)",
  blue: "var(--blue-color, #2196f3)",
  "light-blue": "var(--light-blue-color, #03a9f4)",
  cyan: "var(--cyan-color, #00bcd4)",
  teal: "var(--teal-color, #009688)",
  green: "var(--green-color, #4caf50)",
  "light-green": "var(--light-green-color, #8bc34a)",
  lime: "var(--lime-color, #cddc39)",
  yellow: "var(--yellow-color, #ffeb3b)",
  amber: "var(--amber-color, #ffc107)",
  orange: "var(--orange-color, #ff9800)",
  "deep-orange": "var(--deep-orange-color, #ff5722)",
  brown: "var(--brown-color, #795548)",
  grey: "var(--grey-color, #9e9e9e)",
  "blue-grey": "var(--blue-grey-color, #607d8b)",
};

const CONDITION_TYPES = [
  { value: "state", label: "Zustand ist" },
  { value: "not_state", label: "Zustand ist nicht" },
  { value: "below", label: "Zahl kleiner als" },
  { value: "above", label: "Zahl groesser als" },
  { value: "has_value", label: "hat ueberhaupt einen Wert" },
  { value: "template", label: "Template ergibt true" },
];

const DEFAULTS = {
  primary: "{count} Meldungen",
  secondary: "Anklicken um Details zu sehen",
  icon: "mdi:note-multiple",
  compact_above: 2,
  badge_from: 2,
  columns: 2,
  dialog_title: "Meldungen",
  dialog_theme: "auto",
  hide_when_empty: true,
  multiline_secondary: true,
};

/* --------------------------------------------------------------------------
 * Startkonfiguration fuer "Karte hinzufuegen"
 *
 * Wird von build_nsc_config.py aus card.yaml erzeugt und ersetzt - der Block
 * zwischen den Markierungen darf von Hand geaendert, aber nicht umbenannt
 * werden. Fuer das allgemeine Beispiel stattdessen 'null' eintragen.
 * ----------------------------------------------------------------------- */

// STUB_CONFIG:BEGIN
// Startkonfiguration fuer 'Karte hinzufuegen'. null = allgemeines
// Beispiel mit einer Gruppe. Siehe examples/beispiel.yaml.
const STUB_CONFIG = null;
// STUB_CONFIG:END

/* --------------------------------------------------------------------------
 * Reine Logik - ohne DOM, damit test/test.html sie pruefen kann
 * ----------------------------------------------------------------------- */

function stateOf(hass, entityId) {
  const st = hass && hass.states ? hass.states[entityId] : undefined;
  return st ? st.state : undefined;
}

function isTemplate(value) {
  return typeof value === "string" && (value.includes("{{") || value.includes("{%"));
}

/** Stabiler Schluessel fuer eine Template-Zeichenkette. */
function templateKey(template) {
  return `t${hashString(String(template))}`;
}

function hashString(str) {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

function toNumber(value) {
  if (value === undefined || value === null || value === "") return NaN;
  const n = Number(value);
  return Number.isFinite(n) ? n : NaN;
}

/** Eine einzelne Bedingung auswerten. templates: {key: gerendeter Wert}. */
function evalCondition(cond, hass, templates) {
  if (!cond) return false;
  const type = cond.type || "state";

  if (type === "template") {
    const raw = templates ? templates[templateKey(cond.template)] : undefined;
    if (raw === undefined) return false; // noch nicht gerendert
    return String(raw).trim().toLowerCase() === "true";
  }

  const raw = stateOf(hass, cond.entity);
  if (raw === undefined) return false; // Entitaet existiert nicht

  // In YAML wird 'on'/'off'/'yes'/'no' als Boolean gelesen. Wer im Editor
  // "on" tippt, bekommt in der Konfiguration true - das hier faengt es auf.
  const wanted =
    cond.value === true ? "on" : cond.value === false ? "off" : String(cond.value);

  switch (type) {
    case "state":
      return raw === wanted;
    case "not_state":
      return raw !== wanted;
    case "has_value":
      return !NO_VALUE.includes(raw);
    case "below": {
      const n = toNumber(raw);
      return !Number.isNaN(n) && n < Number(cond.value);
    }
    case "above": {
      const n = toNumber(raw);
      return !Number.isNaN(n) && n > Number(cond.value);
    }
    default:
      return false;
  }
}

/**
 * Ist die Meldung aktiv? Ohne Bedingungen gilt: die Entitaet hat einen Wert.
 * match: 'any' (Standard) oder 'all'.
 */
function itemActive(item, hass, templates) {
  const conds = Array.isArray(item.conditions) ? item.conditions : [];
  if (!conds.length) {
    return evalCondition({ type: "has_value", entity: item.entity }, hass, templates);
  }
  const results = conds.map((c) =>
    evalCondition({ entity: item.entity, ...c }, hass, templates),
  );
  return item.match === "all" ? results.every(Boolean) : results.some(Boolean);
}

/**
 * Beitrag einer aktiven Meldung zur Anzahl.
 * count: 'one' (Standard) oder 'state' - dann zaehlt der Zahlenwert der Entitaet
 * (fuer Sensoren, die selbst Geraete zaehlen).
 */
function itemCount(item, hass) {
  if (item.count !== "state") return 1;
  const n = toNumber(stateOf(hass, item.entity));
  return Number.isNaN(n) ? 0 : Math.max(0, Math.round(n));
}

/**
 * Kennung einer Meldung, unabhaengig von ihrer Position. Die Indizes in den
 * Gruppen verschieben sich, sobald eine Meldung wegfaellt - ein offenes Popup
 * wuerde sonst auf die falsche Meldung zeigen.
 */
function itemKey(item) {
  return `${item.entity || ""}|${item.primary || ""}`;
}

/** Auswertung aller Gruppen: [{group, items: [...aktive], count}] */
function evaluateGroups(config, hass, templates) {
  const groups = Array.isArray(config.groups) ? config.groups : [];
  return groups.map((group) => {
    const items = (group.items || []).filter((item) =>
      itemActive(item, hass, templates),
    );
    const count = items.reduce((sum, item) => sum + itemCount(item, hass), 0);
    return { group, items, count };
  });
}

function totalCount(evaluated) {
  return evaluated.reduce((sum, g) => sum + g.count, 0);
}

/** Alle Templates aus der Konfiguration, die abonniert werden muessen. */
function collectTemplates(config) {
  const out = new Map();
  const add = (value) => {
    if (isTemplate(value)) out.set(templateKey(value), value);
  };
  add(config.primary);
  add(config.secondary);
  add(config.color);
  add(config.icon);
  add(config.dialog_title);
  for (const group of config.groups || []) {
    add(group.name);
    add(group.color);
    add(group.icon);
    for (const item of group.items || []) {
      add(item.primary);
      add(item.secondary);
      add(item.dialog_title);
      add(item.color);
      add(item.icon);
      for (const cond of item.conditions || []) {
        if ((cond.type || "state") === "template") add(cond.template);
      }
    }
  }
  return out;
}

/** Alle Entitaeten, deren Zustand die Karte beeinflusst. */
function collectEntities(config) {
  const out = new Set();
  for (const group of config.groups || []) {
    for (const item of group.items || []) {
      if (item.entity) out.add(item.entity);
      for (const cond of item.conditions || []) {
        if (cond.entity) out.add(cond.entity);
      }
    }
  }
  return [...out];
}

function cssColor(name, fallback) {
  if (!name) return fallback;
  const key = String(name).trim();
  return PALETTE[key] || key;
}

/** Farbe aufloesen: Template rendern, dann Palette anwenden. */
function resolveColor(value, templates, fallback) {
  if (!value) return fallback;
  return cssColor(resolveText(value, templates, 0), fallback);
}

function escapeHtml(value) {
  return String(value === undefined || value === null ? "" : value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Text mit {count} und - falls Template - dem gerenderten Wert. */
function resolveText(value, templates, count) {
  if (value === undefined || value === null) return "";
  if (isTemplate(value)) {
    const rendered = templates[templateKey(value)];
    return rendered === undefined ? "" : String(rendered);
  }
  return String(value).replace(/\{count\}/g, String(count));
}

/**
 * Icon aufloesen: Template rendern (Leerraum weg), sonst fester Wert.
 * Leeres Ergebnis (Template noch nicht gerendert) -> fallback.
 */
function resolveIcon(value, templates, fallback) {
  if (value === undefined || value === null || value === "") return fallback;
  const icon = resolveText(value, templates, 0).trim();
  return icon || fallback;
}

/* --------------------------------------------------------------------------
 * Styles
 * ----------------------------------------------------------------------- */

const STYLES = `
  :host { display: block; }
  /* Kompakte Ansicht: eine Karte. Listenansicht: eine Karte je Meldung. */
  ha-card { overflow: visible; }
  ha-card.compact { padding: var(--nsc-card-padding, var(--mush-spacing, 10px)); }
  /*
   * Masse und Schriftgroessen kommen aus DENSELBEN Variablen wie bei den
   * Mushroom-Karten (--mush-*), mit deren Standardwerten als Rueckfall. Passt
   * das Theme Mushroom an, folgt diese Karte automatisch mit. Darueber liegt
   * jeweils eine eigene --nsc-*-Variable fuer Feinjustierung.
   *
   *   --mush-icon-size ............ 36px   Durchmesser der Symbolflaeche
   *   --mush-icon-symbol-size ..... 0.667em  Symbol darin (= 24px bei 36px)
   *   --mush-icon-border-radius ... 50%
   *   --mush-card-primary-font-size .. 14px
   *   --mush-card-secondary-font-size  12px
   *   --mush-spacing .............. 10px   Innenabstand und Luecke
   */
  ha-card.tile {
    padding: var(--nsc-tile-padding, var(--mush-spacing, 10px));
    height: 100%; box-sizing: border-box;
  }
  ha-card.tile .row { width: 100%; height: 100%; }
  .row-wrap { display: flex; align-items: center;
    gap: var(--nsc-gap, var(--mush-spacing, 10px)); }
  .main {
    display: flex; align-items: center; gap: var(--nsc-gap, var(--mush-spacing, 10px));
    flex: 1 1 auto; min-width: 0;
    background: none; border: none; padding: 0; margin: 0;
    font: inherit; color: inherit; text-align: left; cursor: pointer;
  }
  .shape {
    flex: 0 0 auto;
    width: var(--nsc-shape-size, var(--mush-icon-size, 36px));
    height: var(--nsc-shape-size, var(--mush-icon-size, 36px));
    /* font-size traegt die em-Rechnung von --icon-symbol-size */
    font-size: var(--nsc-shape-size, var(--mush-icon-size, 36px));
    border-radius: var(--nsc-shape-radius, var(--mush-icon-border-radius, 50%));
    display: flex; align-items: center; justify-content: center;
    background: color-mix(in srgb, var(--c) 20%, transparent);
    color: var(--c);
  }
  .shape ha-icon {
    --mdc-icon-size: var(--nsc-icon-size, var(--mush-icon-symbol-size, 0.667em));
  }
  /* Pulsieren nicht nur am Chip, sondern auch am Symbol der Meldung - in der
     Listenansicht und im Dialog. Nutzt dieselbe Animation wie die Chips. */
  .shape.pulse { animation: nsc-ping 2s infinite; }
  .text { min-width: 0; }
  .primary {
    font-size: var(--nsc-primary-size, var(--mush-card-primary-font-size, 14px));
    font-weight: 500; line-height: 1.35;
    color: var(--primary-text-color);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .secondary {
    font-size: var(--nsc-secondary-size, var(--mush-card-secondary-font-size, 12px));
    line-height: 1.3;
    color: var(--secondary-text-color);
    white-space: pre-line;
  }
  .secondary.oneline {
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }

  .chips { display: flex; flex: 0 0 auto; align-items: center;
    gap: var(--nsc-chip-gap, var(--mush-chip-spacing, 8px)); }
  .chip {
    position: relative;
    width: var(--nsc-chip-size, var(--mush-chip-height, 36px));
    height: var(--nsc-chip-size, var(--mush-chip-height, 36px));
    /* traegt die em-Rechnung des Symbols, wie bei .shape */
    font-size: var(--nsc-chip-size, var(--mush-chip-height, 36px));
    border-radius: var(--nsc-chip-radius, var(--mush-chip-border-radius, 50%));
    display: flex; align-items: center; justify-content: center;
    border: none; padding: 0; cursor: pointer;
    background: color-mix(in srgb, var(--c) 20%, transparent);
    color: var(--c);
  }
  .chip ha-icon {
    --mdc-icon-size: var(--nsc-chip-icon-size, var(--mush-icon-symbol-size, 0.667em));
  }
  .chip.pulse { animation: nsc-ping 2s infinite; }
  @keyframes nsc-ping {
    0%   { box-shadow: 0 0 0 0 color-mix(in srgb, var(--c) 70%, transparent); }
    70%  { box-shadow: 0 0 0 8px transparent; }
    100% { box-shadow: 0 0 0 0 transparent; }
  }
  .badge {
    position: absolute; top: -4px; right: -4px;
    min-width: 15px; height: 15px; padding: 0 2px;
    border-radius: 8px; box-sizing: border-box;
    display: flex; align-items: center; justify-content: center;
    font-size: 10px; font-weight: 700; line-height: 1;
    background: var(--nsc-badge-color, var(--red-color, #f44336));
    color: var(--card-background-color, #fff);
    box-shadow: 0 0 0 1.5px var(--card-background-color, #fff);
  }

  .grid { display: grid; grid-template-columns: repeat(var(--cols, 2), minmax(0, 1fr)); gap: var(--nsc-grid-gap, var(--mush-spacing, 10px)); }
  .row {
    display: flex; align-items: center; gap: var(--nsc-gap, var(--mush-spacing, 10px));
    background: none; border: none; padding: 0; margin: 0;
    font: inherit; color: inherit; text-align: left;
    cursor: pointer; min-width: 0;
  }
  .row[data-action="none"] { cursor: default; }
  .group-title {
    grid-column: 1 / -1;
    font-size: 12px; font-weight: 600; text-transform: uppercase;
    letter-spacing: .04em; color: var(--secondary-text-color);
    margin: 4px 0 0;
  }
  .empty { color: var(--secondary-text-color); font-size: 13px; }
  .extra { grid-column: 1 / -1; }
  .row .more {
    margin-left: auto; flex: 0 0 auto;
    --mdc-icon-size: 20px; color: var(--secondary-text-color);
  }
  .dtitle { display: flex; align-items: center; gap: 6px; margin: 0 0 12px; }
  .dtitle-text {
    flex: 1 1 auto; min-width: 0;
    font-size: 18px; font-weight: 500; line-height: 1.3;
    color: var(--primary-text-color);
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .back {
    flex: 0 0 auto;
    display: inline-flex; align-items: center; justify-content: center;
    background: none; border: none; padding: 4px; margin: 0;
    font: inherit; color: var(--primary-color); cursor: pointer;
    border-radius: 50%;
  }
  .back ha-icon { --mdc-icon-size: 22px; }
  /*
   * Aussehen des Dialogs, umschaltbar ueber 'dialog_theme':
   *   auto  - nichts wird gesetzt, der Dialog folgt dem Home-Assistant-Theme
   *   dark  - dunkle Flaeche, weisser Text (die Werte des alten
   *           browser_mod-Popups)
   *   light - helle Flaeche, dunkler Text
   * Jeder Wert bleibt ueber --nsc-dialog-* ersetzbar.
   */
  ha-dialog {
    --mdc-dialog-min-width: min(440px, 92vw);
    --ha-dialog-scrim-backdrop-filter: var(--nsc-dialog-backdrop-filter, blur(5px));
  }
  ha-dialog.dark {
    --ha-dialog-surface-background: var(--nsc-dialog-background, rgba(34, 34, 34, 1));
    --primary-text-color: var(--nsc-dialog-text-color, #ffffff);
    --secondary-text-color: var(
      --nsc-dialog-secondary-text-color,
      rgba(255, 255, 255, 0.7)
    );
    --mdc-theme-on-surface: var(--nsc-dialog-text-color, #ffffff);
  }
  ha-dialog.light {
    --ha-dialog-surface-background: var(--nsc-dialog-background, #fafafa);
    --primary-text-color: var(--nsc-dialog-text-color, #212121);
    --secondary-text-color: var(--nsc-dialog-secondary-text-color, #616161);
    --mdc-theme-on-surface: var(--nsc-dialog-text-color, #212121);
  }
  .dialog-body { display: grid; grid-template-columns: repeat(var(--cols, 1), minmax(0, 1fr)); gap: 10px; }
  /*
   * Im Dialog liegen die Kacheln auf der Dialogflaeche, die in vielen Themes fast
   * dieselbe Farbe hat wie eine Karte - dann verschmelzen sie optisch zu einer
   * Flaeche. Deshalb hier Hintergrund und Kontur ausdruecklich setzen.
   */
  /*
   * Kacheln im Dialog brauchen eine eigene Flaeche: die Dialogflaeche hat in
   * vielen Themes fast dieselbe Farbe wie eine Karte, sonst verschmelzen sie.
   */
  .dialog-body ha-card.tile {
    background: var(
      --nsc-dialog-tile-background,
      var(--ha-card-background, var(--card-background-color, #fff))
    );
    border: 1px solid
      var(--nsc-dialog-tile-border, var(--divider-color, rgba(127, 127, 127, 0.35)));
    border-radius: var(--ha-card-border-radius, 12px);
    box-shadow: none;
  }
  ha-dialog.dark .dialog-body ha-card.tile {
    background: var(--nsc-dialog-tile-background, rgba(23, 23, 23, 0.9));
    border-color: var(--nsc-dialog-tile-border, rgba(255, 255, 255, 0.12));
  }
  ha-dialog.light .dialog-body ha-card.tile {
    background: var(--nsc-dialog-tile-background, #ffffff);
    border-color: var(--nsc-dialog-tile-border, rgba(0, 0, 0, 0.12));
  }
`;

/* --------------------------------------------------------------------------
 * Die Karte
 * ----------------------------------------------------------------------- */

class NotificationSummaryCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._config = null;
    this._hass = null;
    this._templates = {}; // key -> gerenderter Wert
    this._subs = new Map(); // key -> {template, unsub}
    this._signature = null;
    this._dialogGroup = null; // null = zu, -1 = alle, sonst Gruppenindex
    this._dialogCard = null; // {gi, ii} - Popup einer einzelnen Meldung
    this._cardHost = null; // Behaelter der Karte
    this._dialogHost = null; // Behaelter des Dialogs, getrennt von der Karte
    this._dialogKey = null; // wann der Dialog neu gebaut werden muss
    this._dialogBodyHtml = null; // letzter Inhalt, gegen unnoetiges Neuschreiben
    this._editorBestaetigt = false; // Popup im Editor einmal erlaubt
    this._dialogGen = 0; // gegen 'closed' von einem schon ersetzten Dialog
    this._extraCache = new Map(); // dialog_card -> erzeugtes Element
    this._connected = false;
    this.shadowRoot.addEventListener("click", (ev) => this._onClick(ev));
  }

  static async getConfigElement() {
    // Erst zurueckgeben, wenn die Klasse registriert ist. Ein nicht
    // hochgestuftes Element hat kein setConfig - Home Assistant meldet das dann
    // als "Konfigurationsfehler: setConfig is not a function".
    await customElements.whenDefined(EDITOR_TAG);
    const el = document.createElement(EDITOR_TAG);
    if (typeof el.setConfig !== "function") {
      customElements.upgrade(el);
    }
    return el;
  }

  static getStubConfig(hass) {
    if (STUB_CONFIG) return JSON.parse(JSON.stringify(STUB_CONFIG));
    const candidate = hass
      ? Object.keys(hass.states).find((e) => e.startsWith("binary_sensor."))
      : undefined;
    return {
      type: `custom:${CARD_TYPE}`,
      compact_above: DEFAULTS.compact_above,
      groups: [
        {
          name: "Gruppe 1",
          icon: "mdi:alert-circle",
          color: "red",
          items: candidate
            ? [
                {
                  entity: candidate,
                  conditions: [{ type: "state", value: "on" }],
                },
              ]
            : [],
        },
      ],
    };
  }

  setConfig(config) {
    if (!config || typeof config !== "object") {
      throw new Error("notification-summary-card: Konfiguration fehlt");
    }
    if (config.groups !== undefined && !Array.isArray(config.groups)) {
      throw new Error("notification-summary-card: 'groups' muss eine Liste sein");
    }
    for (const [gi, group] of (config.groups || []).entries()) {
      if (group.items !== undefined && !Array.isArray(group.items)) {
        throw new Error(`notification-summary-card: groups[${gi}].items muss eine Liste sein`);
      }
      for (const [ii, item] of (group.items || []).entries()) {
        const conds = item.conditions;
        if (conds !== undefined && !Array.isArray(conds)) {
          throw new Error(
            `notification-summary-card: groups[${gi}].items[${ii}].conditions muss eine Liste sein`,
          );
        }
        for (const cond of conds || []) {
          const type = cond.type || "state";
          if (!CONDITION_TYPES.some((t) => t.value === type)) {
            throw new Error(`notification-summary-card: unbekannter Bedingungstyp '${type}'`);
          }
          if (type === "template" && !cond.template) {
            throw new Error("notification-summary-card: Bedingung 'template' ohne template");
          }
          if (type !== "template" && !cond.entity && !item.entity) {
            throw new Error(
              `notification-summary-card: groups[${gi}].items[${ii}] braucht eine Entitaet`,
            );
          }
        }
      }
    }
    this._config = { ...DEFAULTS, ...config };
    this._signature = null;
    if (this._connected) this._syncTemplates();
    this._render();
  }

  set hass(hass) {
    const first = !this._hass;
    this._hass = hass;
    if (!this._config) return;
    // Beim ersten hass (und nach Reconnects) Template-Abos aufbauen: in HA kommt
    // hass erst nach connectedCallback, dort war noch keine Verbindung da.
    if (first && this._connected) this._syncTemplates();
    const sig = this._stateSignature();
    if (sig !== this._signature) {
      this._signature = sig;
      this._render();
    }
  }

  get hass() {
    return this._hass;
  }

  connectedCallback() {
    this._connected = true;
    // Version ohne Konsole ablesbar. NICHT im Konstruktor: ein Custom Element
    // darf dort keine Attribute setzen. Der Konstruktor wirft dann, das Element
    // bleibt un-upgegradet und Home Assistant meldet
    // "Konfigurationsfehler: setConfig is not a function".
    this.setAttribute("data-nsc-version", VERSION);
    this._syncTemplates();
  }

  disconnectedCallback() {
    this._connected = false;
    for (const sub of this._subs.values()) {
      try {
        if (sub.unsub) sub.unsub.then((fn) => fn && fn());
      } catch (err) {
        /* Abmelden darf nie die Karte kippen */
      }
    }
    this._subs.clear();
  }

  getCardSize() {
    if (!this._config || !this._hass) return 1;
    const evaluated = evaluateGroups(this._config, this._hass, this._templates);
    const total = totalCount(evaluated);
    if (total > Number(this._config.compact_above)) return 1;
    const rows = evaluated.reduce((n, g) => n + g.items.length, 0);
    return Math.max(1, Math.ceil(rows / Number(this._config.columns || 2)));
  }

  /* ---------------- Templates ---------------- */

  _syncTemplates() {
    if (!this._config || !this._hass || !this._hass.connection) return;
    const wanted = collectTemplates(this._config);

    for (const [key, sub] of [...this._subs.entries()]) {
      if (!wanted.has(key)) {
        this._subs.delete(key);
        delete this._templates[key];
        if (sub.unsub) sub.unsub.then((fn) => fn && fn()).catch(() => {});
      }
    }

    for (const [key, template] of wanted.entries()) {
      if (this._subs.has(key)) continue;
      const unsub = this._hass.connection
        .subscribeMessage(
          (msg) => {
            const value = msg && msg.result !== undefined ? msg.result : "";
            if (this._templates[key] !== value) {
              this._templates[key] = value;
              this._signature = null;
              this._render();
            }
          },
          { type: "render_template", template },
        )
        .catch((err) => {
          this._templates[key] = "";
          // eslint-disable-next-line no-console
          console.warn(`${CARD_TYPE}: Template konnte nicht gerendert werden`, template, err);
          return null;
        });
      this._subs.set(key, { template, unsub });
    }
  }

  _stateSignature() {
    if (!this._hass) return "";
    const parts = collectEntities(this._config).map((e) => `${e}=${stateOf(this._hass, e)}`);

    for (const key of Object.keys(this._templates).sort()) {
      parts.push(`${key}=${this._templates[key]}`);
    }
    return parts.join("|");
  }

  /* ---------------- Rendern ---------------- */

  /**
   * Grundgeruest einmal anlegen: Karte und Dialog getrennt. Bewusst per
   * appendChild und nicht per innerHTML - card_mod haengt sein eigenes <style>
   * an dieses Shadow-DOM, und ein innerHTML wuerde es entfernen.
   */
  _shell() {
    if (this._cardHost) return;
    const style = document.createElement("style");
    style.textContent = STYLES;
    this._cardHost = document.createElement("div");
    this._cardHost.id = "card";
    this._dialogHost = document.createElement("div");
    this._dialogHost.id = "dialog";
    this.shadowRoot.append(style, this._cardHost, this._dialogHost);
  }

  _render() {
    if (!this._config) return;
    const config = this._config;
    this._shell();

    if (!this._hass) {
      this._cardHost.innerHTML = '<ha-card class="compact"></ha-card>';
      return;
    }

    const evaluated = evaluateGroups(config, this._hass, this._templates);
    const total = totalCount(evaluated);
    const compact = total > Number(config.compact_above);

    if (total === 0 && config.hide_when_empty) {
      this.style.display = "none";
      this._cardHost.innerHTML = "";
      this._renderDialog(evaluated);
      return;
    }
    this.style.display = "";

    // Kompakt: alles in einer ha-card. Liste: kein aeusserer Rahmen, jede
    // Meldung ist ihre eigene Kachel - wie das grid aus Mushroom-Karten vorher.
    const body = compact
      ? `<ha-card class="compact">${this._compactHtml(evaluated, total)}</ha-card>`
      : `<div class="grid" style="--cols:${Number(config.columns) || 2}">
           ${this._rowsHtml(evaluated, false) || '<ha-card class="tile"><div class="empty">Keine Meldungen</div></ha-card>'}
         </div>`;

    this._cardHost.innerHTML = body;
    this._renderDialog(evaluated);
  }

  /**
   * Der Dialog wird nur neu gebaut, wenn sich der Dialog-Zustand aendert - nicht
   * bei jeder Zustandsaenderung. Sonst wuerde der offene Dialog dabei entfernt,
   * feuerte 'closed' und schloss sich dadurch selbst (Fehler in 0.1.6).
   */
  _renderDialog(evaluated) {
    const key = JSON.stringify([this._dialogGroup, this._dialogCard]);
    if (key !== this._dialogKey) {
      // Ansicht gewechselt: ha-dialog neu aufbauen.
      this._dialogKey = key;
      this._dialogGen += 1;
      this._dialogHost.innerHTML = this._dialogHtml(evaluated);
      this._dialogBodyHtml = this._dialogBody(evaluated);
      this._bindDialog();
      this._fillExtras(evaluated);
      return;
    }
    // Gleiche Ansicht: nur den Inhalt tauschen. Das ha-dialog-Element bleibt
    // stehen - wuerde es ersetzt, feuerte es 'closed' und schlosse sich selbst.
    const dialog = this._dialogHost.querySelector("ha-dialog");
    if (!dialog) return;

    // Liste leer geworden (z. B. die letzte Meldung wurde weggeklickt) -> zu.
    if (!this._dialogCard && this._dialogSubset(evaluated).every((e) => !e.items.length)) {
      this._dialogGroup = null;
      this._dialogCard = null;
      this._render();
      return;
    }

    const body = this._dialogBody(evaluated); // der Titel steckt darin
    if (this._dialogBodyHtml !== body) {
      this._dialogBodyHtml = body;
      dialog.innerHTML = body;
      this._fillExtras(evaluated);
    }
  }

  /**
   * 'dialog_card' je Meldung: beliebige Lovelace-Karte im Dialog. Damit bleiben
   * bestehende Popups (z. B. eine Kalenderkarte) erhalten. Fehler hier duerfen
   * die Meldungsliste nie kippen, deshalb alles in try/catch.
   */
  async _fillExtras(evaluated) {
    const slots = this._dialogHost.querySelectorAll("[data-extra]");
    if (!slots.length || !window.loadCardHelpers) return;
    let helpers;
    try {
      helpers = await window.loadCardHelpers();
    } catch (err) {
      return;
    }
    for (const slot of slots) {
      const [gi, ii] = slot.dataset.extra.split(".").map(Number);
      const entry = evaluated[gi];
      const item = entry && entry.items[ii];
      if (!item || !item.dialog_card) continue;
      const key = JSON.stringify(item.dialog_card);
      let el = this._extraCache.get(key);
      if (!el) {
        try {
          el = helpers.createCardElement(item.dialog_card);
        } catch (err) {
          // eslint-disable-next-line no-console
          console.warn(`${CARD_TYPE}: dialog_card konnte nicht erstellt werden`, err);
          continue;
        }
        if (!el || typeof el.setConfig !== "function") {
          // eslint-disable-next-line no-console
          console.warn(
            `${CARD_TYPE}: dialog_card ergab kein brauchbares Element`,
            item.dialog_card,
          );
          continue;
        }
        if (el.tagName === "HUI-ERROR-CARD") {
          // eslint-disable-next-line no-console
          console.warn(
            `${CARD_TYPE}: Home Assistant konnte diese dialog_card nicht anlegen - ` +
              "ist die darin verwendete Karte installiert?",
            item.dialog_card,
          );
        }
        this._extraCache.set(key, el);
      }
      el.hass = this._hass;
      if (slot.isConnected) slot.appendChild(el);
    }
  }

  _compactHtml(evaluated, total) {
    const config = this._config;
    const primary = escapeHtml(resolveText(config.primary, this._templates, total));
    const secondary = escapeHtml(resolveText(config.secondary, this._templates, total));
    const einzeilig = config.multiline_secondary === false ? " oneline" : "";
    const color = resolveColor(config.color, this._templates, "var(--primary-text-color)");

    const chips = evaluated
      .map((entry, index) => {
        if (entry.count === 0) return "";
        const c = resolveColor(entry.group.color, this._templates, "var(--primary-text-color)");
        const showBadge = entry.count >= Number(config.badge_from);
        return `
          <button class="chip${entry.group.pulse ? " pulse" : ""}"
                  style="--c:${c}" data-group="${index}"
                  data-count="${entry.count}"
                  title="${escapeHtml(resolveText(entry.group.name, this._templates, entry.count))}">
            <ha-icon icon="${escapeHtml(resolveIcon(entry.group.icon, this._templates, "mdi:alert-circle"))}"></ha-icon>
            ${showBadge ? `<span class="badge">${entry.count}</span>` : ""}
          </button>`;
      })
      .join("");

    return `
      <div class="row-wrap">
        <button class="main" data-group="-1">
          <div class="shape" style="--c:${color}">
            <ha-icon icon="${escapeHtml(resolveIcon(config.icon, this._templates, "mdi:note-multiple"))}"></ha-icon>
          </div>
          <div class="text">
            <div class="primary">${primary}</div>
            ${secondary ? `<div class="secondary${einzeilig}">${secondary}</div>` : ""}
          </div>
        </button>
        <div class="chips">${chips}</div>
      </div>`;
  }

  /** Zeilen aller aktiven Meldungen; mit Ueberschriften, wenn withTitles. */
  _rowsHtml(evaluated, withTitles, withExtras) {
    return evaluated
      .map((entry, gi) => {
        if (!entry.items.length) return "";
        const rows = entry.items
          .map(
            (item, ii) =>
              this._rowHtml(item, entry.group, gi, ii) +
              (withExtras && item.dialog_card
                ? `<div class="extra" data-extra="${gi}.${ii}"></div>`
                : ""),
          )
          .join("");
        if (!withTitles) return rows;
        const title = escapeHtml(resolveText(entry.group.name, this._templates, entry.count));
        return `<div class="group-title">${title}</div>${rows}`;
      })
      .join("");
  }

  _rowHtml(item, group, gi, ii) {
    const color = resolveColor(
      item.color || group.color,
      this._templates,
      "var(--primary-text-color)",
    );
    const icon = resolveIcon(
      item.icon,
      this._templates,
      resolveIcon(group.icon, this._templates, "mdi:alert-circle"),
    );
    const pulse = item.pulse !== undefined ? item.pulse : group.pulse;
    const count = itemCount(item, this._hass);
    const primary = escapeHtml(
      resolveText(item.primary || item.entity || "", this._templates, count),
    );
    const secondary = escapeHtml(resolveText(item.secondary, this._templates, count));
    // multiline_secondary wie bei den Mushroom-Karten: false klemmt die zweite
    // Zeile auf eine Zeile mit Auslassungspunkten.
    const mehrzeilig =
      item.multiline_secondary !== undefined
        ? item.multiline_secondary
        : this._config.multiline_secondary;
    const einzeilig = mehrzeilig === false ? " oneline" : "";
    const action = (item.tap_action && item.tap_action.action) || "more-info";
    const hasDialog = !item.tap_action && !!item.dialog_card;
    // data-entity und data-group sind die Griffe fuer card_mod, um eine
    // einzelne Meldung zu treffen.
    return `
      <ha-card class="tile" data-entity="${escapeHtml(item.entity || "")}"
               data-group="${gi}">
      <button class="row" data-item="${gi}.${ii}" data-action="${escapeHtml(action)}">
        <div class="shape${pulse ? " pulse" : ""}" style="--c:${color}">
          <ha-icon icon="${escapeHtml(icon)}"></ha-icon>
        </div>
        <div class="text">
          <div class="primary">${primary}</div>
          ${secondary ? `<div class="secondary${einzeilig}">${secondary}</div>` : ""}
        </div>
        ${hasDialog ? '<ha-icon class="more" icon="mdi:chevron-right"></ha-icon>' : ""}
      </button>
      </ha-card>`;
  }

  /** Die Meldung des Karten-Popups, ueber ihren Schluessel gefunden. */
  _dialogItem(evaluated) {
    if (!this._dialogCard) return null;
    const { gi, ii, key } = this._dialogCard;
    const entry = evaluated[gi];
    if (!entry) return null;
    let idx = entry.items.findIndex((it) => itemKey(it) === key);
    if (idx < 0) idx = ii; // Rueckfall, falls der Schluessel fehlt
    const item = entry.items[idx];
    return item ? { entry, item, gi, ii: idx } : null;
  }

  /** Welche Meldungen der offene Dialog zeigt. */
  _dialogSubset(evaluated) {
    if (this._dialogCard) {
      const found = this._dialogItem(evaluated);
      return found
        ? [{ group: found.entry.group, items: [found.item], count: found.entry.count }]
        : [];
    }
    if (this._dialogGroup === null) return [];
    if (this._dialogGroup === -1) return evaluated;
    return [evaluated[this._dialogGroup]].filter(Boolean);
  }

  _dialogHeading(evaluated) {
    if (this._dialogCard) {
      const found = this._dialogItem(evaluated);
      if (!found) return "";
      const item = found.item;
      return resolveText(
        item.dialog_title || item.primary || item.entity || "",
        this._templates,
        itemCount(item, this._hass),
      );
    }
    if (this._dialogGroup === -1) {
      // Leerer Wert faellt auf den Standard zurueck: ein leeres Feld im Editor
      // ueberschreibt sonst den Vorgabewert und der Titel fehlt ganz.
      return (
        resolveText(this._config.dialog_title, this._templates, totalCount(evaluated)) ||
        DEFAULTS.dialog_title
      );
    }
    const entry = this._dialogSubset(evaluated)[0];
    if (!entry) return "";
    return (
      resolveText(entry.group.name, this._templates, entry.count) || DEFAULTS.dialog_title
    );
  }

  /**
   * Titel und Schliessen-Knopf kommen von ha-dialog selbst (heading-Attribut).
   * In 0.1.14 hatte ich beides zusaetzlich gezeichnet - dadurch gab es zwei
   * Kreuze. Der eigentliche Fehler lag nie am Attribut, sondern an einem leeren
   * Wert (siehe 0.1.15).
   */
  _dialogBody(evaluated) {
    const zurueck =
      this._dialogCard && this._dialogGroup !== null
        ? `<button class="back" data-back="1" title="zurück">
             <ha-icon icon="mdi:chevron-left"></ha-icon>
           </button>`
        : "";
    const titel = `
      <div class="dtitle">
        ${zurueck}
        <span class="dtitle-text">${escapeHtml(this._dialogHeading(evaluated))}</span>
      </div>`;
    if (this._dialogCard) {
      const found = this._dialogItem(evaluated);
      const gi = found ? found.gi : this._dialogCard.gi;
      const ii = found ? found.ii : this._dialogCard.ii;
      return (
        titel +
        `<div class="dialog-body" style="--cols:1">
           <div class="extra" data-extra="${gi}.${ii}"></div>
         </div>`
      );
    }
    const all = this._dialogGroup === -1;
    const subset = this._dialogSubset(evaluated);
    const cols = all ? Number(this._config.columns) || 2 : 1;
    const rows =
      this._rowsHtml(subset, all) ||
      '<ha-card class="tile"><div class="empty">Keine Meldungen</div></ha-card>';
    return titel + `<div class="dialog-body" style="--cols:${cols}">${rows}</div>`;
  }

  /* Popup einer einzelnen Meldung (dialog_card): kein verschachtelter Dialog,
     derselbe ha-dialog zeigt den Inhalt mit Zurueck-Knopf zur Gruppenliste. */
  _dialogHtml(evaluated) {
    if (this._dialogGroup === null && !this._dialogCard) return "";
    const thema = ["dark", "light"].includes(this._config.dialog_theme)
      ? ` class="${this._config.dialog_theme}"`
      : ""; // 'auto': keine Klasse, der Dialog folgt dem Theme
    /*
     * Kein heading-Attribut: ha-dialog zeigt den Text darin nicht an (belegt
     * durch einen Dialog ohne Titel bei gesetztem heading), liefert aber sein
     * eigenes Schliessen-Kreuz. Der Titel wird deshalb selbst gezeichnet - ohne
     * zweites Kreuz, das war der Fehler in 0.1.14.
     */
    return `
      <ha-dialog open hideactions${thema}>
        ${this._dialogBody(evaluated)}
      </ha-dialog>`;
  }

  /* ---------------- Interaktion ---------------- */

  /**
   * Steht die Karte in der Vorschau des KARTENEDITORS? Nur dort wuerde ein Popup
   * innerhalb des Editor-Dialogs aufgehen und den Bearbeitungsmodus beenden.
   *
   * Absichtlich nur diese Elternelemente, exakt verglichen. Frueher wurde
   * zusaetzlich die Eigenschaft 'preview' geprueft und jedes Element mit
   * 'edit-card' im Namen akzeptiert - das griff auch im
   * BEARBEITUNGSMODUS DES DASHBOARDS, wo es keinen Editor-Dialog gibt und die
   * Rueckfrage nur stoert.
   */
  _inEditor() {
    const editorTags = [
      "hui-card-preview",
      "hui-card-element-editor",
      "hui-dialog-edit-card",
    ];
    let node = this;
    for (let i = 0; i < 30; i++) {
      const root = node.getRootNode();
      node = root && root.host ? root.host : null;
      if (!node) return false;
      if (editorTags.includes(node.localName)) return true;
    }
    return false;
  }

  /** Einmal je Karte fragen; ein 'Ja' gilt fuer die weiteren Klicks. */
  _darfPopupImEditor() {
    if (!this._inEditor()) return true;
    if (this._editorBestaetigt) return true;
    const ok = window.confirm(
      "Das Popup wird über dem Karteneditor geöffnet und beendet dabei den " +
        "Bearbeitungsmodus.\n\nEditor verlassen und Popup öffnen?",
    );
    if (ok) this._editorBestaetigt = true;
    return ok;
  }

  _onClick(ev) {
    const path = ev.composedPath();

    for (const node of path) {
      if (!node || !node.dataset) continue;

      if (node.dataset.group !== undefined) {
        if (!this._darfPopupImEditor()) return;
        this._dialogGroup = Number(node.dataset.group);
        this._signature = null;
        this._render();
        return;
      }
      if (node.dataset.close !== undefined) {
        this._dialogGroup = null;
        this._dialogCard = null;
        this._signature = null;
        this._render();
        return;
      }
      if (node.dataset.back !== undefined) {
        this._dialogCard = null;
        this._signature = null;
        this._render();
        return;
      }
      if (node.dataset.item !== undefined) {
        const [gi, ii] = node.dataset.item.split(".").map(Number);
        const evaluated = evaluateGroups(this._config, this._hass, this._templates);
        const entry = evaluated[gi];
        const item = entry && entry.items[ii];
        if (!item) return;
        // Ein ausdrueckliches tap_action hat Vorrang. Sonst gilt: gibt es eine
        // dialog_card, oeffnet der Klick sie - wie vorher das browser_mod-Popup.
        if (!item.tap_action && item.dialog_card) {
          if (!this._darfPopupImEditor()) return;
          this._dialogCard = { gi, ii, key: itemKey(item) };
          this._signature = null;
          this._render();
          return;
        }
        this._runAction(item);
        return;
      }
    }
  }

  _bindDialog() {
    const dialog = this._dialogHost.querySelector("ha-dialog");
    if (!dialog) return;
    // Ein bereits ersetzter Dialog feuert beim Entfernen ebenfalls 'closed'.
    // Nur die aktuelle Generation darf den Zustand zuruecksetzen.
    const gen = this._dialogGen;
    const close = () => {
      if (gen !== this._dialogGen) return;
      this._dialogGroup = null;
      this._dialogCard = null;
      this._signature = null;
      this._render();
    };
    dialog.addEventListener("closed", close);
    dialog.addEventListener("close-dialog", close);
  }

  _runAction(item) {
    const action = item.tap_action || { action: "more-info" };
    const type = action.action || "more-info";
    if (type === "none") return;

    if (type === "more-info") {
      const entityId = action.entity || item.entity;
      if (!entityId) return;
      this.dispatchEvent(
        new CustomEvent("hass-more-info", {
          detail: { entityId },
          bubbles: true,
          composed: true,
        }),
      );
      return;
    }

    if (type === "toggle") {
      if (!item.entity) return;
      this._hass.callService("homeassistant", "toggle", { entity_id: item.entity });
      return;
    }

    if (type === "navigate") {
      if (!action.navigation_path) return;
      history.pushState(null, "", action.navigation_path);
      this.dispatchEvent(new CustomEvent("location-changed", { bubbles: true, composed: true }));
      return;
    }

    if (type === "url") {
      if (action.url_path) window.open(action.url_path);
      return;
    }

    if (type === "perform-action" || type === "call-service") {
      const service = action.perform_action || action.service;
      if (!service || !service.includes(".")) return;
      const [domain, name] = service.split(".", 2);
      this._hass.callService(domain, name, action.data || {}, action.target || {});
      return;
    }
  }
}

/* --------------------------------------------------------------------------
 * Der visuelle Editor
 * ----------------------------------------------------------------------- */

const GENERAL_SCHEMA = [
  // primary vor secondary, danach das Verhalten - wie bei den Meldungen
  { name: "primary", selector: { text: {} } },
  { name: "secondary", selector: { text: {} } },
  { name: "icon", selector: { icon: {} } },
  {
    name: "color",
    selector: {
      select: {
        mode: "dropdown",
        options: Object.keys(PALETTE).map((c) => ({ value: c, label: c })),
      },
    },
  },
  {
    name: "compact_above",
    selector: { number: { min: 0, max: 50, mode: "box" } },
  },
  { name: "badge_from", selector: { number: { min: 1, max: 20, mode: "box" } } },
  { name: "columns", selector: { number: { min: 1, max: 4, mode: "box" } } },
  { name: "dialog_title", selector: { text: {} } },
  {
    name: "dialog_theme",
    selector: {
      select: {
        mode: "dropdown",
        options: [
          { value: "auto", label: "wie das Home-Assistant-Theme" },
          { value: "dark", label: "dunkel" },
          { value: "light", label: "hell" },
        ],
      },
    },
  },
  { name: "hide_when_empty", selector: { boolean: {} } },
  { name: "multiline_secondary", selector: { boolean: {} } },
];

const GROUP_SCHEMA = [
  { name: "name", selector: { text: {} } },
  { name: "icon", selector: { icon: {} } },
  {
    name: "color",
    selector: {
      select: {
        mode: "dropdown",
        options: Object.keys(PALETTE).map((c) => ({ value: c, label: c })),
      },
    },
  },
  { name: "pulse", selector: { boolean: {} } },
];

const ITEM_SCHEMA = [
  { name: "entity", selector: { entity: {} } },
  // primary direkt vor secondary - die beiden Textzeilen gehoeren zusammen
  { name: "primary", selector: { text: {} } },
  { name: "secondary", selector: { text: { multiline: true } } },
  { name: "icon", selector: { icon: {} } },
  {
    name: "color",
    selector: {
      select: {
        mode: "dropdown",
        options: Object.keys(PALETTE).map((c) => ({ value: c, label: c })),
      },
    },
  },
  {
    // HAs eigener Aktions-Editor - beschraenkt auf die Aktionen, die diese
    // Karte auch ausfuehrt.
    name: "tap_action",
    selector: {
      ui_action: {
        actions: ["more-info", "toggle", "navigate", "url", "perform-action", "none"],
      },
    },
  },
  { name: "dialog_title", selector: { text: {} } },
  { name: "multiline_secondary", selector: { boolean: {} } },
  {
    name: "count",
    selector: {
      select: {
        mode: "dropdown",
        options: [
          { value: "one", label: "eine Meldung" },
          { value: "state", label: "Zahlenwert der Entitaet" },
        ],
      },
    },
  },
  {
    name: "match",
    selector: {
      select: {
        mode: "dropdown",
        options: [
          { value: "any", label: "eine Bedingung genuegt" },
          { value: "all", label: "alle Bedingungen" },
        ],
      },
    },
  },
];

const LABELS = {
  compact_above: "Kompakt ab mehr als … Meldungen",
  badge_from: "Badge anzeigen ab … Meldungen",
  columns: "Spalten in der Listenansicht",
  icon: "Symbol",
  primary: "Text (erste Zeile), {count} = Anzahl",
  secondary: "Text (zweite Zeile)",
  dialog_title: "Titel des Gesamt-Dialogs",
  dialog_theme: "Aussehen des Popups",
  hide_when_empty: "Karte ausblenden, wenn keine Meldung",
  multiline_secondary: "Zweite Zeile darf umbrechen",
  name: "Name",
  color: "Farbe",
  pulse: "Symbol pulsieren lassen",
  entity: "Entität",
  tap_action: "Beim Antippen",
  count: "Zählt als",
  match: "Verknüpfung der Bedingungen",
  type: "Bedingung",
  value: "Wert",
  template: "Template (muss true ergeben)",
};

const EDITOR_STYLES = `
  :host { display: block; }
  .section { margin-bottom: 16px; }
  .cond {
    border: 1px solid var(--divider-color); border-radius: 8px;
    padding: 8px; margin-bottom: 8px;
    background: var(--secondary-background-color);
  }
  ha-expansion-panel.item {
    margin-bottom: 8px;
    --expansion-panel-content-padding: 8px;
    background: var(--secondary-background-color);
    border-radius: 8px;
  }
  ha-expansion-panel.group { margin-bottom: 8px; --expansion-panel-content-padding: 8px; }
  ha-expansion-panel.group .head { margin: 0; }
  .head .count {
    flex: 0 0 auto; color: var(--secondary-text-color); font-size: 12px;
    font-weight: 400; white-space: nowrap;
  }
  .ptools { display: flex; gap: 4px; align-items: center; }
  button.act.icon-only { padding: 4px 6px; }
  .head { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
  .head .title { flex: 1 1 auto; font-weight: 600; }
  .toolbar { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
  button.act {
    display: inline-flex; align-items: center; gap: 4px;
    background: var(--primary-color); color: var(--text-primary-color, #fff);
    border: none; border-radius: 6px; padding: 6px 10px; cursor: pointer;
    font: inherit; font-size: 13px;
  }
  button.act.ghost {
    background: none; color: var(--primary-color);
    border: 1px solid var(--primary-color);
  }
  button.act.danger { background: none; color: var(--error-color, #db4437); border: 1px solid currentColor; }
  h3 { margin: 0 0 8px; font-size: 15px; }
  .hint { color: var(--secondary-text-color); font-size: 12px; margin: 4px 0 8px; }
  .version {
    display: flex; align-items: center; justify-content: space-between;
    gap: 8px; margin: 4px 0 12px; padding: 6px 10px;
    border: 1px solid var(--divider-color); border-radius: 6px;
    color: var(--secondary-text-color); font-size: 12px;
  }
  .version b { color: var(--primary-text-color); font-weight: 600; }
`;

class NotificationSummaryCardEditor extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._config = { groups: [] };
    this._hass = null;
    this._structure = null;
    this._forms = []; // {el, get} - erlaubt Nachziehen ohne Neubau
    this._open = new Set(); // welche Gruppen aufgeklappt sind, ueber Neubauten hinweg
    this._openItems = new Set(); // dito fuer die Meldungen, Schluessel 'gi.ii'
    this._incoming = null; // Konfiguration wie hereingekommen, inkl. type
    this._ready = false; // erst nach setConfig darf gemeldet werden

    /*
     * Home Assistant hoert global auf Tastendruecke und oeffnet bei e/c/m/a/d
     * seine Schnellsuche. Es prueft dafuer, ob der Druck aus einem Eingabefeld
     * kommt. Damit das aus diesem Shadow-DOM heraus verlaesslich klappt, werden
     * Tastendruecke aus echten Eingabefeldern hier gestoppt - sie haben in HAs
     * globalen Kuerzeln nichts zu suchen. Escape bleibt durch, damit der Dialog
     * weiter damit geschlossen werden kann.
     */
    this.shadowRoot.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape") return;
      const el = ev.composedPath()[0];
      if (!el) return;
      const tag = el.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || el.isContentEditable) {
        ev.stopPropagation();
      }
    });
  }

  /**
   * Home Assistant ruft setConfig nach JEDEM config-changed erneut auf, also bei
   * jedem Tastendruck. Wuerde hier das DOM neu gebaut, verliert das Eingabefeld
   * den Fokus - der naechste Buchstabe landet im Dokument und oeffnet HAs
   * Schnellsuche. Deshalb nur neu bauen, wenn sich die Struktur aendert.
   */
  setConfig(config) {
    // Alles merken, was hereinkommt - auch Schluessel, die kein Formular kennt
    // (type, card_mod, view_layout ...). Sie muessen jede Meldung ueberleben.
    this._incoming = JSON.parse(JSON.stringify(config || {}));
    // Reihenfolge aus der Konfiguration uebernehmen. Ein vorangestelltes
    // 'groups: []' wuerde groups zum ersten Schluessel machen - die YAML-Ansicht
    // beginnt dann mit dem laengsten Block und alles andere steht weit darunter.
    this._config = { ...config };
    if (!Array.isArray(this._config.groups)) this._config.groups = [];
    this._ready = true;
    if (this._structureKey() !== this._structure) {
      this._build();
    } else {
      this._syncForms();
    }
  }

  /** Formularwerte nachziehen, ohne das gerade bearbeitete Feld anzufassen. */
  _syncForms() {
    const active = this.shadowRoot.activeElement;
    for (const entry of this._forms) {
      if (active && (entry.el === active || entry.el.contains(active))) continue;
      try {
        entry.el.data = entry.get();
      } catch (err) {
        /* Formular wurde inzwischen entfernt */
      }
    }
  }

  set hass(hass) {
    this._hass = hass;
    this.shadowRoot.querySelectorAll("ha-form").forEach((f) => {
      f.hass = hass;
    });
    // Erst bauen, wenn eine echte Konfiguration da ist. Sonst entstehen
    // Formulare auf Basis der leeren Vorgabe, und ein 'value-changed' daraus
    // wuerde eine unvollstaendige Konfiguration melden.
    if (!this._structure && this._ready) this._build();
  }

  /* Struktur = alles, was die Anzahl der Formulare beeinflusst. Nur bei
     Aenderung wird das DOM neu gebaut, sonst verliert man den Fokus. */
  _structureKey() {
    const groups = this._config.groups || [];
    return [
      groups.length,
      ...groups.map(
        (g, i) =>
          `${i}:${(g.items || []).length}:` +
          (g.items || [])
            .map((it) => (it.conditions || []).map((c) => c.type || "state").join(","))
            .join(";"),
      ),
    ].join("|");
  }

  /**
   * Home Assistant uebernimmt genau das, was hier gemeldet wird - auch in den
   * YAML-Editor. Fehlt darin 'type', ist die Karte nach dem Speichern kaputt.
   * Deshalb wird vor jeder Meldung geprueft, dass nichts fehlt.
   */
  _vollstaendig() {
    const quelle = { ...this._incoming, ...this._config };
    // Feste Reihenfolge, damit die YAML-Ansicht lesbar bleibt: erst 'type', dann
    // die allgemeinen Felder, dann alles Fremde - und 'groups' als laengster
    // Block zuletzt.
    const out = {};
    if (quelle.type !== undefined) out.type = quelle.type;
    for (const field of GENERAL_SCHEMA) {
      out[field.name] =
        quelle[field.name] !== undefined ? quelle[field.name] : DEFAULTS[field.name];
    }
    const bekannt = new Set(["type", "groups", ...GENERAL_SCHEMA.map((f) => f.name)]);
    for (const [k, v] of Object.entries(quelle)) {
      if (!bekannt.has(k)) out[k] = v; // card_mod, view_layout, grid_options ...
    }
    out.groups = Array.isArray(quelle.groups) ? quelle.groups : [];
    // undefined wuerde beim naechsten Deep-Copy verschwinden
    for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k];
    return out;
  }

  _emit() {
    if (!this._ready) return; // nichts melden, solange keine Konfiguration da ist
    this._config = this._vollstaendig();
    this.dispatchEvent(
      new CustomEvent("config-changed", {
        detail: { config: this._config },
        bubbles: true,
        composed: true,
      }),
    );
  }

  _update(mutator, { rebuild = false } = {}) {
    const next = JSON.parse(JSON.stringify(this._config));
    mutator(next);
    this._config = next;
    this._emit();
    // Home Assistant spiegelt die Aenderung ueber setConfig zurueck; nur wenn
    // sich die Struktur aendert, muss hier sofort neu gebaut werden.
    if (rebuild || this._structureKey() !== this._structure) this._build();
  }

  /**
   * getData wird beim Nachziehen erneut aufgerufen und liefert frische Werte.
   * labels ueberschreibt einzelne Beschriftungen - 'dialog_title' heisst auf
   * Kartenebene und bei einer Meldung nicht dasselbe.
   */
  _form(schema, getData, onChange, labels) {
    const form = document.createElement("ha-form");
    form.hass = this._hass;
    form.schema = schema;
    form.data = getData();
    form.computeLabel = (s) => (labels && labels[s.name]) || LABELS[s.name] || s.name;
    form.addEventListener("value-changed", (ev) => {
      ev.stopPropagation();
      onChange(ev.detail.value);
    });
    this._forms.push({ el: form, get: getData });
    return form;
  }

  /**
   * Knoepfe behandeln ihren Klick selbst statt ueber Delegation am Shadow-Root:
   * ha-expansion-panel horcht in seinem eigenen Shadow-DOM auf den Kopf und wuerde
   * sonst beim Loeschen oder Verschieben mit auf- und zuklappen. Ein
   * stopPropagation am Ziel kommt dem zuvor.
   */
  _btn(label, icon, action, cls = "") {
    const b = document.createElement("button");
    b.className = `act ${cls}`.trim();
    b.dataset.action = action;
    if (!label) b.classList.add("icon-only");
    b.innerHTML =
      `<ha-icon icon="${icon}"></ha-icon>` + (label ? `<span>${label}</span>` : "");
    b.addEventListener("click", (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
      this._dispatch(action);
    });
    return b;
  }

  _build() {
    if (!this.shadowRoot) return;
    this._structure = this._structureKey();
    this._forms = [];
    const root = document.createElement("div");

    /*
     * Geladene Version und was der Editor an Konfiguration bekommen hat. Die
     * Anzeige beantwortet ohne Konsole, ob 'type' vorhanden ist: fehlt es im
     * YAML-Editor, obwohl hier 'type ✓' steht, blendet Home Assistant es dort
     * nur aus - dann ist nichts kaputt.
     */
    const eingang = this._incoming || {};
    const version = document.createElement("div");
    version.className = "version";
    version.innerHTML =
      `<span>Notification Summary Card</span>` +
      `<span>v<b>${VERSION}</b> · ${Object.keys(eingang).length} Schlüssel` +
      ` · type ${eingang.type ? "✓" : "✗"}` +
      ` · ${(this._config.groups || []).length} Gruppen</span>`;
    version.title =
      "Schlüssel der Konfiguration, die dieser Editor bekommen hat: " +
      (Object.keys(eingang).sort().join(", ") || "keine");
    root.appendChild(version);

    // Allgemein
    const general = document.createElement("div");
    general.className = "section";
    general.innerHTML = "<h3>Allgemein</h3>";
    const generalData = () => {
      const out = {};
      for (const field of GENERAL_SCHEMA) {
        out[field.name] =
          this._config[field.name] !== undefined
            ? this._config[field.name]
            : DEFAULTS[field.name];
      }
      return out;
    };
    general.appendChild(
      this._form(
        GENERAL_SCHEMA,
        generalData,
        (value) => this._update((cfg) => Object.assign(cfg, value)),
        { color: "Farbe des Symbols", dialog_title: "Titel des Gesamt-Popups" },
      ),
    );
    root.appendChild(general);

    // Gruppen
    const groupsBox = document.createElement("div");
    groupsBox.className = "section";
    groupsBox.innerHTML =
      "<h3>Gruppen</h3>" +
      '<div class="hint">Jede Gruppe ist ein Chip in der kompakten Ansicht. ' +
      "Die Meldungen darin erscheinen im Dialog und in der Listenansicht.</div>";

    (this._config.groups || []).forEach((group, gi) => {
      groupsBox.appendChild(this._groupBox(group, gi));
    });

    const addGroup = this._btn("Gruppe hinzufügen", "mdi:plus", `group.add`, "ghost");
    groupsBox.appendChild(addGroup);
    root.appendChild(groupsBox);

    this.shadowRoot.innerHTML = `<style>${EDITOR_STYLES}</style>`;
    this.shadowRoot.appendChild(root);
  }

  _groupBox(group, gi) {
    // Einklappbar: bei mehreren Gruppen ist die Liste sonst unuebersichtlich und
    // das Verschieben mit den Pfeilen unmoeglich zu ueberblicken.
    const box = document.createElement("ha-expansion-panel");
    box.className = "group";
    box.setAttribute("outlined", "");
    if (this._open.has(gi)) box.setAttribute("expanded", "");
    box.addEventListener("expanded-changed", (ev) => {
      const auf = ev.detail && ev.detail.expanded;
      if (auf) this._open.add(gi);
      else this._open.delete(gi);
    });

    const anzahl = (group.items || []).length;
    const head = document.createElement("div");
    head.className = "head";
    head.slot = "header";
    head.innerHTML = `<ha-icon icon="${group.icon || "mdi:alert-circle"}"></ha-icon>
      <span class="title">${group.name || `Gruppe ${gi + 1}`}</span>
      <span class="count">${anzahl} ${anzahl === 1 ? "Meldung" : "Meldungen"}</span>`;
    box.appendChild(head);

    const tools = document.createElement("div");
    tools.className = "ptools";
    tools.slot = "icons";
    tools.appendChild(this._btn("", "mdi:arrow-up", `group.up.${gi}`, "ghost"));
    tools.appendChild(this._btn("", "mdi:arrow-down", `group.down.${gi}`, "ghost"));
    tools.appendChild(this._btn("", "mdi:delete", `group.del.${gi}`, "danger"));
    box.appendChild(tools);

    box.appendChild(
      this._form(
        GROUP_SCHEMA,
        () => {
          const g = this._config.groups[gi] || {};
          return { name: g.name, icon: g.icon, color: g.color, pulse: !!g.pulse };
        },
        (value) => this._update((cfg) => Object.assign(cfg.groups[gi], value)),
      ),
    );

    (group.items || []).forEach((item, ii) => {
      box.appendChild(this._itemBox(item, gi, ii));
    });

    const bar = document.createElement("div");
    bar.className = "toolbar";
    bar.appendChild(this._btn("Meldung hinzufügen", "mdi:plus", `item.add.${gi}`, "ghost"));
    box.appendChild(bar);
    return box;
  }

  _itemBox(item, gi, ii) {
    // Auch Meldungen einklappbar - eine Gruppe mit vier Meldungen ist sonst
    // laenger als der Bildschirm.
    const box = document.createElement("ha-expansion-panel");
    box.className = "item";
    if (this._openItems.has(`${gi}.${ii}`)) box.setAttribute("expanded", "");
    box.addEventListener("expanded-changed", (ev) => {
      const auf = ev.detail && ev.detail.expanded;
      if (auf) this._openItems.add(`${gi}.${ii}`);
      else this._openItems.delete(`${gi}.${ii}`);
    });

    const head = document.createElement("div");
    head.className = "head";
    head.slot = "header";
    head.innerHTML =
      `<ha-icon icon="${item.icon || "mdi:message-outline"}"></ha-icon>` +
      `<span class="title">${item.primary || item.entity || "Neue Meldung"}</span>`;
    box.appendChild(head);

    const tools = document.createElement("div");
    tools.className = "ptools";
    tools.slot = "icons";
    tools.appendChild(this._btn("", "mdi:arrow-up", `item.up.${gi}.${ii}`, "ghost"));
    tools.appendChild(this._btn("", "mdi:arrow-down", `item.down.${gi}.${ii}`, "ghost"));
    tools.appendChild(this._btn("", "mdi:delete", `item.del.${gi}.${ii}`, "danger"));
    box.appendChild(tools);

    box.appendChild(
      this._form(
        ITEM_SCHEMA,
        () => {
          const g = this._config.groups[gi] || {};
          const it = (g.items || [])[ii] || {};
          return {
            entity: it.entity,
            primary: it.primary,
            secondary: it.secondary,
            icon: it.icon,
            color: it.color,
            tap_action: it.tap_action,
            dialog_title: it.dialog_title,
            multiline_secondary:
              it.multiline_secondary !== undefined ? it.multiline_secondary : true,
            count: it.count || "one",
            match: it.match || "any",
          };
        },
        (value) => this._update((cfg) => Object.assign(cfg.groups[gi].items[ii], value)),
        {
          color: "Farbe des Symbols",
          dialog_title: "Titel des Popups (leer = erste Zeile)",
        },
      ),
    );

    const hint = document.createElement("div");
    hint.className = "hint";
    hint.textContent =
      "Ohne Tap-Aktion öffnet ein Klick die zugewiesene Karte (dialog_card), " +
      "sonst den Info-Dialog der Entität. dialog_card selbst wird im " +
      "YAML-Editor gesetzt.";
    box.appendChild(hint);

    const condBox = document.createElement("div");
    condBox.innerHTML =
      '<div class="hint">Bedingungen: wann gilt das als Meldung? ' +
      "Ohne Bedingung zählt sie, sobald die Entität einen Wert hat.</div>";
    (item.conditions || []).forEach((cond, ci) => {
      condBox.appendChild(this._conditionBox(cond, gi, ii, ci));
    });
    const bar = document.createElement("div");
    bar.className = "toolbar";
    bar.appendChild(
      this._btn("Bedingung hinzufügen", "mdi:plus", `cond.add.${gi}.${ii}`, "ghost"),
    );
    condBox.appendChild(bar);
    box.appendChild(condBox);
    return box;
  }

  _conditionBox(cond, gi, ii, ci) {
    const type = cond.type || "state";
    const schema = [
      {
        name: "type",
        selector: {
          select: { mode: "dropdown", options: CONDITION_TYPES },
        },
      },
    ];
    if (type !== "template") schema.push({ name: "entity", selector: { entity: {} } });
    if (["state", "not_state"].includes(type)) {
      schema.push({ name: "value", selector: { text: {} } });
    }
    if (["below", "above"].includes(type)) {
      schema.push({ name: "value", selector: { number: { mode: "box", step: "any" } } });
    }
    if (type === "template") {
      schema.push({ name: "template", selector: { text: { multiline: true } } });
    }

    const box = document.createElement("div");
    box.className = "cond";
    const head = document.createElement("div");
    head.className = "head";
    head.innerHTML = '<span class="title">Bedingung</span>';
    head.appendChild(this._btn("", "mdi:delete", `cond.del.${gi}.${ii}.${ci}`, "danger"));
    box.appendChild(head);
    box.appendChild(
      this._form(
        schema,
        () => {
          const g = this._config.groups[gi] || {};
          const it = (g.items || [])[ii] || {};
          const c = (it.conditions || [])[ci] || {};
          return { type: c.type || "state", ...c };
        },
        (value) =>
        this._update(
          (cfg) => {
            const target = cfg.groups[gi].items[ii].conditions[ci];
            Object.keys(target).forEach((k) => delete target[k]);
            Object.assign(target, value);
          },
          // Typwechsel aendert die Felder -> neu aufbauen
          { rebuild: (value.type || "state") !== type },
        ),
      ),
    );
    return box;
  }

  /** Sinnvolle Startbedingung je Domain. */
  _defaultCondition(entity) {
    const domain = (entity || "").split(".")[0];
    if (["binary_sensor", "switch", "input_boolean", "light", "fan", "lock"].includes(domain)) {
      return { type: "state", value: "on" };
    }
    return { type: "has_value" };
  }

  /** action ist die Zeichenkette aus _btn, z. B. 'item.del.2.0'. */
  _dispatch(action) {
    const [scope, op, a, b] = action.split(".");
    const gi = Number(a);
    const ii = Number(b);

    const move = (list, from, to) => {
      if (to < 0 || to >= list.length) return;
      const [x] = list.splice(from, 1);
      list.splice(to, 0, x);
    };
    // Beim Umsortieren und Loeschen wandern die Indizes - der aufgeklappte
    // Zustand muss mitwandern, sonst klappt nach einem Pfeilklick die falsche
    // Gruppe auf.
    const tauschen = (i, j) => {
      const iOffen = this._open.has(i);
      const jOffen = this._open.has(j);
      this._open.delete(i);
      this._open.delete(j);
      if (iOffen) this._open.add(j);
      if (jOffen) this._open.add(i);
    };
    const entfernen = (i) => {
      const rest = [...this._open].filter((x) => x !== i).map((x) => (x > i ? x - 1 : x));
      this._open = new Set(rest);
    };

    if (scope === "group") {
      if (op === "add") {
        return this._update(
          (cfg) => {
            cfg.groups = cfg.groups || [];
            cfg.groups.push({
              name: `Gruppe ${cfg.groups.length + 1}`,
              icon: "mdi:alert-circle",
              color: "red",
              items: [],
            });
            this._open.add(cfg.groups.length - 1); // neue Gruppe gleich offen
          },
          { rebuild: true },
        );
      }
      if (op === "del") {
        entfernen(gi);
        return this._update((cfg) => cfg.groups.splice(gi, 1), { rebuild: true });
      }
      if (op === "up") {
        if (gi > 0) tauschen(gi, gi - 1);
        return this._update((cfg) => move(cfg.groups, gi, gi - 1), { rebuild: true });
      }
      if (op === "down") {
        tauschen(gi, gi + 1);
        return this._update((cfg) => move(cfg.groups, gi, gi + 1), { rebuild: true });
      }
    }

    if (scope === "item") {
      if (op === "add") {
        return this._update(
          (cfg) => {
            const group = cfg.groups[gi];
            group.items = group.items || [];
            group.items.push({ conditions: [] });
            this._openItems.add(`${gi}.${group.items.length - 1}`);
          },
          { rebuild: true },
        );
      }
      if (op === "del") {
        return this._update((cfg) => cfg.groups[gi].items.splice(ii, 1), { rebuild: true });
      }
      if (op === "up") {
        return this._update((cfg) => move(cfg.groups[gi].items, ii, ii - 1), { rebuild: true });
      }
      if (op === "down") {
        return this._update((cfg) => move(cfg.groups[gi].items, ii, ii + 1), { rebuild: true });
      }
    }

    if (scope === "cond") {
      if (op === "add") {
        return this._update(
          (cfg) => {
            const item = cfg.groups[gi].items[ii];
            item.conditions = item.conditions || [];
            item.conditions.push(this._defaultCondition(item.entity));
          },
          { rebuild: true },
        );
      }
      if (op === "del") {
        const ci = Number(action.split(".")[4]);
        return this._update((cfg) => cfg.groups[gi].items[ii].conditions.splice(ci, 1), {
          rebuild: true,
        });
      }
    }
  }
}

/* --------------------------------------------------------------------------
 * Registrierung
 * ----------------------------------------------------------------------- */

if (!customElements.get(CARD_TYPE)) {
  customElements.define(CARD_TYPE, NotificationSummaryCard);
}
if (!customElements.get(EDITOR_TAG)) {
  customElements.define(EDITOR_TAG, NotificationSummaryCardEditor);
}

window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === CARD_TYPE)) {
  window.customCards.push({
    type: CARD_TYPE,
    name: "Notification Summary Card",
    description:
      "Meldungen in Gruppen: wenige als Liste, viele als kompakte Zeile mit Chips und Badge.",
    preview: true,
    documentationURL: "https://github.com/guensen0/notification-summary-card",
  });
}

// eslint-disable-next-line no-console
console.info(
  `%c NOTIFICATION-SUMMARY-CARD %c ${VERSION} `,
  "color:white;background:#3f51b5;font-weight:700",
  "color:#3f51b5;background:white;font-weight:700",
);

// Fuer test/test.html - im Browser von HA ungenutzt.
export const _internals = {
  VERSION,
  DEFAULTS,
  PALETTE,
  evalCondition,
  itemActive,
  itemCount,
  itemKey,
  evaluateGroups,
  totalCount,
  collectTemplates,
  collectEntities,
  resolveText,
  templateKey,
  isTemplate,
  cssColor,
  resolveColor,
  resolveIcon,
  escapeHtml,
};
