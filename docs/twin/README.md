# Digital twin of the plant (levels T1 to T3)
# التوأم الرقمي للمصنع

`/twin` shows the whole plant in 3D, and everything on it is a record of SWG360: each unit where it stands, the crew on it, the machines with the job on them, cranes, terminals, cameras, the HV cage, alerts. Nothing is drawn by hand for a demo and nothing is typed twice: change a record anywhere in SWG360 and the plant shows it within five seconds.

> **بالعربي باختصار:** شاشة `/twin` بتعرض المصنع كله 3D من نفس سجلات SWG360. عشان المصنع يظهر بمقاساته الحقيقية: افتح **مخطط المصنع** (مدير المصنع فقط) ثم **استيراد الرسم (DXF)**، ارفع رسم الـ layout المعتمد بعد حفظه من AutoCAD بصيغة DXF، راجع النتيجة ثم اضغط **استيراد**. لو مفيش رسم، عدّل المناطق بالسحب في نفس الشاشة واحفظ. وعشان الشكل الحقيقي: افتح **النماذج ثلاثية الأبعاد** (مدير المصنع فقط) وارفع ملف GLB للمبنى أو لأي ماكينة، أو مسح للموقع بصيغة Gaussian Splat، ثم طابِقه على المخطط بنقطتين (القسم 4). لا يحتاج أي تغيير في الخادم. وزر **التنبؤ** يعرض الأيام القادمة على نفس الأرضية: متى ينتهي كل أمر، وأين سينتظر العمل، و**ماذا لو** (طاقم إضافي، وقت إضافي، توقف محطة، تأخر مواد، أمر جديد) قبل أن تغيّر أي شيء في المصنع (القسم 5).

The twin has three levels, all on the same floor. **T1** is the live status twin: the geometry comes from the plant layout drawing and the state from the MES. **T3** is the forecast: when every order will finish, and where work will wait. **T2** is the what-if scenario: the same forecast with a change tried out first (section 5). Real models of the building and the equipment and a scan of the site are laid over the floor as their files arrive (section 4); until then the system draws the building and the equipment itself.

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
| Layers | labels, people, camera views, unit positions, fittings and signs, walls and roof, area colours, drawing lines, 3D models, site scan; what the unit colours mean (status, job, progress, due date); and the picture quality |
| Heat map | the flame button, or "Colour the areas by" in the layers: **Load** colours each floor by how full it is (units standing in the area against its unit positions; machines running where an area has no positions), **Delays** by the share of its units that are late, on hold or blocked (machines down where it has no units). One colour from light to dark with the classes in the legend; the figure behind each colour is on the area's label and card |
| Measure | the ruler: click points on the floor for distances, close the shape for its area. The cursor catches on corners, edges, unit positions, machines and drawing lines (`Alt` places a point freely), `Backspace` takes the last point back, `Enter` closes the shape, and the plan coordinates of the cursor are shown. Type what the drawing says for the distance and the tool shows the difference and whether the two agree within half a metre, the limit for accepting a layout |
| Walk | first person at eye height: `W A S D` or arrows, drag to look, `Shift` faster, `Esc` to leave; on a tablet, the on-screen pad |
| Tour | the camera visits each area in turn |
| Replay a day or a week | pick a day and play it: where each unit stood, moves between areas, steps started and finished, who worked on what, machine stops, andon, holds, tests. Drag the time line or click an event. **Week** plays the seven days that end on the chosen day in one run: only the working hours are played, the nights between them are skipped, and the time line names each day |
| Forecast and What if | the days ahead on the same floor, and a change tried before it is made (section 5). `/twin?forecast=1` opens the twin on the forecast |
| Move unit | (supervisor) on the card of a unit: click a free position on the floor, or send it to another area by crane or trolley. The move is written to the unit's location history |
| Wall screen | full screen with the key figures, alerts and the tour. Open `/twin?tv=1` on the screen in the hall |
| My area | the twin of a department leader opens on their own area: an area the administrator gave them (Records → user scopes) comes first, then the area of the team they lead or work in, then the area of their production department. It is where the view starts, not a limit. "Whole plant" is one click away, and the layers hold the switch |
| Links | `/twin?unit=<serial>`, `/twin?machine=<code>` and `/twin?area=<code>` open the twin on that unit, machine or area, for a link in a message or a QR code on the floor |
| Picture quality | **Automatic** measures how fast the device draws and steps down by itself (fewer shadows, lower resolution, no site scan) and back up; **Full detail** and **Light, for tablets** fix it |

