# Digital twin of the plant (level T1)
# التوأم الرقمي للمصنع

`/twin` shows the whole plant in 3D, and everything on it is a record of SWG360: each unit where it stands, the crew on it, the machines with the job on them, cranes, terminals, cameras, the HV cage, alerts. Nothing is drawn by hand for a demo and nothing is typed twice: change a record anywhere in SWG360 and the plant shows it within five seconds.

> **بالعربي باختصار:** شاشة `/twin` بتعرض المصنع كله 3D من نفس سجلات SWG360. عشان المصنع يظهر بمقاساته الحقيقية: افتح **مخطط المصنع** (مدير المصنع فقط) ثم **استيراد الرسم (DXF)**، ارفع رسم الـ layout المعتمد بعد حفظه من AutoCAD بصيغة DXF، راجع النتيجة ثم اضغط **استيراد**. لو مفيش رسم، عدّل المناطق بالسحب في نفس الشاشة واحفظ. لا يحتاج أي تغيير في الخادم.

Level **T1** means a live status twin: the geometry comes from the plant layout drawing and the state from the MES. It is not a photo-real scan of the site; the last section says how a scan is added on top.

---

## 1. What is on the floor, and the record behind it

| On the floor | Comes from | Shows |
|---|---|---|
| Areas (bays, shops, cages) | `Area` master data + the plant layout | name, m², crane capacity, units, people, steps running, what needs attention; figures of its own kind (kits waiting in the stores, copper work orders in the copper shop, test permit in the HV cage, FAT sessions, shipments in dispatch) |
| Units | `PanelUnit` + its position (`TwinObject`) | colour by status, job, progress or due date; hold light; progress bar; crew count. Drawn as what the unit is at that point of its route: kit of parts in the stores, open frame in mechanical, doors open in electrical, complete section after that, wrapped and then crated in dispatch |
| People | clock-ins and task bookings | each person on shift stands at the unit or machine of the current booking; without a booking, at the foot of the own area |
| Machines | `Machine` + production, downtime, maintenance | running, idle or down; the job on it and the queue behind it; next maintenance |
| Cranes | the crane capacity of the area and the crane's `Machine` record | the bridge over its bay with the capacity plate |
| Terminals | `Workstation` | running, planned or idle; open andon call |
| Cameras | AI vision cameras | where each camera is and what it covers (layer "Camera views") |
| HV cage | test runs and permits | fence, gate interlock and warning lamp; the floor lights up while a test is energised |
| Alerts | holds, material lot holds, NCRs, blocked steps, late units, FAT findings, andon, machine breakdowns, maintenance due, shortages, safety alerts, active permits, calibration due | a list sorted by severity; one click flies to the unit, machine, terminal or area |

A unit's position is kept: it takes the first free position of the area it enters and stays there until it is moved to the next area or a supervisor moves it. The client's units stay put and the crews come to them, so the position of a unit is a fact of the record, not an estimate.

**People are placed by task, nobody is tracked.** There are no tags or cameras behind the people on the floor: a person appears at the unit they are booked on because they scanned onto its step. The card of a person says so.

## 2. Using the screen

| | |
|---|---|
| Whole plant, Plan view, Go to an area | fixed views; the small plan at the bottom also takes clicks |
| Search | unit, job, project, machine, terminal, person, area or camera |
| Click anything | its card opens on the right with the live record and links to the traveler, genealogy, shop floor, equipment, labour tracking |
| Layers | labels, people, camera views, unit positions, fittings and signs, walls and roof, area colours, drawing lines; and what the unit colours mean (status, job, progress, due date) |
| Walk | first person at eye height: `W A S D` or arrows, drag to look, `Shift` faster, `Esc` to leave; on a tablet, the on-screen pad |
| Tour | the camera visits each area in turn |
| Replay a day | pick a day and play it: where each unit stood, moves between areas, steps started and finished, who worked on what, machine stops, andon, holds, tests. Drag the time line or click an event |
| Move unit | (supervisor) on the card of a unit: click a free position on the floor, or send it to another area by crane or trolley. The move is written to the unit's location history |
| Wall screen | full screen with the key figures, alerts and the tour. Open `/twin?tv=1` on the screen in the hall |

The viewer keeps its layer and colour choices in the browser.

## 3. The plant layout

The layout is data, not code: area rectangles in metres, how units stand in each area, where each machine and terminal stands, the building height. It lives on the twin scene of the factory.

- **Default layout.** Before any drawing is loaded, the areas follow the bay order of the client's layout and each one is sized from its m² in master data. The banner in the editor says so.
- **Layout editor** (`Plant layout`, needs `plant:write`, the factory administrator). Drag areas, size them by their handles or type exact metres, choose how units stand (two rows facing a centre aisle, one row, a short row at the side, none), place and turn machines and terminals. Areas snap to each other and to a grid; `Alt` moves freely. The editor shows the unit positions the change would give before anything is saved, and lists overlaps, objects left outside their area and areas that differ from their listed m² by more than 10 %. Undo, redo, discard, `Ctrl+S`.
- **Drawing import** (`Import drawing (DXF)` in the editor). See below.
- **Download DXF.** The current layout as a drawing in metres, to edit in CAD and import again.
- **Default layout.** Puts the built-in layout back.

