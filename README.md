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
| Plan | Orders and release gate (BR-01), WIP board, labour and capacity | `/production/orders`, `/cockpit/wip`, `/cockpit/labour`, `/cockpit/capacity` |
| Build | Station terminal and e-traveler: scan-to-verify, torque, wiring, checkpoints, hold points, andon | `/production/operations/*`, `/production/traveler/:panel` |
| Materials | IQC (accept, concession, reject), serials and lots, kits, shortages, receipts | `/quality/iqc/:id`, data API |
| Prove | Test bay and test runs, FAT with punch list and witness signature, NCRs with disposition and rework, holds with hold-trace | `/test/*`, `/quality/*` |
| Trace | Backward genealogy graph per panel, forward trace per lot or serial | `/trace/*` |
| Release | Data book (12 sections, printable), release with e-signature, public passport | `/databook/*`, `/passport/:token` |
| Ship | Shipments, loading scan (only released panels), dispatch | `/dispatch/*` |
| Safety and AI | Permits with signed approvals, LOTO by two people, camera alerts checked against permits, AI vision findings confirmed by a person | `/safety/*` |
| Data | Records browser for all 137 tables (filters, create, edit, related records, history), interactive data model and ERD | `/data/*` |
| Integration | Oracle outbox monitor, payload vs Oracle mapping, retry | `/integration/*` |
| Admin | Users and roles, notifications, notification rules | `/users`, `/rbac`, `/notifications` |

Every signature (hold point release, disposition, test certificate, FAT witness, data book release, permit approval) re-asks the user's PIN and stores a hashed record (21 CFR Part 11 style).

## Data model

One file, `tools/datamodel/model.py`, describes the whole model. `python3 tools/datamodel/gen.py` generates from it:

* the Prisma schema (`apps/api/prisma/schema.prisma`),
* the data dictionary in `docs/data-model/` (one page per domain),
* the registry used by the API and by the web screens (`registry.generated.json`).

13 domains, 137 tables, 1,409 columns, 447 relations, 81 value lists. The web app has an interactive ERD at **Data model** (`/data-model`).

| # | Domain | Tables |
|---|---|---|
| 1 | Platform, plant model and security | 15 |
| 2 | Workforce | 9 |
| 3 | Items, partners and orders (Oracle-mastered) | 13 |
| 4 | Engineering, documents and change | 12 |
| 5 | Manufacturing configuration | 15 |
| 6 | Production execution | 11 |
| 7 | Materials and inventory | 10 |
| 8 | Execution records and genealogy | 7 |
| 9 | Quality | 7 |
| 10 | Test, FAT, data book and dispatch | 14 |
| 11 | Safety (HSE) | 10 |
| 12 | AI vision and safety cameras | 6 |
| 13 | Privacy, integration and digital twin | 8 |

## Architecture

```
apps/api   NestJS 10 + Prisma 5 + PostgreSQL 16
           modules/mes      workflow services (production, quality, test, trace, databook, dispatch, safety, integration, kpi)
           modules/data     generic data API driven by the registry: /data/:resource (list, filters, options, stats, CRUD, audit)
           modules/auth     JWT + refresh, PIN for e-signatures, per-factory scope
           modules/rbac     44 permissions x 15 roles
           gateways         Socket.IO: live events per factory and per user
apps/web   Next.js 15 + React 19 + Tailwind + Radix + TanStack Query + i18next (en/ar)
tools/datamodel   the model and its generator
scripts/story.mjs end-to-end story over HTTP (93 checks)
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

Then open http://localhost:8080. The images build from the repository root so `pnpm-lock.yaml` pins every dependency. To start again from a clean demo plant: `docker compose down -v` then `docker compose up -d`. Set `SEED_DEMO=false` in `.env` for a real plant with no demo data.

## Demo users

All demo users sign in with password `Swg360!demo`; the signature PIN is `1234`. Change both before any real use.

| Login | Role | Main screens |
|---|---|---|
| `admin@swg360.demo` | Super admin | Everything, users and roles |
| `plant.manager@swg360.demo` | Plant manager | Cockpit |
| `production.manager@swg360.demo` | Production manager | Cockpit |
| `planner@swg360.demo` | Planner | Orders and release gate |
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

## What is simulated in the demo

Oracle, CAD imports, test instruments, smart torque tools and cameras are simulated with realistic data. Their interfaces (integration endpoints, outbox messages, instrument types, vision ingest) are real and ready for the client's systems once the open decisions are made (Oracle EBS or Fusion, CAD tool, hosting).
