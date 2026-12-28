# OpenCloud Planner

[![CI](https://github.com/r1cht4/opencloud-planner/actions/workflows/ci.yml/badge.svg)](https://github.com/r1cht4/opencloud-planner/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/r1cht4/opencloud-planner?display_name=tag&sort=semver)](https://github.com/r1cht4/opencloud-planner/releases/latest)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)

**OpenCloud Planner** is a web extension for [OpenCloud](https://opencloud.eu) that adds
**Calendar**, **Contacts** and **Tasks** to the web UI. It needs no server component of its own: the
browser talks **CalDAV/CardDAV** directly to the **Radicale** server that OpenCloud ships and proxies
on the same origin (`/caldav/`, `/carddav/`).

One package provides the three apps. By default the app menu has a single **Planner** entry; a setting
can show Calendar, Contacts and Tasks as separate entries, and any of them can be pinned to the Files
app sidebar.

## Install and update

- **OpenCloud app store**: install and update from the app store in the OpenCloud web UI.
- **Release zip**: download `planner-<version>.zip` from the
  [releases page](https://github.com/r1cht4/opencloud-planner/releases) and extract it
  into the OpenCloud apps folder, then restart OpenCloud and hard-reload the browser. Checksums are
  published next to the archive.

Server-side setup (Radicale, proxy routes, app tokens for native clients) and the exact install,
update and uninstall commands are in **[docs/INSTALL.md](docs/INSTALL.md)**.

## Screenshots

| Screenshot                                                | Description                                                                                                                       |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| ![Calendar week view](docs/screenshots/calendar-week.png) | Calendar: several calendars, recurring and all-day events                                                                         |
| ![Contacts](docs/screenshots/contacts.png)                | Contacts: searchable list with photos and initials, detail panel on the right                                                     |
| ![Tasks](docs/screenshots/tasks.png)                      | Tasks: grouped by list, with due dates and priorities                                                                             |
| ![Settings data tab](docs/screenshots/settings-data.png)  | Settings: Data tab with calendar sharing, backup/restore and clean-up; more in General, Calendar, Contacts, Tasks, Sync and About |

More images (Sync tab, Files sidebar) are in
**[docs/screenshots/](docs/screenshots/)**.

## Features

- **Calendar**: day, week, month and list views, drag-and-drop rescheduling, recurring events,
  several calendars with their CalDAV colours, alarms, `.ics` import/export
- **Calendar sharing**: share calendars with other OpenCloud users (can edit or can view),
  confirmation before sending, separate My calendars/Shared with me groups, leave and rejoin
- **Tasks**: CalDAV **VTODO** support with quick-add, due dates, priorities and open/completed
  filters
- **Contacts**: searchable list with detail panel, `.vcf` and Google/Outlook CSV import/export,
  field-by-field duplicate merge
- **Contact categories**: collapsible category groups per address book; categories are created,
  renamed and deleted in the separate "Manage categories" dialog (contact toolbar), while the
  contact form assigns existing ones
- **Birthday calendar**: contact birthdays materialised as yearly recurring events
- **Reminders**: browser notifications for event and task alarms, one reminder across all open tabs
- **Settings**: stored per user as one document on the DAV server, so they follow the user to every
  device; admins can ship defaults and lock individual values
- **Tools**: collection manager, backup and restore of all calendars and address books as one zip,
  duplicate-event cleanup; the Sync settings list the CalDAV/CardDAV addresses for native apps
- **Files app integration**: Calendar, Contacts and Tasks can sit in the Files sidebar;
  **Import into calendar/contacts** in the context menu for `.ics` and `.vcf` files
- **First-run help**: when the DAV backend is unreachable, the apps explain why and show
  administrators the fix
- **Privacy**: CalDAV/CardDAV requests go only to the origin the app is loaded from; no credentials
  are stored in the browser

## Requirements

| Component              | Note                                                                                |
| ---------------------- | ----------------------------------------------------------------------------------- |
| OpenCloud server       | 9.x or newer (tested with 9.2.0)                                                    |
| CalDAV/CardDAV backend | Radicale, as shipped in upstream `opencloud-compose` and proxied on the same origin |
| Browser                | any current Chrome, Firefox, Safari or Edge                                         |

The app sends CalDAV/CardDAV requests only to the origin it is loaded from and makes no external
requests. No credentials are stored in the browser; user data stays on your server.

## Administration

Administrators can point the app at other DAV endpoints, choose which apps are offered, set defaults
for every user and lock settings. Everything is optional: without configuration the app works
against the same-origin `/caldav/` and `/carddav/` endpoints:

```yaml
planner:
  config:
    enabledApps: [calendar, contacts, tasks]
```

All keys live under the `config:` block of the `planner` entry in OpenCloud's `apps.yaml`; the full
reference with all keys and examples is in **[docs/ADMIN-CONFIG.md](docs/ADMIN-CONFIG.md)**.

## Development

Node.js 20 or newer and pnpm (via `corepack enable`) are required; `pnpm install && pnpm build:w`
gets you going, and `docker-compose.yml` provides a local OpenCloud + Radicale stack that serves the
build output. Build, test, lint and translation commands, the gettext workflow, PR rules and the
release process are documented in **[CONTRIBUTING.md](CONTRIBUTING.md)**.

## Further reading

- **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**: how the app works, host integration rules and
  data-handling principles
- **[docs/INSTALL.md](docs/INSTALL.md)**: server setup, install, update and uninstall
- **[docs/ADMIN-CONFIG.md](docs/ADMIN-CONFIG.md)**: admin configuration reference
- **[CONTRIBUTING.md](CONTRIBUTING.md)**: how to build, test and contribute
- **[CHANGELOG.md](CHANGELOG.md)**: release history, **[ROADMAP.md](ROADMAP.md)**: planned work and
  known limitations
- **[SECURITY.md](SECURITY.md)**: how to report a vulnerability

## Credits

- [ical.js](https://github.com/kewisch/ical.js) (MPL-2.0) for iCalendar parsing
- [@event-calendar/core](https://github.com/vkurko/calendar) (MIT) for the calendar grid

## Licence

Apache-2.0, see [LICENSE](LICENSE). The licences of bundled third-party code are listed in
[THIRD-PARTY-LICENSES](THIRD-PARTY-LICENSES).
