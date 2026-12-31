# SWG360 by Industry360

**Switchgear assembly execution for the Smart Switchgear Assembly Factory (Dammam).**
SWG360 runs a switchgear panel from the sales order to the truck: release gate, electronic traveler at every station, scan-to-verify, torque and wiring records, hold points, NCRs and holds, routine tests to IEC 61439-1 clause 11, customer FAT, the manufacturing data book, a public digital passport behind the nameplate QR, and dispatch. Safety (permits, LOTO, AI camera alerts), materials and IQC, labour and the Oracle outbox sit around that flow.

It is built on the Industry360 MES360 platform core (shell, sign-in, factory map, RBAC, notifications, i18n) with a **new data model and new modules** written for switchgear assembly. The two products are kept apart: SWG360 has its own schema, its own API modules, its own screens and its own brand.

English and Arabic (full RTL) throughout.

---

## What is inside

| Area | Screens (web) | API |
|---|---|---|
| Plant | Factory map, sign-in, apps launcher, cockpit (KPIs refreshed live) | `/cockpit` |
| Digital twin | The whole plant in 3D from the live records: units on their positions, crews, machines, cranes, alerts; walk-through, replay of a day or a week, heat map, measuring, real 3D models and a site scan, wall screen; plant layout editor with DXF import and export; the forecast of every order (expected, early and safe finish, bottleneck) played on the same floor, and what-if scenarios ([guide](docs/twin/README.md)) | `/twin/*` |
| Plan | Orders and planning: new job, priority, dates, hold, cancel, engineering package, release gate (BR-01); WIP board, labour and capacity | `/production/planning`, `/production/jobs`, `/production/orders`, `/cockpit/wip`, `/cockpit/labour`, `/cockpit/capacity` |
| Build | Operator tablet (`/hub`): clock in and out, my work and tasks, the station and its queue, one step at a time with what is left before Complete, andon with who answered; station terminal and e-traveler on the desktop: scan-to-verify, torque, wiring, checkpoints, hold points | `/shop-floor/me*`, `/production/operations/*`, `/production/traveler/:panel`, `/production/andon*` |
| Materials | IQC (accept, concession, reject), serials and lots, kits, shortages, receipts | `/quality/iqc/:id`, data API |
| Prove | Quality control centre: what waits for quality and for whom, NCRs raised, classified, decided, reworked, closed or cancelled, holds on a unit, an order, a lot (with everything built from it) or an item, hold points to verify, incoming inspection, CAPA with root cause, actions and a signed check that they worked, the defects that come back; test bay and test runs, FAT with punch list and witness signature | `/quality/*`, `/test/*` |
| Trace | Backward genealogy graph per panel, forward trace per lot or serial | `/trace/*` |
| Release | Data book (12 sections, printable), release with e-signature, public passport | `/databook/*`, `/passport/:token` |
| Ship | Shipments, loading scan (only released panels), dispatch | `/dispatch/*` |
| Safety and AI | Permits with signed approvals, LOTO by two people, camera alerts checked against permits, AI vision findings confirmed by a person | `/safety/*` |
| AI chat assistant | Questions typed in plain words, in Arabic or English, answered by a language model from readings of this system: in the asker's name and within their permissions, read-only, every answer naming the screens it was read from; conversations kept for their asker alone; off until the plant sets its own key, and the plant can switch it off | `/assistant/*` |
| Data | Records browser for the 175 tables people may browse (filters, create, edit, related records, history, Excel import and export), interactive data model and ERD | `/data/*` |
| Integration | Oracle outbox monitor, payload vs Oracle mapping, retry | `/integration/*` |
| Administration | First-time setup of a real plant; one centre to control it: what the plant still needs before its first order, plant profile and working hours, people, process, quality setup, customers and items with guided add, edit and delete, sign-ins (first password, signature PIN, unlock, switch off), what each role may do, module switches; my account; notifications and their rules | `/setup`, `/plant/*`, `/users`, `/rbac`, `/notifications` |

Every signature (hold point release, disposition, test certificate, FAT witness, data book release, permit approval) re-asks the user's PIN and stores a hashed record (21 CFR Part 11 style).

## Data model

One file, `tools/datamodel/model.py`, describes the whole model. `python3 tools/datamodel/gen.py` generates from it:

