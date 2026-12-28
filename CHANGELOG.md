# Changelog

All notable changes to OpenCloud Planner are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and this project
adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.1.0] - 2026-12-28

### Added

- Calendar sharing under Settings → Data: share a calendar with another OpenCloud user (can edit or
  can view), also while creating it; the recipient accepts the invitation and can leave again, and
  may give it their own name and colour. Needs map-based sharing enabled on the server (Radicale
  3.7+, see [docs/INSTALL.md](docs/INSTALL.md)); without it the sharing controls stay hidden.
- Sharing asks before it sends: picking a person opens a confirmation that names the calendar, the
  recipient and the permission ("Can edit" or "Can view"); the invite goes out only on "Share". Own
  and shared calendars are listed in separate groups, "My calendars" and "Shared with me".
- A calendar you left is no longer offered again as a pending invitation: it is listed under
  "Left calendars" with a "Rejoin" button. Leaving only flips flags on the share row (the recipient
  cannot delete it, and the row is indistinguishable from a fresh invitation), so this browser
  remembers the decision locally, keyed by the share row. "Invitation pending" is the one wording
  for an unaccepted share.
- Contacts can be browsed in collapsible category groups or as a flat list, with the original flat
  list as the default. Contacts with multiple categories appear in each matching group, and
  uncategorized contacts are grouped separately. Categories can be created, renamed and deleted per
  address book, with multi-category editing in the contact form.

### Changed

- The Settings tab formerly labelled "Devices" is now "Sync" (section title "Connect your apps"):
  the tab lists the CalDAV/CardDAV addresses for native apps, it does not manage devices.
- The app icon is redesigned as a solid calendar glyph in the style of the host's built-in apps:
  off-white body (`#DAE6EC`) with the inner symbol (person + check) in the tile colour (`#00677F`)
  for a knockout look on the painted tile.
- Recurring-event scope dialog: "Cancel" moved to the far left, the two affirmative scopes
  ("Only this event" / "Entire series") sit right-aligned: the same action layout as the other
  dialogs, instead of Cancel reading as the middle of three options.
- Short event blocks (20–39 px, up to ~50 min) centre their single text row vertically; taller
  blocks keep the top alignment.
- Calendar month view: time and title of an event now line up on one height (the time used to sit
  slightly higher than the title).
- Event time labels widen the CLDR range separator to plain spaces ("11:00 – 12:00" instead of
  "11:00–12:00"); colons, units and AM/PM stay as the locale produced them.
- The contact search now also matches category names, so typing a category lists the contacts
  filed under it.
- Settings spacing cleaned up: card titles in every Tools card are no longer pushed down by the
  host's paragraph margins (`margin: 0` on `.settings-block-title`), the card stack is tighter, and
  collapsed cards on the Data tab (e.g. Clean up) fill their grid row with the hint at the bottom
  edge instead of leaving an empty strip.

### Fixed

