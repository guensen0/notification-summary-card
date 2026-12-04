# Notification Summary Card

A Lovelace card that groups any number of "notifications" into named groups.
**Few** notifications are shown as a list of tiles; **many** collapse into a
single compact row with one chip per group and the count as a badge. Clicking
opens a dialog — all groups, or just one.

![Few notifications as tiles, many as a compact row with chips, and the group dialog](images/overview.png)

Built for dashboards that collect a lot of status information — bins due,
appliances finished, a water leak, devices that went offline — where the list
grows longer than the screen on a bad day.

**Everything is configurable in the visual editor:** create groups with a name and
an icon, assign entities, pick conditions, set the threshold for the compact view.

**No dependencies.** No build step, no additional HACS cards, no `card-mod`, no
`browser_mod`, no `config-template-card`. One JS file; from Home Assistant it only
uses `ha-card`, `ha-icon`, `ha-dialog`, `ha-expansion-panel` and `ha-form`.

## Installation

### HACS

HACS → ⋮ → Custom repositories → add this repository with category
**Dashboard** (called *Lovelace* or *Plugin* in older HACS versions), then
download it.

### Manual

1. Copy `notification-summary-card.js` to `/config/www/`
2. Settings → Dashboards → ⋮ → Resources → Add resource
   - URL: `/local/notification-summary-card.js`
   - Type: **JavaScript module** (not "JavaScript file")
3. Hard-reload the browser (Ctrl+F5)

When **updating**, append a version to the resource URL, otherwise the browser
keeps serving the old file: `/local/notification-summary-card.js?v=2`. The loaded
version is shown in the header of the card editor.

## Quick start

Add card → "Notification Summary Card". In the editor, add a group, pick an icon,
add a notification, choose an entity — done. A complete example is in
[`examples/example.yaml`](examples/example.yaml).

## Configuration

### Card

| Option | Type | Default | Meaning |
|---|---|---|---|
| `primary` | string | `{count} notifications` | first line of the compact view; `{count}` is replaced, templates allowed |
| `secondary` | string | `Tap for details` | second line, templates allowed |
| `icon` | icon | `mdi:note-multiple` | icon of the compact row; templates allowed |
| `color` | color | – | color of that icon |
| `compact_above` | number | `2` | more than this many notifications → compact view |
| `badge_from` | number | `2` | show the badge from this count per group |
| `columns` | number | `2` | columns in the list view |
| `dialog_title` | string | `Notifications` | title of the all-groups dialog |
| `dialog_theme` | select | `auto` | dialog appearance: `auto`, `dark`, `light` |
| `hide_when_empty` | boolean | `true` | hide the card when no notification is active |
| `multiline_secondary` | boolean | `true` | allow the second line to wrap; `false` clamps it to one line |
| `groups` | list | – | the groups |

### Group

| Option | Meaning |
|---|---|
| `name` | heading in the dialog, tooltip on the chip |
| `icon` | icon of the chip; templates allowed |
| `color` | color name (`red`, `amber`, `light-blue` …), any CSS color, or a template |
| `pulse` | icon pulses while the group has a notification — on the chip **and** on the notification |
| `items` | the notifications of this group |

### Notification (`items`)

| Option | Meaning |
|---|---|
| `entity` | entity of the notification; default target for taps and conditions |
| `primary` | first line; templates allowed |
| `secondary` | second line; templates allowed, `\n` creates line breaks |
| `icon`, `color` | override the group; templates allowed |
| `conditions` | when does this count as a notification? See below |
| `match` | `any` (default) or `all` |
| `count` | `one` (default) or `state` — then the **numeric value** of the entity is counted |
| `tap_action` | `more-info` (default), `none`, `toggle`, `navigate`, `url`, `perform-action` |
| `dialog_title` | heading of this notification's popup; empty = `primary` |
| `dialog_card` | any Lovelace card as a popup, see below |
| `multiline_secondary` | overrides the card setting for this notification |
| `pulse` | overrides the group setting |

### Conditions

| `type` | Fields | True when |
|---|---|---|
| `state` | `value` | the state is exactly this string |
| `not_state` | `value` | the state is anything else |
| `below` | `value` | the state is a number **smaller** than `value` |
| `above` | `value` | the state is a number **larger** than `value` |
| `has_value` | – | the state is not empty, `unknown` or `unavailable` |
| `template` | `template` | the template evaluates to `true` |

`entity` inside a condition is optional — without it, the notification's own
entity is used. That is how you build an OR across several entities:

```yaml
- entity: input_boolean.dishwasher_finished
  primary: Dishwasher
  match: any
  conditions:
    - type: state
      value: 'on'
    - entity: input_boolean.dishwasher_running
      type: state
      value: 'on'
```

**Careful with `on`/`off`/`yes`/`no`:** in YAML these are booleans. Write
`value: 'on'` in quotes. The card also catches the case and maps `true`/`false`
back to `on`/`off`.

Without `conditions`, a notification is active as soon as its entity has a value.

## Popups without browser_mod

`dialog_card` on a notification takes any card configuration. Tapping the
notification opens it in a dialog — the replacement for `fire-dom-event` plus
`browser_mod.popup`:

```yaml
- entity: sensor.days_until_waste_collection
  primary: Waste bin
  conditions:
    - type: below
      value: 2
  dialog_card:
    type: calendar
    entities: [calendar.waste_collection]
```