* the Prisma schema (`apps/api/prisma/schema.prisma`),
* the data dictionary in `docs/data-model/` (one page per domain),
* the registry used by the API and by the web screens (`registry.generated.json`).

17 domains, 177 tables and 114 value lists. The generated dictionary, [docs/data-model/README.md](docs/data-model/README.md), lists every domain with its tables, and the web app has an interactive ERD at **Data model** (`/data-model`).

## Architecture

```
apps/api   NestJS 10 + Prisma 5 + PostgreSQL 16
           modules/mes      workflow services (production, quality, test, trace, databook, dispatch, safety, integration, kpi)
           modules/data     generic data API driven by the registry: /data/:resource (list, filters, options, stats, CRUD, audit)
           modules/auth     JWT + refresh, PIN for e-signatures, per-factory scope
           modules/rbac     54 permissions x 22 roles; an administrator changes what a role may do, the two administrator roles stay fixed
           modules/users    sign-ins: create, first password, signature PIN, unlock, switch off, restore
           modules/setup    first-time setup of a real plant, plant settings, module switches, starter library, readiness list
           gateways         Socket.IO: live events per factory and per user
apps/web   Next.js 15 + React 19 + Tailwind + Radix + TanStack Query + i18next (en/ar)
tools/datamodel   the model and its generator
scripts/story.mjs       end-to-end story over HTTP (93 checks)
scripts/acceptance.mjs  requirement acceptance suite in the client's own numbering
scripts/readiness.mjs   a real plant starts from an empty database, takes its first order and its first NCR and CAPA (202 checks); the permission rules hold on the demo plant (58 checks)
```

Workflow events (`swg.*`) feed notifications, the live cockpit and the Oracle outbox. Oracle stays the master of items, costs and stock; SWG360 sends what happened on the floor through an idempotent outbox with retries.

## Run it locally

Requirements: Node 20+, pnpm 9, PostgreSQL 16.

```bash
pnpm install
cp apps/api/.env.example apps/api/.env          # set DATABASE_URL and secrets
pnpm db:push                                     # create the schema
pnpm db:seed                                     # demo data: Dammam plant, 17 users, projects, panels
pnpm --filter @swg360/api build && pnpm --filter @swg360/api start   # API on :3001
pnpm --filter @swg360/web dev                    # web on :4000
```

Open http://localhost:4000, pick the Dammam plant on the map and sign in.

With Docker (Docker Desktop on Windows, or Docker Engine with the compose plugin):

* **Windows:** double-click `start.bat`. It creates `.env` with random secrets on the first run, builds and starts the four containers (PostgreSQL, API, web, nginx), loads the demo plant into the empty database and opens http://localhost:8080. `stop.bat` stops it; the data stays in the Docker volume.
* **Any OS:**

```bash
cp .env.example .env            # set real secrets
docker compose up -d --build    # first start applies the schema and loads the demo plant
```

Then open http://localhost:8080. The images build from the repository root so `pnpm-lock.yaml` pins every dependency. To start again from a clean demo plant: `docker compose down -v` then `docker compose up -d`.

## Start a real plant

The demo plant is for showing the system. A real plant starts on an empty database, with no demo data and no demo sign-ins:

1. Set `SEED_DEMO=false` before the first start. On a server other people can reach, also set `SETUP_TOKEN`: the setup page then asks for that code, so nobody who finds the address first can create the administrator.
2. Open the site. While the database has no users it goes to the setup page (`/setup`): company and plant, working hours, the first administrator, and a starter library you can take or leave (9 bays with 16 workstations and 9 stock locations; 4 product families with their routings, 18 checkpoints and 2 test plans). The page closes for good once the plant exists.
3. Sign in and open **Administration**. Its first page lists what the plant still needs before the first real order (people, a sign-in for each role, customers and projects, an approved routing) and each line opens the place to fix it. Users, roles, module switches and the master data are managed from the same centre.

Locally: `pnpm db:push`, then start the API and the web app without `pnpm db:seed` and open http://localhost:4000. With Docker: `SEED_DEMO=false` in `.env`. On a server: [docs/deploy/HOSTINGER.md](docs/deploy/HOSTINGER.md), "Starting a real plant", which also covers a server that already shows the demo plant.

`node scripts/readiness.mjs --phase fresh` checks this start on an empty database over HTTP, and `--phase demo` checks the permission rules on the demo plant. CI runs both on every pull request.