- Contact avatar initials no longer split UTF-16 surrogate pairs: a last name
  starting with an emoji (e.g. 💕) renders the full emoji instead of a broken
  unicode box (issue #1).
- Events in January–March no longer display one hour late: the generated
  VTIMEZONE window now starts one year before the event year, so times before
  the first DST transition of the year resolve to standard time instead of
  being treated as UTC (issue #4a). Applies to both events and tasks.
- Editing a recurring series no longer shifts times by the browser's UTC
  offset: the series-shift math now formats its UTC-based intermediate values
  with UTC getters instead of local ones (issue #4b).
- A generated VTIMEZONE is now replaced when it no longer fits the event: zones
  we write carry an `X-PLANNER-GENERATED:<fromYear>-<toYear>` marker, so moving
  an event across a year boundary regenerates the zone instead of keeping the
  stale one. Zones written by other clients (Thunderbird, Apple, …) have no
  marker and are still left untouched (issue #4c). Note: zones written by
  Planner ≤ 1.0.1 also have no marker and are treated as foreign: they are
  kept as-is until the event is next saved with the new version.
- A failed share no longer looks like a success: the error message is shown and the confirmation
  stays open (a rejected `onConfirm`), so the share can be retried.
- Re-sharing a calendar with someone who left it no longer reports a 409 conflict: the leftover share
  row is removed and created again, which sends a fresh invitation.
- Cancelling the share confirmation keeps the name you searched for in the people picker instead of
  clearing the box, so it does not have to be typed again.
- vCard category parsing now combines repeated `CATEGORIES` properties and respects escaped commas,
  preventing categories from being lost when an imported contact is edited.
- Contacts list category headings now match contact-name text size, while contact rows and avatars
  are more compact.
- The category-creation label, input and button now fit on one row.
- The contact view selector spans the list column, with the contact detail panel aligned alongside
  it.
- Task lists (collections that only accept VTODO) no longer show up as calendars: the VEVENT filter
  now lives centrally in the calendar service and covers the calendar chips, Settings → Data and
  the sharing groups. A collection without a `supported-calendar-component-set` still counts as
  accepting events (server default). The first-run default calendar is now only auto-created when
  the account has no collection at all (unfiltered discovery): a user with only task lists keeps
  their setup, and no empty calendar is written onto the server just by opening Settings → Data.
- App dialogs now render below platform modals: six overlays (import, task, contact, contacts
  tools, share, collections card) sit one step below the host modal layer
  (`calc(var(--z-index-modal, 9999) - 1)`), and the remaining dialogs use the shared modal layer
  (z-index 100), which host modals still cover, so confirmations dispatched through the host always
  render on top.
- A dialog covered by a platform modal no longer closes on Escape or pulls keyboard focus back:
  while a host modal is open, the covered dialog leaves the keyboard to the host and responds
  again once the host modal closes.
- High-priority task badges now use a rose tint derived from the error token, deliberately weaker
  than the filled Overdue badge so both stay distinguishable when a task shows both; medium and
  low priorities keep the neutral badge.
- Avatar initials in the sharing UI (people picker, share dialog, calendar lists) no longer split
  UTF-16 surrogate pairs: the issue #1 fix now covers the sharing views too.
- Calendar week and day view: in taller event blocks the title wraps onto a second line instead of
  being cut off with an ellipsis. Blocks under 72 px and the month view keep the ellipsis.
- Settings → Data → Clean up: the gap above Duplicate contacts is smaller (the stacked cards hugged
  an inherited height and left 41px of empty space inside the card).

## [1.0.1] - 2026-11-24

### Changed

- Calendar week and day view: event blocks show as much as their height allows (time and title,
  one line, or just the coloured block) and every event shows its details in a tooltip on hover and
  keyboard focus. Two overlapping events now use the same stacked block as larger overlaps instead
  of narrow side-by-side columns. A line marks the current time.
- Toolbars sit directly above the content: calendar chips with search, date and "New event" on the
  right; the task filter with "New task"; the contact search (as wide as the list) with "New
  contact", the address book in the title row. The task quick-add row is gone; "New task" opens the
  dialog.
- Primary buttons and selection states use OpenCloud's own colours instead of purple.
- Settings: cards are clearly separated in dark mode, headings are spaced evenly, selects without a
  gear take the full width, the Navigation row has its own hint, the collapsed "Clean up" card says
  what it holds, and Sync lists the server address for apps with auto-discovery.

### Fixed

- The search icon in "Search events" rendered as a filled dot.
- The "go to date" field showed two calendar icons and an empty `mm/dd/yyyy`.
- The opened "Clean up" card was far taller than its content.

## [1.0.0] - 2026-11-24

First public release. One OpenCloud web extension adds **Calendar**, **Contacts** and **Tasks** to
the web UI; the browser talks CalDAV/CardDAV directly to the Radicale server that OpenCloud ships
and proxies on the same origin, so the app has no server component and no database of its own.

### Calendar

- Day, week, month and list views with per-calendar colours and visibility, week numbers, all-day
  events and dark mode.
- Drag-and-drop rescheduling and resizing, both with a confirmation that shows the old and the new
  dates; click a slot to create an event, or drag a range out of the grid.
- Recurring events (daily, weekly, monthly, yearly); a single occurrence can be edited or deleted
  without touching the rest of the series.
- Alarms (`VALARM`) stored in the event itself and selectable in the event dialog.
- Organizer and participants are shown read-only; invitation data is preserved verbatim on save.
- Event search across the loaded range (title, location, description), keyboard navigable.
- `.ics` import and export.
- Touch screens: long-press an event to drag or resize it, long-press an empty slot to drag out a new
  event, tap to open; swiping still scrolls the grid.

### Contacts

- Searchable, sortable contact list with a detail panel; create, edit and delete.
- Name, e-mail, phone, several addresses, organization, title, notes, categories, photo and birthday.
- `.vcf` import/export plus Google and Outlook CSV import/export, with a field-by-field duplicate
  merge.
- Birthday calendar: contact birthdays are materialised as yearly recurring events.

### Tasks

- Dedicated page for CalDAV **VTODO** objects in every task-capable calendar.
- Quick-add and a full dialog (title, description, due date with optional time, priority, calendar).
- Complete and reopen with one checkbox; filters for open, completed and all tasks, plus overdue
  marking.
- Edits patch the stored item, so properties written by other clients survive; conflicts with other
  clients are detected through ETags.

### Reminders

- Browser reminders for events and tasks: every alarm due in the next 24 hours fires while an
  OpenCloud tab is open.
- System notifications after an explicit _Allow_, in-app messages otherwise; one reminder across all
  open tabs.

### Settings

- Settings page (gear icon in every app header) with the tabs General, Calendar, Contacts, Tasks,
  Data, Devices and About.
- Settings are stored per user as a single document on the DAV server, so they follow the user to
  every device.
- Date and time format and the clock follow the browser's region or a fixed region, independent of
  the UI language.
- Tools: collection manager (create, rename, recolour, delete), import/export, backup and restore of
  all calendars and address books as one zip, contacts CSV, duplicate-event cleanup, birthday
  calendar and "connect your devices".
- First-run and status screen: when the DAV backend is unreachable the apps explain why and show
  administrators the fix.

### Files integration

- **Import into calendar** and **Import into contacts** in the Files app context menu for `.ics` and
  `.vcf` files.
- Calendar, Contacts and Tasks can each be pinned to the Files app sidebar, or appear as separate
  entries in the app menu; by default the app menu shows one **Planner** entry.
- Position and order of the apps in the Files sidebar and the app menu are configurable per app.
- **Back to OpenCloud** as the first entry of the in-app sidebar on every Planner page.

### Admin configuration

- Without configuration the app uses the same-origin `/caldav/` and `/carddav/` endpoints of the
  OpenCloud instance; other DAV endpoints can be configured.
- Administrators choose which apps are offered, ship defaults for every user and lock individual
  settings. All keys live under the `config:` block of the `planner` entry in OpenCloud's
  `apps.yaml`.

### Translations

- German, French and Spanish translations, using the gettext workflow of the official OpenCloud web
  extensions; the German UI addresses the user formally ("Sie"), like OpenCloud itself.
- Counts use `$ngettext` with real singular and plural forms instead of an "(s)" suffix.

[Unreleased]: https://github.com/r1cht4/opencloud-planner/compare/v1.1.0...HEAD
[1.1.0]: https://github.com/r1cht4/opencloud-planner/compare/v1.0.1...v1.1.0
[1.0.1]: https://github.com/r1cht4/opencloud-planner/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/r1cht4/opencloud-planner/releases/tag/v1.0.0