The viewer keeps its layer, colour and quality choices in the browser. What happens on the floor arrives as it happens over the live connection; if that connection is down the screen says so and reads every five seconds instead.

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

## 4. Real 3D models and the site scan

`3D models` (the factory administrator, `plant:write`) is where the real look of the plant comes in. Everything added here is shown **with** what the system draws or **in its place**, and stays bound to the same live records.

| What | File | How it is shown |
|---|---|---|
| The building | GLB | in place of the walls, roof and columns the system draws. Seen from above it is cut open at a height you set (3.5 m at first), so its roof does not hide the plant; walking inside, it is whole |
| A machine | GLB | in place of the machine the system draws, at the machine's own place on the layout: move the machine in the layout editor and its model moves with it. Status colour, label and selection stay |
| Any other object | GLB | stands on the plan where you put it (racks, a compressor, a transformer, a gate) |
| A scan of the site | Gaussian splats: `.ply`, `.spz`, `.splat`, `.ksplat`, `.sog` | lies over the plan under the live objects, cut open from above like the building; its opacity is set by a slider. It has its own layer, and the lightest picture leaves it out |

**Files.** A GLB is glTF 2.0 in one binary file, with Draco or Meshopt geometry and KTX2 textures if it uses them (the decoders are part of the app, nothing is fetched from the internet). CAD files (STEP, IGES, DWG, FBX, OBJ, RVT, IFC, SKP) are refused with the advice to convert them to GLB, which every CAD and 3D program exports or can be converted to; a `.gltf` with separate files is refused too. A PLY that is a point cloud or a mesh is refused: a site scan must be exported **as Gaussian splats** from the capture program. The server reads the content of every file, not only its name.

**Upload.** Files go up in parts and continue where they stopped if the connection breaks. A file may be up to `TWIN_MODEL_MAX_MB` megabytes (400 unless set otherwise); the server also refuses a file that would leave it with less than 512 MB of free disk. Files are kept with the other uploads (the `uploads` volume in Docker), so they survive updates and are part of its backup.

**Placement.** Every model has a place on the plan in metres (X to the east, Y to the south, height above the floor), a heading in degrees, and a scale:

- by numbers, and "the file is in m / cm / mm" for a model that was not drawn in metres;
- **which way is up**: Y up (the GLB standard), Y down (how most captured scans are stored: a new scan starts this way), Z up (CAD and survey files), or any angles;
- **Put it on the floor** lowers or lifts the model until its own floor lies on the floor of the plant (the lowest point of a model, the densest low layer of a scan);
- **Place with a click** puts the middle of the model where you click;
- **Lay on the plan with two points**, the way a scan is registered: click a point of the model that you can also find on the plan (a corner of the hall, the foot of a column, a survey mark), then where it belongs; then a second point as far away as you can, and where that belongs. The model is turned, moved and sized so that both land. The screen shows the two distances first: if they differ, the model is not in the unit you think, or the points are not the same points. "Keep the size" turns and moves it only.

Nothing is saved until **Save**; **Revert** puts the model back. The eye hides a model for everyone without removing it. **New file** replaces the file and keeps the placement, so a better export or a newer scan drops into the same place. Adding, changing and removing models are in the audit trail.

**A model that does not look right.** Lying on its side: choose the other "up". Far too large or too small: it is in millimetres or centimetres. Black or without colours: the GLB was exported without its materials. A scan that looks like fog: it was exported as a point cloud, not as splats. A building that hides the units near its walls: lower the cut height, or turn "Walls and roof" (the drawn ones) and the model on and off in the layers to compare.