Notifications with a popup show a chevron on the right. If the dialog was opened
from a group, "back" returns to the list. The card is created through Home
Assistant's `loadCardHelpers()`, so any installed card works.

## Templates

`primary`, `secondary`, `color`, `icon`, `dialog_title` and conditions of type `template`
may contain Jinja. They are rendered live through the `render_template` WebSocket
API, exactly like Home Assistant's own template cards. A field containing `{{` or
`{%` is treated as a template.

## Sizing and appearance

The card reads **the same CSS variables as the Mushroom cards** and uses their
defaults as a fallback. In a dashboard with Mushroom cards it therefore fits in
without any configuration.

| Measure | read from | default | own override |
|---|---|---|---|
| icon shape | `--mush-icon-size` | `36px` | `--nsc-shape-size` |
| icon inside it | `--mush-icon-symbol-size` | `0.667em` | `--nsc-icon-size` |
| shape of the shape | `--mush-icon-border-radius` | `50%` | `--nsc-shape-radius` |
| first line | `--mush-card-primary-font-size` | `14px` | `--nsc-primary-size` |
| second line | `--mush-card-secondary-font-size` | `12px` | `--nsc-secondary-size` |
| padding, gaps | `--mush-spacing` | `10px` | `--nsc-tile-padding`, `--nsc-gap`, `--nsc-grid-gap` |
| chips | `--mush-chip-height`, `--mush-chip-spacing` | `36px`, `8px` | `--nsc-chip-size`, `--nsc-chip-gap` |

Defaults taken from `src/utils/theme.ts` of
[lovelace-mushroom](https://github.com/piitaya/lovelace-mushroom).

### Dialog

`dialog_theme` selects how the popup looks:

| Value | Effect |
|---|---|
| `auto` (default) | the dialog follows the Home Assistant theme — nothing is overridden |
| `dark` | dark surface, white text |
| `light` | light surface, dark text |

In the editor the field is labelled "Dialog appearance". Independently of that,
every single value stays replaceable:

| Variable | Defaults for `auto` · `dark` · `light` |
|---|---|
| `--nsc-dialog-background` | theme · `rgba(34,34,34,1)` · `#fafafa` |
| `--nsc-dialog-text-color` | theme · `#ffffff` · `#212121` |
| `--nsc-dialog-secondary-text-color` | theme · `rgba(255,255,255,.7)` · `#616161` |
| `--nsc-dialog-backdrop-filter` | `blur(5px)` (always) |
| `--nsc-dialog-tile-background` | theme · `rgba(23,23,23,.9)` · `#ffffff` |
| `--nsc-dialog-tile-border` | `--divider-color` · `rgba(255,255,255,.12)` · `rgba(0,0,0,.12)` |

## Fine-tuning with card_mod

`card_mod` works on this card: it injects its `<style>` into the card's shadow
DOM, so the class names below are the handles. Re-rendering the card leaves an
injected `<style>` untouched.

| Handle | Matches |
|---|---|
| `ha-card.compact` | the compact row |
| `ha-card.tile` | every tile, in the list view and in the dialog |
| `ha-card.tile[data-entity="sensor.x"]` | **one specific notification** |
| `ha-card.tile[data-group="2"]` | all notifications of the third group (0-based) |
| `.row`, `.shape`, `.primary`, `.secondary` | row, icon shape, both text lines |
| `.chip`, `.chip[data-count="2"]`, `.badge` | chips and their badge |
| `.dialog-body`, `.group-title` | dialog content and section headings |

Example — a red border when a bin is collected today:

```yaml
card_mod:
  style: |
    {% if states('sensor.days_until_waste_collection') == '0' %}
      ha-card.tile[data-entity="sensor.days_until_waste_collection"] {
        border: 1.5px outset red;
      }
    {% endif %}
```

`card_mod` belongs at **card level**, next to `type:` — not inside a group or a
notification.

## Limitations

- Only `tap_action`; no `hold_action` or `double_tap_action`.
- No sorting at runtime; the order in `items` is used.
- The editor has no drag & drop, but arrows for reordering. Groups and
  notifications can be collapsed.
- `dialog_card` is set in the YAML editor, not in the form — an arbitrary card
  configuration cannot sensibly be mapped to a form field.
- **Labels and devices are invisible to a card.** To count "all entities with
  label X" or "all unavailable devices" you need a template sensor and hand the
  card its number (`count: state`).
- Inside the **card editor** you are asked before a popup opens: the dialog would
  open inside the editor dialog and end edit mode. In the dashboard's edit mode
  there is no such dialog, so no prompt appears and the popup opens directly. The
  prompt is `window.confirm` — the same route `custom-card-helpers` takes for its
  `confirmation` option.

## Self-test

`test.html` checks the logic without Home Assistant: conditions, counting, badge
threshold, switching between compact and list view, dialogs and the editor — with
placeholders for the Home Assistant elements. It does **not** check appearance.

```bash
python3 -m http.server 8123    # in the folder holding both files
# then open http://localhost:8123/test.html
```

Opening the file by double-click does not work — browsers refuse ES modules over
`file://`. Note that the assertion labels on that page are written in German.

## Status

Developed and tested on a single installation (Chrome on macOS, plus an Android
tablet). The self-test page covers the behaviour, but there is no CI yet. Bug
reports are welcome — please include your Home Assistant version, the card
configuration, and anything the browser console (F12) shows.

## Contributing

Issues and pull requests welcome. For display problems a screenshot helps a lot.

## License

MIT — see [LICENSE](LICENSE).