## Demo users

All demo users sign in with password `Swg360!demo`; the signature PIN is `1234`. They exist only in the demo plant: a real plant has none of them (see "Start a real plant").

| Login | Role | Main screens |
|---|---|---|
| `admin@swg360.demo` | Super admin | Everything, users and roles |
| `plant.manager@swg360.demo` | Plant manager | Cockpit |
| `production.manager@swg360.demo` | Production manager | Cockpit |
| `planner@swg360.demo` | Planner | Orders and planning |
| `supervisor@swg360.demo` | Production supervisor | Station, WIP |
| `design.engineer@swg360.demo` | Design engineer | Records, data model |
| `quality.manager@swg360.demo` | Quality manager | NCRs, data books |
| `qc.inspector@swg360.demo` | QC inspector | Hold points, IQC, vision |
| `test.engineer@swg360.demo` | Test engineer | Test bay |
| `storekeeper@swg360.demo` | Storekeeper | Materials and IQC |
| `hse.officer@swg360.demo` | HSE officer | Permits, LOTO, alerts |
| `logistics@swg360.demo` | Logistics | Dispatch |
| `operator1@swg360.demo` … `operator3` | Operator (Arabic UI) | Station terminal only |
| `viewer@swg360.demo` | Viewer (client representative) | Read-only |

## The demo story

`pnpm demo:story` (or `node scripts/story.mjs [apiBase]`) drives the whole flow over the API on a fresh seed and checks 93 results. The last run is in `docs/demo-story-run.txt`.

1. Sign-in, factory scope and permissions
2. Release gate: a blocked order, then a released one with serials, QR codes and travelers
3. Build 26-04718: wrong breaker rejected by scan, torque out of tolerance and re-torqued, hold point released by QC
4. Build 26-04719
5. Permit to work, LOTO by two people, test bay safety
6. Routine tests to IEC 61439-1 clause 11: a failed continuity test opens an NCR and a hold, rework, retest
7. Factory acceptance test with punch list and witness signature
8. Data book compiled and released, digital passport published
9. Packing and dispatch with loading scans
10. Work in progress, andon, and a suspect copper lot held with every panel built from it
11. Traceability backward and forward
12. Engineering change through the data API, with audit
13. Oracle outbox and the cockpit

## The AI chat assistant

The assistant (`/assistant`, menu "AI chat assistant") is the one part of the system that talks to a service outside the plant. A person asks in plain words; a language model answers from 17 read-only readings of this system (the plan, the forecast, quality, materials, safety, one order, one job and so on), each run as the person asking, so what their account may not see is not read for them. Every answer names the screens it was read from.

- **Off by default.** Nothing is sent until the server holds `ASSISTANT_API_KEY` (the plant's own key at the model provider; `ASSISTANT_MODEL` defaults to `claude-opus-5-6`). Without a key the page says it is not connected and the rest of the system is unchanged. The plant's administrator can also switch it off in Administration → Modules, and the API then refuses every question.
- **What leaves the plant:** the question and the conversation before it, the asker's role, the time at the plant, the path of the screen it was asked from, and the readings the model asked for. A reading is what the screen itself shows, so it can carry names of people, customers and orders as they are recorded. **What does not:** the question is not stamped with the asker's name or the plant's name, and passwords, PINs, drawings, files and camera footage are never sent. The page says this before a question is typed ("What is sent").
- **Records:** conversations are kept in the plant's database for their asker alone; the audit log records that a question was asked, the model, the readings and the token counts, never the question's words.
- **Checks:** the unit tests, acceptance chapter 21 and the browser check `scripts/assistant-chat.mjs` run against a scripted stand-in for the model (`scripts/fake-model.mjs`), never against a provider: they prove the assistant's own rules (permissions, what is sent, what is kept, stopping, limits), not the quality of a model's answers. The first run against the real model is on a server with a key: [docs/deploy/HOSTINGER.md](docs/deploy/HOSTINGER.md), "The AI chat assistant".

## What is simulated in the demo

Oracle, CAD imports, test instruments, smart torque tools and cameras are simulated with realistic data. Their interfaces (integration endpoints, outbox messages, instrument types, vision ingest) are real and ready for the client's systems once the open decisions are made (Oracle EBS or Fusion, CAD tool, hosting).