**Samples**, to try all of this before the real files arrive, are in [`samples/`](samples): `sample-machine.glb` (a machine as a supplier would send it), `sample-building.glb` (a hall sized for the demo plant; upload it as the building and it fits as it is), `sample-scan.ply` (the north end of a bay as a capture program gives it, stored Y down and in the scanner's own frame: lay its red mark on the north-west corner of Bay D and its blue mark on the north-east corner). They are built from numbers by `node scripts/twin-samples.mjs`.

**Getting a scan.** A Gaussian splat scan comes from a walk-through video or a photo set of the real hall, processed by a capture program (for example Postshot, Polycam, Scaniverse or the open-source nerfstudio) and exported as Gaussian splats in PLY or SPZ. Start with one hall, not the whole site: the more splats, the heavier the picture, and a tablet in the light picture shows the plant without the scan. Put two marks on the floor that are also on the layout drawing before filming (two column feet will do), so the scan can be laid on the plan with two points. Laser and SLAM scanners give point clouds: those are converted to a mesh (GLB) or used to check the layout drawing, not shown as they are.

## 5. The days ahead: forecast (T3) and what-if (T2)

**Forecast** on `/twin` says, for every open order and every unit in work, when it will finish, and plays the coming days on the same floor. **What if** runs the same forecast with a change (one more crew, overtime, a stop, late material, a new order) and sets the two side by side. Reading the forecast and trying scenarios needs `production:read`.

### How the dates are worked out

- **The same engine as the Gantt.** Every station takes as many units at once as it has crews, in the working hours of the plant's shift pattern. It is loaded with every unit in work and with the orders that are still to be released (from their planned start).
- **Times from the plant's own records.** For each routing step, how long it really took against its standard time in the steps finished in the last 365 days, and the time that passes between one step and the next. With fewer than 30 finished steps the standard times are used, and the forecast says so.
- **How the plant works its day**, read from the same records: whether a step is split over two days or runs on after the shift to be finished, and whether work goes on through the break.
- **What holds work back today.** Active holds (they are taken to last as long as the plant's earlier holds did; nine working hours until three have been released), short material (until its promised date; five working days when there is none), the busbar set that is still in the copper shop, a machine that is down, and the FAT date booked with the customer: a unit does not start its FAT before that date.
- **One run with typical values** is the plan that is played and gives the *expected* finish. **200 more runs** (`TWIN_FORECAST_RUNS`, 20 to 1000) draw every time from the spread the records show and give each date its range: 1 run in 10 ends by the *early* date, 8 in 10 by the *safe* date. The range is then widened by how far past forecasts were off, so it also covers what no simulation knows (a crew that is short, a drawing that comes late).
- An order is **late** when its expected finish is after its planned end, and **at risk** when the expected finish is in time but the safe date is not. The percentage on an order is the share of runs that end late.

### The Forecast tab

| | |
|---|---|
| Key figures | orders on time, at risk and late; the last finish; days late in all; hours of work left |
| Bottleneck | the stations where units will wait longest for a free crew, with how loaded they are. Stations of one kind in one area share their work (a step goes to whichever is free first), so they count as one. The card says what one more crew there would give; **Try it** runs that as a scenario |
| Orders | expected finish, the range from early to safe, and the planned end on one line each. Open an order for its units; click a unit for its card (the dates, the chance of being late, the steps next in the plan) and the floor flies to it |
| What work waits for | a free crew, a hold, material, busbars, the booked FAT date: working hours for each |
| Booked FAT dates | how many of the units of each FAT will be ready by its date |
| What the forecast took for granted | every assumption in words, with the numbers behind it |
| How right it has been | see below |

**Playing the days ahead.** The time line runs from now to the last finish. Only working hours are played, at 5 minutes to 10 hours a second. Units move from area to area as their steps come up, crews stand at the unit their station works on, a machine that is down comes back when it is expected to, and the Events tab lists what is expected to happen, in order. Click an area for its load in the plan and a station for the figures of its group. The crews shown are those of the stations: the plan does not know who will be on shift on a given day.

### What if

A scenario is built from up to twelve changes:

| Change | |
|---|---|
| Crews at a station | one to three more, or one fewer where the station has more than one |
| Overtime | hours a day (up to 6), Saturdays worked, or both; in one area or in all; for 1 to 60 days (14 unless set) |
| A station or machine stopped | for a number of working days, from now |
| Material late for an order | the steps of the order that have not started wait that many days |
| A unit on hold, or a hold released | on hold for a number of days; or the hold it has now is released at once |
| Priority of an order | 1 to 5 |
| A new order | a product family and 1 to 12 units, with a start and a planned end if wanted; it is planned on the approved routing of the family |

**Run** shows everything above for the changed plant. Beside each key figure stands what it was as things stand, each order shows how many days it moved, and a switch plays either plan on the floor. Both are drawn with the same random numbers, so the difference between them is the change and not chance. A change that cannot be (a station that is not there, the last crew taken away, a unit that is not on hold) is refused with the reason.

**A scenario changes nothing in the plant**: no order, no date, no record. It is worked out and shown.

**Save** keeps a scenario under a name, with who kept it and the figures it gave. It needs the right to change or to release production (planners, supervisors, the plant manager); every reader of production sees the list. A kept scenario runs again on the plant as it is on that day. Keeping and removing one are in the audit trail.

### How right the forecast is

Two measures, both on the panel:

- **The backtest.** The forecast is rebuilt at past moments from only what was known then and set against the time the units really finished, beside what the plan at standard times would have said at the same moment: mean error in working hours, the share of forecasts that named the right day, and how often the safe date was kept. It runs once a day.
- **The record.** Every working morning, and whenever the forecast is opened, one forecast of each unit in work is kept for the day. When the unit finishes, each of them is set against the real finish. The record fills as the plant works.

### What it does not do

- **People are not planned one by one.** Capacity is the crews of each station in the plant's shift pattern. Absences, skills, and a crew shared between two stations are not in the plan; the range of each date covers them only as far as they showed in the past.
- A plant or a product family with no finished steps is forecast at standard times.
- Days for holds and for material without a promised date are assumptions; they are listed, with the orders they touch.
- The forecast plans the orders the plant has. It does not plan purchasing, and it does not change the schedule: a planner acts on what it shows.

`twin_scenarios` and `forecast_snapshots` are the two tables behind this. They are added when the API starts on an existing database, with nothing to run by hand.

## 6. API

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
| `GET /twin/replay?date=YYYY-MM-DD&days=` | `production:read` | one day for playback, or the `days` days ending on it (1 to 14; a week is 7) with the working hours of each; a day that has not started answers 400 |
| `GET /twin/forecast?play=1&fresh=1` | `production:read` | the forecast as things stand: orders, units, stations and their groups, bottleneck, waiting, booked FATs, assumptions. `play=1` adds the days ahead for the floor; `fresh=1` works it out again instead of using the one kept for a minute |
| `POST /twin/forecast` | `production:read` | `{ changes: [...], play? }`: a scenario, with the figures as things stand under `compare`. Saves nothing; a change that cannot be answers 400 with the reason |
| `GET /twin/forecast/accuracy?rerun=1` | `production:read` | the record of kept forecasts against real finishes, and the backtest |
| `GET /twin/scenarios` | `production:read` | the scenarios kept for the plant |
| `POST /twin/scenarios` | `production:write` or `production:release` | `{ name, note?, changes }`: checked, run and kept with its key figures |
| `DELETE /twin/scenarios/:id` | `production:write` or `production:release` | remove a kept scenario |
| `GET /twin/models` | `production:read` | the models with their placement, the size limit, the space they hold and the space left |
| `POST /twin/models/uploads` | `plant:write` | announce a file `{ name, size }`; answers the upload id and the part size |
| `POST /twin/models/uploads/:upload/parts?offset=` | `plant:write` | one part (multipart `chunk`) starting at byte `offset`; a part out of place answers 409 with the byte expected |
| `POST /twin/models/uploads/:upload/complete` | `plant:write` | `{ kind: building\|equipment\|object\|scan, machine?, name?, replaces? }`; the file becomes a model, or the new file of one |
| `DELETE /twin/models/uploads/:upload` | `plant:write` | give an upload up |
| `PATCH /twin/models/:id` | `plant:write` | placement and options: `x, y, z, rx, ry, rz, scale, visible, replace, opacity, cut, name, machine` |
| `DELETE /twin/models/:id` | `plant:write` | remove the model and its file |
| `GET /twin/models/:id/file` | `production:read` | the file, whole or in ranges (`Range`), kept by the browser until the file changes |

A change of a scenario is one of `{ kind: 'crew', station, delta }`, `{ kind: 'overtime', hours, saturday?, days?, area? }`, `{ kind: 'down', station | machine, days }`, `{ kind: 'delay', order, days }`, `{ kind: 'hold', unit, days }`, `{ kind: 'release', unit }`, `{ kind: 'priority', order, priority }`, `{ kind: 'order', family, quantity, start?, due? }`; stations, machines, orders and units are named by their code, order number or serial.

The live state (`GET /twin`) carries, on top of what it had: `load` and `delay` of every area (the figures of the heat map), `scene.home` (where this user's view opens, and why) and `models`.

Code: `apps/api/src/modules/mes/twin.service.ts` (state, moves, replay), `twin.layout.ts` (layout model, default layout, unit positions, DXF import and export), `twin-models.service.ts` (model files and placement), `schedule.engine.ts` (the finite-capacity engine that the Gantt and the forecast share), `forecast.service.ts` (calibration from the records, the runs, scenarios, the record and the backtest), `twin.forecast.ts` (the days ahead in the shape of a replay); web in `apps/web/src/components/twin/` and `apps/web/src/app/(platform)/twin/page.tsx`. The acceptance suite covers it in chapter 14 (`TWIN-01` … `TWIN-12`; the forecast, scenarios and accuracy are `TWIN-10` to `TWIN-12`).

## 7. Demo data

The demo plant has units in every area so the twin is alive on first start: the plant load (jobs in mechanical, electrical and final assembly, units in FAT and dispatch, busbar sets through the copper shop, one machine breakdown) is added once by the demo flow, also to a demo database created by an earlier version. Set `DEMO_PLANT_LOAD=off` to skip it (`DEMO_FLOW=off` skips the whole demo flow). A database without the demo jobs is never touched.

## 8. How it runs in the browser

React Three Fiber on three.js. Nothing is downloaded from the internet: every surface the system draws is a generated texture or a plain material, every label is ordinary HTML over the picture, and the real models and their decoders come from the plant's own server, so the screen works on a plant network without internet access. Geometry and materials are shared, repeated parts are instanced and parts of one material are drawn together (about 250 draw calls and 120 000 triangles for the whole demo plant), so it renders on a tablet or an office PC without a graphics card. The picture quality follows the device (section 2). Site scans are drawn by the Spark splat renderer (MIT licence), loaded only when a scan is shown; the Draco and Basis decoders for compressed GLB files are in `apps/web/public/twin` (Apache 2.0, see `THIRD-PARTY.txt` there; `node scripts/twin-decoders.mjs` copies them from the installed three.js after an upgrade).

## 9. From T1 to the real building

The twin is built so that better geometry drops in without touching the binding. The forecast and the scenarios (T3, T2) need nothing from the site: they work from the records the plant already keeps, and get better as more steps are finished. What is in place for the picture, and what each step still needs from the site:

1. **Approved layout drawing** (DXF) → true positions and sizes of every area, machine and terminal. In place (section 3); needs the approved drawing.
2. **Site scan** (a walk-through video or photo set for Gaussian splatting) → the real hall under the live objects. The place for it is built: upload, placement by two points, cut from above (section 4); needs the capture on site.
3. **Building and equipment models** from the architect's model and the suppliers' CAD (STEP or Revit → GLB) in place of the drawn building and machines. The place for them is built (section 4); needs the files.
4. **Live positions of people or trolleys** need a locating system on site (RTLS) and the consent rules of the personal data law; the twin shows positions by task until then.