Unit positions are 1 m apart in groups of six with a gap between groups; a full area or one without rows gives extra positions in its free end, so a unit is never left off the floor.

### Preparing the drawing

The importer reads **DXF** (ASCII, any version). In AutoCAD or any CAD program: `Save As` → DXF. A DWG file is refused with that advice.

1. **Areas.** Each area is a **closed polyline** with the area's **code** written inside it as text (`BAY-D`, `BAY-C`, `BAY-B`, `WH`, `CU`, `PLT`, `HVT`, `FAT`, `DSP`, `OFF`), or its name ("Warehouse", "Copper shop", "HV test cage"…). The innermost polyline around the text is taken. Alternatively draw the polyline on a layer named after the code. When two outlines match, the one whose area agrees with the m² in master data wins.
2. **Machines and terminals.** Write the code where it stands (`CU-BND-01`, `EL-WCT-01`, `FAS-BB`…), or insert a block named after the code. What the drawing does not place keeps its position relative to its area.
3. **Everything else** in model space (walls, columns, doors, grid lines) is kept as the grey drawing lines on the floor.
4. **Units** are taken from the drawing header (`$INSUNITS`), else from a note such as `UNITS: MM`, else from the size of the plan; they can also be chosen in the dialog.
5. The building outline is used when it encloses the areas; otherwise the plan is the bounding box of the areas.

The import is in two steps. **Check** reads the file and shows what it gives without saving: the plan, areas found and not found, machines placed, the units it read, warnings. **Import** saves it as the plant layout and keeps the file as an attachment of the scene. Files up to 20 MB. A sample is in [`sample-plant-layout.dxf`](sample-plant-layout.dxf).

## 4. API

All under `/api/v1/twin`, with the same sign-in as the rest of the API.

| | Permission | |
|---|---|---|
| `GET /twin` | `production:read` | the live state of the whole plant |
| `GET /twin/layout` | `production:read` | layout, unit positions of every area, drawing lines |
| `POST /twin/layout/preview` | `plant:write` | what a change would give; saves nothing |
| `PUT /twin/layout` | `plant:write` | save from the editor |
| `DELETE /twin/layout` | `plant:write` | back to the default layout |
| `POST /twin/layout/import?commit=false\|true&units=` | `plant:write` | read a DXF (multipart `file`); `commit=true` saves it |
| `GET /twin/layout/export` | `production:read` | the layout as DXF in metres |
| `POST /twin/units/:id/move` | `production:write` | `{ area, slot?, method? }`; a taken position answers 409 |
| `GET /twin/replay?date=YYYY-MM-DD` | `production:read` | one day for playback; a day that has not started answers 400 |

Code: `apps/api/src/modules/mes/twin.service.ts` (state, moves, replay), `twin.layout.ts` (layout model, default layout, unit positions, DXF import and export); web in `apps/web/src/components/twin/` and `apps/web/src/app/(platform)/twin/page.tsx`. The acceptance suite covers it in chapter 14 (`TWIN-01` … `TWIN-05`).

## 5. Demo data

The demo plant has units in every area so the twin is alive on first start: the plant load (jobs in mechanical, electrical and final assembly, units in FAT and dispatch, busbar sets through the copper shop, one machine breakdown) is added once by the demo flow, also to a demo database created by an earlier version. Set `DEMO_PLANT_LOAD=off` to skip it (`DEMO_FLOW=off` skips the whole demo flow). A database without the demo jobs is never touched.

## 6. How it runs in the browser

React Three Fiber on three.js. No textures, models or fonts are downloaded: every surface is a generated texture or a plain material and every label is ordinary HTML over the picture, so the screen works on a plant network without internet access. Geometry and materials are shared and repeated parts are instanced; the whole demo plant is about 110 000 triangles and renders on a tablet or an office PC without a graphics card.

## 7. From T1 to the real building

The twin is built so that better geometry can be dropped in without touching the binding:

1. **Approved layout drawing** (DXF) → true positions and sizes of every area, machine and terminal. Available now.
2. **Site scan** (laser or SLAM scanner, or a walk-through video for Gaussian splatting) → a model of the real building, shown under the live objects in place of the generated walls and floor. Needs the scan from site; the viewer side is a loader for the model file and its alignment to the layout.
3. **Equipment models** from the suppliers' CAD (STEP → glTF) in place of the generic machines.
4. **Live positions of people or trolleys** need a locating system on site (RTLS) and the consent rules of the personal data law; the twin shows positions by task until then.
