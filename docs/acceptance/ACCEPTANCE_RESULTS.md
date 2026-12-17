# SWG360 requirement acceptance run

Run 2026-12-17 18:02 UTC against `http://localhost:3001/api/v1`, job 14383. **374 of 374 checks passed**, covering 361 requirement IDs.

Each check drives the live API as the named role would and states the requirement IDs it proves (SOR sections, use cases, task steps, copper tasks, client answers Q-xx, alerts, reports, KPIs).

## 1. ERP release (INT-001) and production package

| Result | Requirement | Check | Evidence |
| --- | --- | --- | --- |
| PASS | SOR-17 UC-085 | An operator cannot post an ERP release | 403 Missing permission master:write |
| PASS | INT-001 UC-081 UC-001 PP-02 | A release with an unknown BOM item is refused whole | 400 Unknown item number(s) in the BOM: NOPE-1 |
| PASS | INT-001 UC-001 UC-081 PP-01 | Job 14383 released by ERP is accepted | {"duplicate":false,"messageId":"f9449cdb-7ab5-432b-a6bf-5a6a106c51e5","prifNo":"PRIF-0013","orders":[{"orderNo":"WO-14383-001","itemNo":"001","id":"9984eef4-240d-4d3d-aa66-fddc5381f69f","packageComple |
| PASS | INT-001 SOR-18 | The same release sent twice is recognised, not duplicated | {"duplicate":true,"messageId":"f9449cdb-7ab5-432b-a6bf-5a6a106c51e5","response":{"orders":[{"id":"9984eef4-240d-4d3d-aa6 |
| PASS | UC-002 Q-24 Q-25 | One work order per item number | WO-14383-001, WO-14383-002 |
| PASS | UC-002 | Work orders are numbered by job and item (WO-<job>-<item>) | WO-14383-001, WO-14383-002 |
| PASS | INT-001 UC-006 PP-02 | BOM received with every line | 25 lines |
| PASS | INT-001 UC-037 | Wire list received with the BOM | 30 wires |
| PASS | INT-001 UC-006 UC-084 | Routing assigned from the product configuration | RT-MV-SWG |
| PASS | INT-001 UC-062 | Quality requirements and CTQs bound through the ITP | ITP linked |
| PASS | INT-001 UC-011 UC-012 | Drawings and work instructions registered against the job | 13 documents, types WORK_INSTRUCTION/OTHER/WIRE_LIST/SCHEMATIC/GA/SLD |
| PASS | INT-001 CS-06 UC-041 | Name plate schedule received | 6 plates |
| PASS | INT-001 UC-005 | Production dates carried (planned start and end) | 2026-12-27 → 2027-01-21 |
| PASS | PP-01 UC-007 | The job waits for the supervisor’s package review | PACKAGE_REVIEW |
| PASS | CS-01 UC-045 Q-13 Q-19 | Copper work orders generated per item for busbar fabrication | CWO-14383-001 DCN-14383-001-BB1, CWO-14383-002 DCN-14383-002-BB1 |
| PASS | INT-001 UC-081 SOR-19.8 | Interface log keeps every inbound message | 100 messages in log |

## 2. Production preparation and release (PP-01..PP-11)

| Result | Requirement | Check | Evidence |
| --- | --- | --- | --- |
| PASS | SOR-17 UC-007 | An operator cannot approve the production package | 403 Missing permission prep:approve |
| PASS | SOR-17 SOR-19.5 | Approval with a wrong PIN is refused (signature re-authentication) | 401 Signature PIN is not correct |
| PASS | PP-03 UC-007 | Supervisor approves the production package with PIN | 201 Created |
| PASS | PP-04 UC-007 Q-04 | Material requests raised to the warehouses | MR-M-0019, MR-S-0019 |
| PASS | SOR-17 | An operator cannot confirm warehouse availability | 403 Missing permission prep:write |
| PASS | PP-05 PP-06 PP-07 PP-08 Q-02 | Warehouse coordinator confirms availability line by line | 2 request(s) |
| PASS | PP-09 UC-007 | Material planner evaluates availability | 201 Created |
| PASS | PP-09 Q-02 WH-05 | Short Material Report raised for the missing quantity | 5 short |
| PASS | PP-09 RPT-SMR | Short Material Report lists the job | 2 rows |
| PASS | PP-11 UC-007 Q-30 SOR-18 | Release is BLOCKED while material is short (failed check blocks) | 409 Readiness criteria are not met ["Steel and material availability confirmed, no open shortage"] |
| PASS | PP-10 CS-20 | Material planner records the Purchase Request and ETA | 201 Created · ACTION_ASSIGNED |
| PASS | PP-10 | Shortage resolved when the material arrives | 201 Created |
| PASS | PP-11 UC-007 UC-002 | Readiness approved with PIN and the work order released | 201 Created |
| PASS | UC-002 UC-004 | Work order status follows (RELEASED) | RELEASED |
| PASS | Q-24 Q-31 UC-074 | Serial generated from job and item (e.g. 12579M001) | 14383M001 |
| PASS | Q-32 UC-074 | Unit carries the ERP tag of its item | ACC-14383-SG-301 |
| PASS | UC-007 | Release gate shows every check passed | 10 checks passed: Routing approved, Design BOM released from CAD, Drawings approved for construction (customer code 1 or 2), Inspection and test plan approved, Test plan approved, Production package approved by the Production Supervisor, Material availability  |
| PASS | Q-34 UC-002 | Material exchange between work orders requested | 201 Created · REQUESTED |
| PASS | Q-34 SOR-17 | Only material planning can approve the exchange | 403 Missing permission prep:approve |
| PASS | Q-34 | Material planner approves the exchange | 201 Created |
| PASS | UC-002 SOR-18 | A work order can be put on hold with a reason | 201 Created |
| PASS | UC-008 SOR-6.2 | Parallel streams start together after release (power cell, LV box, ...) | PCA-03, LVC-03 |

## 3. Customer tag and operator preparation (OP-01..OP-04)

| Result | Requirement | Check | Evidence |
| --- | --- | --- | --- |
| PASS | IQI-01 Q-30 UC-028 UC-043 | IQI cannot start before manufacturing is complete | 409 Manufacturing is not complete (IQI-01) ["PCA-03 Assemble power cell structure and mechanical components (PCA-03, PCA-04): ready","PCA-05 Scan traceable components and record genealogy (PCA-05, PCA-06): waiting","PCA-07 Power cell CTQ verification and approval (PCA-07, PCA-08): waiting","LVC-03 Assemble LV compartment box and structural components (LVC-03, LVC-04): ready","LVC-05 Verify LV comp |
| PASS | Q-33 UC-074 | A unit cannot start before quality adds the customer tag | 409 Quality must add the customer tag before the unit starts ["14383M001: customer tag not confirmed by quality"] |
| PASS | Q-32 | A customer tag already used on another unit is refused | 409 Tag G26-002-SG-134 is already on unit 12590M004 |
| PASS | Q-32 Q-33 UC-074 | Quality adds the customer tag (one complete unit) | 201 Created · 14383M001 |
| PASS | OP-01 PCA-01 UC-010 UC-002 | Operator logs in; the station terminal lists the released power cell work with its job and work order | MEC-03: WO-14383-001 14383M001 op 10 |
| PASS | LVC-01 UC-022 UC-008 | The LV compartment work order reaches the same bay in parallel | MEC-03: op 40 LVC-03 |
| PASS | OP-02 OP-03 OP-04 UC-011 | Operator cannot start before reviewing documents, tools and safety | 409 Operator preparation is not complete (OP-01..OP-04) ["Review the drawings, work instructions and CTQs","Verify tools and calibration","Acknowledge safety notices and PPE"] |
| PASS | OP-02 PCA-02 LVC-02 AFL-02 UC-011 UC-012 UC-087 | Pre-check shows drawings, work instructions and CTQs at the point of use | 6 documents (DRAWING, WORK_INSTRUCTION, CTQ_LIST, WIRE_MARKER_TABLE, NAMEPLATE_SCHEDULE, TORQUE_CHECKLIST), 3 safety notices |
| PASS | OP-03 UC-090 Q-07 QA-30 | A tool with expired calibration is refused (TW-0304) | 409 Only calibrated tools may be used ["TW-0304 Torque wrench 20–100 Nm: calibration overdue"] |
| PASS | OP-02 OP-03 OP-04 UC-011 | Preparation recorded for the shift: documents reviewed, calibrated tools verified, safety acknowledged | 5 valid tools, 3 notices acknowledged |
| PASS | OP-05 UC-003 UC-010 | After preparation the operator starts production; time tracking begins | 201 Created |

## 4. Manufacturing: power cell, LV box, front line, electrical, wiring, final (PCA..ST)

| Result | Requirement | Check | Evidence |
| --- | --- | --- | --- |
| PASS | Q-03 UC-008 | Power cell, LV compartment and front line are not fixed stations: the unit stays in its bay and crews come to it | 9 steps, all in MECHANICAL |
| PASS | UC-088 MES-09 ALERT-STOP | Operator raises an andon call | 201 Created · OPEN |
| PASS | UC-088 | Supervisor acknowledges the andon | 201 Created · ACKNOWLEDGED |
| PASS | UC-088 | Andon resolved | 201 Created · RESOLVED |
| PASS | UC-019 UC-003 | Operation paused with a waiting reason | 201 Created |
| PASS | UC-003 | Operation resumed | 201 Created |
| PASS | PCA-03 PCA-04 UC-020 UC-021 UC-014 | PCA-03, PCA-04 completed with its evidence | Assemble power cell structure and mechanical components by operator3 |
| PASS | PCA-05 UC-003 | PCA-05 started by operator3 at MEC-03 |  |
| PASS | UC-021 UC-024 UC-075 PCA-05 ME-34 | Scanning the wrong component is blocked | REJECTED |
| PASS | PCA-05 PCA-06 UC-020 UC-021 UC-014 | PCA-05, PCA-06 completed with its evidence | Scan traceable components and record genealogy by operator3 |
| PASS | PCA-07 UC-003 | PCA-07 started by operator3 at MEC-03 |  |
| PASS | UC-013 UC-025 UC-062 PCA-07 ME-36 | Mechanical CTQ failure is recorded (Power cell CTQ: shutters, racking, interlocks and earthing) | FAIL |
| PASS | Q-30 UC-013 UC-025 SOR-18 | A failed mechanical CTQ BLOCKS completion and the next step | 409 Operation cannot be completed ["Power cell CTQ: shutters, racking, interlocks and earthing: FAIL"] |
| PASS | PCA-07 PCA-08 UC-020 UC-021 UC-014 | PCA-07, PCA-08 completed with its evidence | Power cell CTQ verification and approval by operator3 |
| PASS | UC-017 LVC-09 AFL-09 | Next department is not released before the stage approval |  |
| PASS | UC-016 SOR-17 | An operator cannot approve their own stage | 403 Missing permission production:approve |
| PASS | UC-016 SOR-17 | Stage approval needs the approver’s PIN | 401 Signature PIN is not correct |
| PASS | PCA-07 PCA-08 UC-016 UC-017 | PCA-07 approved by the mechanical leader | 201 Created |
| PASS | LVC-03 UC-003 | LVC-03 started by operator3 at MEC-03 |  |
| PASS | LVC-03 LVC-04 UC-020 UC-022 UC-014 | LVC-03, LVC-04 completed with its evidence | Assemble LV compartment box and structural components by operator3 |
| PASS | LVC-05 UC-003 | LVC-05 started by operator3 at MEC-03 |  |
| PASS | UC-064 LVC-05 | A self-inspection step cannot complete before the operator records the self-inspection | 409 Operation cannot be completed ["Self-inspection: LV box complete, fixings tight, gland plate fitted, no debris not recorded","Self-inspection not recorded: the operator who did the work records the self-inspection checklist first"] |
| PASS | LVC-05 LVC-06 UC-020 UC-022 UC-014 | LVC-05, LVC-06 completed with its evidence | Verify LV compartment completion and record genealogy by operator3 |
| PASS | UC-064 LVC-05 LVC-06 | Self-inspection recorded by the operator who did the work (LVC-05) | 1 result(s) by operator3 |
| PASS | LVC-07 UC-003 | LVC-07 started by operator3 at MEC-03 |  |
| PASS | LVC-07 LVC-08 LVC-09 UC-020 UC-022 UC-014 | LVC-07, LVC-08, LVC-09 completed with its evidence | LV compartment CTQ verification, approval and release to wiring by operator3 |
| PASS | LVC-07 LVC-08 LVC-09 UC-016 UC-017 | LVC-07 approved by the mechanical leader | 201 Created |
| PASS | AFL-01 UC-023 UC-017 | Front line receives the compartment only after the power cell and LV box are approved | PCA-07 APPROVED, LVC-07 APPROVED |
| PASS | AFL-03 UC-003 | AFL-03 started by operator3 at MEC-03 |  |
| PASS | AFL-03 AFL-04 UC-020 UC-023 UC-014 | AFL-03, AFL-04 completed with its evidence | Assemble enclosure components and mechanical accessories by operator3 |
| PASS | AFL-05 UC-003 | AFL-05 started by operator3 at MEC-03 |  |
| PASS | AFL-05 AFL-06 UC-020 UC-023 UC-014 | AFL-05, AFL-06 completed with its evidence | Install doors, hinges, covers and mounting hardware by operator3 |
| PASS | AFL-08 UC-003 | AFL-08 started by operator3 at MEC-03 |  |
| PASS | AFL-08 AFL-07 AFL-09 UC-020 UC-023 UC-014 | AFL-08, AFL-07, AFL-09 completed with its evidence | Complete front line and hand over to electrical by operator3 |
| PASS | AFL-08 AFL-07 AFL-09 UC-016 UC-017 | AFL-08 approved by the mechanical leader | 201 Created |
| PASS | PX-09 OP-02 UC-026 | operator2: torque checklist retrieved with the drawings before busbar work | DRAWING, WORK_INSTRUCTION, CTQ_LIST, WIRE_MARKER_TABLE, NAMEPLATE_SCHEDULE, TORQUE_CHECKLIST |
| PASS | PX-01 UC-003 | PX-01 started by operator2 at FAS-BB |  |
| PASS | PX-01 UC-020 UC-014 | PX-01 completed with its evidence | Install busbars by operator2 |
| PASS | PX-02 UC-003 | PX-02 started by operator2 at FAS-BB |  |
| PASS | PX-02 PX-03 UC-039 Q-12 | CTs installed with serials, spacing and polarity recorded | CTW-02054, CTW-02053, CTW-02052 |
| PASS | PX-02 PX-03 UC-020 UC-014 | PX-02, PX-03 completed with its evidence | Install CTs, verify spacing and alignment, record serials by operator2 |
| PASS | PX-11 UC-003 | PX-11 started by operator2 at FAS-BB |  |
| PASS | PX-10 Q-07 QA-30 ME-38 UC-027 UC-090 | Torque with an expired-calibration wrench is refused | 409 TW-0304 is out of calibration (due 2026-12-14) and cannot be used |
| PASS | PX-13 Q-05 Q-28 UC-026 ME-37 | Torque below tolerance is judged FAIL (value entered by hand) | 61.5 Nm vs 70 Nm → FAIL |
| PASS | PX-14 Q-06 Q-30 SOR-18 UC-026 | The step cannot complete until the joint is re-torqued | 409 Operation cannot be completed ["Torque BB-J05 not in tolerance (61.5 Nm)"] |
| PASS | PX-12 PX-15 UC-026 Q-05 | Torque checklist complete: every joint has its reading, wrench and result (entered by hand, client answer 5) | 13 readings on 12 joints, 1 re-torqued |
| PASS | PX-11 PX-09 PX-10 PX-12 PX-13 PX-14 PX-15 UC-020 UC-026 UC-014 | PX-11, PX-09, PX-10, PX-12, PX-13, PX-14, PX-15 completed with its evidence | Torque tightening sequence against the checklist by operator2 |
| PASS | EA-02 OP-02 UC-011 UC-037 | operator1: drawings, work instructions, wire marker table and CTQs reviewed before electrical work | DRAWING, WORK_INSTRUCTION, CTQ_LIST, WIRE_MARKER_TABLE, NAMEPLATE_SCHEDULE, TORQUE_CHECKLIST |
| PASS | EA-01 OP-01 UC-010 UC-032 | Electrical operator logs in; the electrical station lists the assigned job, work order and working area | DEV-02: WO-14383-001 14383M001 op 130 |
| PASS | EA-03 UC-003 | EA-03 started by operator1 at DEV-02 |  |
| PASS | EA-03 UC-032 UC-034 UC-014 | EA-03 completed with its evidence | Verify electrical components by barcode scan by operator1 |
| PASS | EA-04 UC-003 | EA-04 started by operator1 at DEV-02 |  |
| PASS | UC-013 UC-042 UC-062 EA-04 | Electrical CTQ failure is recorded (Electrical CTQ: device ratings, positions and labels match the drawing) | FAIL |
| PASS | Q-30 UC-013 UC-042 SOR-18 | A failed electrical CTQ BLOCKS completion and the next step | 409 Operation cannot be completed ["Electrical CTQ: device ratings, positions and labels match the drawing: FAIL"] |
| PASS | EA-04 EA-05 UC-032 UC-034 UC-014 | EA-04, EA-05 completed with its evidence | Assemble electrical devices in the compartment by operator1 |
| PASS | WC-01 UC-003 | WC-01 started by operator1 at WIR-04 |  |
| PASS | WC-01 WC-02 UC-032 UC-035 UC-037 UC-014 | WC-01, WC-02 completed with its evidence | Prepare cables, crimp terminals and cut wires per the wire marker table by operator1 |
| PASS | WC-03 UC-003 | WC-03 started by operator1 at WIR-04 |  |
| PASS | WC-03 WC-04 WC-05 UC-035 UC-037 | Wiring recorded circuit by circuit with the marker check (CONTROL, HARNESS_TOC, HARNESS_MOC, HARNESS_CT) | 4 wiring records |
| PASS | WC-03 WC-04 WC-05 UC-032 UC-035 UC-037 UC-014 | WC-03, WC-04, WC-05 completed with its evidence | Prepare harnesses including TOC, MOC and CT harnesses by operator1 |
| PASS | DA-01 UC-003 | DA-01 started by operator1 at FAS-WR |  |
| PASS | DA-01 UC-032 UC-036 UC-014 | DA-01 completed with its evidence | Install door components by operator1 |
| PASS | DA-02 UC-003 | DA-02 started by operator1 at FAS-WR |  |
| PASS | DA-02 UC-032 UC-036 UC-041 UC-014 | DA-02 completed with its evidence | Install panel name plates on doors by operator1 |
| PASS | DA-03 UC-003 | DA-03 started by operator1 at FAS-WR |  |
| PASS | DA-03 DA-04 DA-05 UC-035 UC-036 | Wiring recorded circuit by circuit with the marker check (DOOR, LIGHTING) | 2 wiring records |
| PASS | DA-03 DA-04 DA-05 UC-032 UC-036 UC-014 | DA-03, DA-04, DA-05 completed with its evidence | Door and lighting wiring, verify door assembly by operator1 |
| PASS | UC-064 DA-03 DA-04 DA-05 | Self-inspection recorded by the operator who did the work (DA-03) | 1 result(s) by operator1 |
| PASS | PX-04 UC-003 | PX-04 started by operator1 at FAS-WR |  |
| PASS | PX-04 PX-05 PX-06 PX-07 UC-032 UC-038 UC-040 UC-014 | PX-04, PX-05, PX-06, PX-07 completed with its evidence | Interconnection wiring, patch panels, fiber and communication cables by operator1 |
| PASS | PX-08 UC-003 | PX-08 started by operator1 at FAS-WR |  |
| PASS | PX-08 UC-038 UC-040 Q-30 | A failed wiring verification blocks completion | 409 Operation cannot be completed ["No interconnection or communication wiring verified","FIBER FIB-01 failed verification"] |
| PASS | PX-08 | Wiring failure recorded |  |
| PASS | PX-05 PX-06 PX-07 PX-08 UC-035 UC-038 UC-040 | Wiring recorded circuit by circuit with the marker check (INTERCONNECTION, FIBER, CAT6, RG58, ARC_FLASH, PATCH_PANEL) | 7 wiring records |
| PASS | PX-08 UC-032 UC-038 UC-040 UC-014 | PX-08 completed with its evidence | Verify interconnection completion by operator1 |
| PASS | PX-16 UC-003 | PX-16 started by operator1 at FAS-WR |  |
| PASS | PX-16 UC-032 UC-039 UC-014 | PX-16 completed with its evidence | Identify CTs and apply identification markings by operator1 |
| PASS | PX-19 UC-003 | PX-19 started by operator1 at FAS-WR |  |
| PASS | PX-17 PX-18 PX-19 UC-035 UC-039 | Wiring recorded circuit by circuit with the marker check (CT, GROUNDING) | 2 wiring records |
| PASS | PX-19 PX-17 PX-18 UC-032 UC-039 UC-014 | PX-19, PX-17, PX-18 completed with its evidence | CT wiring, grounding termination and verification by operator1 |
| PASS | PX-20 UC-003 | PX-20 started by operator3 at FAS-ME |  |
| PASS | PX-20 UC-020 UC-014 | PX-20 completed with its evidence | Complete final mechanical assembly and heat shrink by operator3 |
| PASS | PX-21 UC-003 | PX-21 started by operator1 at FAS-WR |  |
| PASS | PX-21 UC-032 UC-041 UC-014 | PX-21 completed with its evidence | Install final panel name plates by operator1 |
| PASS | EA-02 OP-02 UC-011 UC-037 | operator5: drawings, work instructions, wire marker table and CTQs reviewed before electrical work | DRAWING, WORK_INSTRUCTION, CTQ_LIST, WIRE_MARKER_TABLE, NAMEPLATE_SCHEDULE, TORQUE_CHECKLIST |
| PASS | PX-22 UC-003 | PX-22 started by operator5 at FAS-WR |  |
| PASS | PX-22 Q-11 Q-30 UC-041 | A wrong name plate blocks the step and Quality/Engineering are told to correct it | 409 Operation cannot be completed ["Name plate Unit rating plate: accuracy not verified","Name plate Earthing switch label: accuracy not verified","Name plate CT identification plate: accuracy not verified","Name plate Feeder designation: accuracy not verified","Name plate Breaker compartment door: accuracy not verified","Name plate LV compartment door: accuracy not verified"] / Name plate Feeder  |
| PASS | PX-22 UC-032 UC-041 UC-014 | PX-22 completed with its evidence | Verify name plate accuracy by operator5 |
| PASS | ST-01 UC-003 | ST-01 started by operator5 at FIN-01 |  |
| PASS | ST-03 UC-016 UC-043 | Hold point cannot complete without QC verification | 409 Operation cannot be completed ["Hold point: QC verification required"] |
| PASS | ST-03 SOR-17 | An operator cannot sign the QC hold point | 403 Missing permission quality:write |
| PASS | ST-03 UC-043 UC-016 UC-063 | Quality inspector verifies CTQs and traceability at the hold point (PIN) | VERIFIED signature by qc.inspector@swg360.demo, record hash 857022d7584f |
| PASS | ST-01 ST-02 ST-03 UC-032 UC-043 UC-044 UC-014 | ST-01, ST-02, ST-03 completed with its evidence | Scan completed assembly, verify identity, CTQs and traceability by operator5 |
| PASS | UC-020 UC-032 SOR-19.3 | All 27 manufacturing operations completed in the client’s sequence |  |
| PASS | SOR-12.2 UC-013 | Inspection results captured per operation | 11 checkpoint results |
| PASS | UC-019 CO-17 SOR-12.2 | Operator time captured per operation (task timestamps) | 28 labour bookings |
| PASS | UC-024 UC-061 PCA-06 EA-05 | Fitted components are consumed from stock against the work order (material ledger) | 4 components fitted, 4 issue-to-WIP postings |
| PASS | ST-02 UC-031 UC-044 UC-076 PCA-06 LVC-06 AFL-07 EA-05 WC-05 | Genealogy: every step keeps its operator, workstation and start and finish times; every fitted part its serial and installer | 27 steps on 7 workstations, 4 parts |
| PASS | UC-015 UC-086 | Completion alerts: leaders, supervisors and planners are told when the mechanical and electrical work on the unit is complete | 14383M001: Electrical work complete / 14383M001: Mechanical work complete |
| PASS | UC-015 LVC-09 AFL-09 | The role named on a routing step is told when that step completes (LV box release, front line hand-over) | 14383M001 LVC-07 complete / 14383M001 AFL-08 complete |
| PASS | ME-41 ME-42 UC-030 | Department leader raises a snag | 201 Created · OPEN |
| PASS | ME-42 UC-030 | Snag closed |  |
| PASS | UC-018 AS-31 | Shift handover written | 201 Created · OPEN |
| PASS | UC-018 | Handover acknowledged by the next shift |  |

## 5. Integrated quality inspection (IQI-01..IQI-09)

| Result | Requirement | Check | Evidence |
| --- | --- | --- | --- |
| PASS | UC-043 UC-028 Q-30 | Testing cannot start while assembly or inspection steps are still open | 409 1 assembly operation(s) still open |
| PASS | IQI-01 IQI-02 UC-063 | QC starts the integrated quality inspection | 201 Created |
| PASS | IQI-03 IQI-04 IQI-05 IQI-06 IQI-07 UC-063 | Every IQI checklist item recorded | 13 items |
| fixture | FIXTURE | Time-shift fixture used: IQI started 100 min ago | set through SWG_PG |
| PASS | IQI-08 AS-17 ME-45 UC-065 | Inspection photograph attached as evidence | 201 Created |
| PASS | IQI-08 UC-063 | Inspector decides with PIN | 201 Created |
| PASS | IQI-09 SOR-17 QA-16 UC-066 | The inspector cannot approve their own inspection | 403 Missing permission quality:approve |
| PASS | IQI-09 UC-066 | Quality Supervisor approves the unit for FAT | {"ok":true,"status":"APPROVED_FOR_FAT"} |

## 6. FAT-1, corrective action, FAT-2 with the family FAT database (FAT, CA)

| Result | Requirement | Check | Evidence |
| --- | --- | --- | --- |
| PASS | Q-21 Q-23 UC-071 UC-062 UC-084 QA-26 | FAT database per product family with CTQs (MV switchgear) | 9 tests |
| PASS | IEC-62271-200 §8 Q-23 | FAT database covers the IEC 62271-200 routine tests | CTQ-3 Insulation resistance 5 kV DC / CTQ-2 Protection relay secondary injection / CTQ-1 CT polarity and ratio / 8.101 Mechanical operation and interlocks / 8.6 Design and visual checks / 8.5 Tightnes |
| PASS | FAT-01 UC-071 | FAT-1 scheduled with the customer witness | 201 Created · SCHEDULED |
| fixture | FIXTURE | Time-shift fixture used: FAT-1 started 150 min ago | set through SWG_PG |
| PASS | Q-23 UC-071 IEC-62271-200 §8 | FAT PASS is refused until the FAT test results are recorded | 409 Record the FAT test results first ["14383M001: no passed run of TP-62271-MV (FAT database — MV switchgear (IEC 62271-200 routine tests))"] |
| PASS | SOR-17 MES-19 | High-voltage tests are refused without an active permit | 409 High-voltage tests need an active HV test permit (permit to work) |
| PASS | MES-19 SOR-17 | HV test permit approved, isolation verified and activated | PTW-0005 |
| PASS | QA-25 SOR-19.4 | A test run cannot be signed with results missing | 409 Results missing ["8.2 Power-frequency withstand, main circuit 28 kV 1 min","8.3 Dielectric test on auxiliary circuits 2 kV 1 min","8.4 Measurement of main circuit resistance","8.6 Design and visual checks","8.101 Mechanical operation and interlocks","CTQ-1 CT polarity and ratio","CTQ-2 Protection relay secondary injection","CTQ-3 Insulation resistance 5 kV DC"] |
| PASS | QA-25 UC-069 UC-067 UC-062 SOR-12.3 | Out-of-limit FAT value is judged FAIL and opens an NCR that holds the unit | CTQ-3 = 600 MΩ → NCR-0024 |
| PASS | QA-25 | The failed run closes as FAILED with no certificate | {"status":"FAILED","certificateNo":null,"panelStatus":"ON_HOLD"} |
| PASS | Q-30 SOR-18 | Retest is refused while the unit is on hold | 409 Panel is on hold: HLD-0001 |
| PASS | UC-068 UC-067 QA-23 Q-06 Q-08 | Test NCR reworked on its own order and closed; the hold is released | {"ok":true,"holdsReleased":1} |
| PASS | QA-25 QA-27 UC-071 | Retest passes; results signed and certificate issued | {"status":"PASSED","certificateNo":"TC-14383M001-2","panelStatus":"TESTED"} |
| PASS | FAT-02 UC-071 | Witnessed FAT result recorded after the tests | 201 Created |
| PASS | FAT-02 UC-072 ME-41 | FAT finding recorded with the department that corrects it | 201 Created · OPEN |
| PASS | FAT-02 UC-071 | FAT-1 closed and witnessed (passed with a finding) | PASSED_WITH_PUNCH |
| PASS | CA-01 FAT-03 Q-06 Q-30 UC-072 UC-073 | FAT-2 cannot be scheduled before corrective action is verified | 409 Corrective actions are not complete and verified ["Finding 1: open"] |
| PASS | CA-01 UC-072 UC-068 | Department records the corrective action | 201 Created · ACTION_DONE |
| PASS | CA-02 QA-20 UC-068 UC-072 | Quality verifies the corrective action | 201 Created · VERIFIED |
| PASS | FAT-03 UC-073 | FAT-2 scheduled | 201 Created · SCHEDULED |
| PASS | FAT-03 UC-073 UC-072 | FAT-2 closes all findings and the customer accepts | PASSED |
| PASS | FAT-03 UC-009 | Unit status follows (FAT passed) | FAT_PASSED |

## 7. NCR, disposition and rework

| Result | Requirement | Check | Evidence |
| --- | --- | --- | --- |
| PASS | UC-067 UC-069 QA-21 | Quality raises an NCR against the unit | 201 Created · NCR-0025 |
| PASS | Q-22 UC-067 SOR-17 | Only the Quality Manager can approve the NCR disposition | 403 Missing permission quality:approve |
| PASS | Q-22 UC-067 | Quality Manager approves the disposition (rework) with PIN | 201 Created |
| PASS | Q-08 UC-029 UC-068 | Rework runs on a separate work order linked to the parent work order | RW-0007 → order 3e843119 |
| PASS | Q-08 | Rework cost is charged to the parent work order | WO-14383-001-RW2 parent WO-14383-001 |
| PASS | UC-029 UC-068 | Rework completed and recorded | 201 Created |
| PASS | UC-067 UC-029 QA-23 | NCR closed by the Quality Manager | 201 Created |

## 8. Data book, shipping and archive (SH-01..SH-04)

| Result | Requirement | Check | Evidence |
| --- | --- | --- | --- |
| PASS | SH-01 | Shipping preparation opened after FAT | 201 Created · IN_PROGRESS |
| PASS | SH-03 Q-30 | Shipping release is blocked while steps are open | Temporary interconnections not removed (SH-01); Fastening forms and installation hardware: missing; Packing list: missing; Quality documents (Manufacturing Record extract): missing |
| PASS | SH-02 | Shipping kit checked item by item | 96 items |
| PASS | SH-03 UC-080 | No shipping release before the Manufacturing Record is released | 409 Not ready for shipment ["Manufacturing Record not released by the Quality Manager"] |
| PASS | UC-080 SH-04 Q-26 UC-087 | Manufacturing Record (data book) compiled from the live records | 201 Created |
| PASS | IEC-62271-200 UC-080 | Routine test section names IEC 62271-200 for MV | Routine test report (IEC 62271-200) |
| PASS | SOR-17 UC-080 | Only the Quality Manager can release the Manufacturing Record | 403 Missing permission quality:approve |
| PASS | UC-080 SH-04 | Quality Manager releases the Manufacturing Record | 201 Created |
| PASS | AS-28 EL-42 UC-078 | Product QR passport opens without login | 14383M001 · tag ACC-14383-SG-301 · 4 device serials · published 2026-12-17 |
| PASS | SOR-17 QA-36 | Data book carries the e-signature trail | 13 signatures |
| PASS | SH-03 | Unit released for shipment | 201 Created |
| PASS | SH-03 | Shipment created for the project | 201 Created · PLANNED |
| PASS | SH-03 | Loading scan refuses an unknown unit | REJECTED |
| PASS | SH-03 | Unit scanned onto the truck | 14383M001 loaded as SHP-26-0013-01 |
| PASS | SH-03 | Shipment dispatched | 201 Created |
| PASS | SH-04 UC-080 SOR-19.6 | Manufacturing Record archived with a tamper-evident hash | 45e244f071711740 |

## 9. Copper and busbar shop (CS-01..CS-24, BB-01..BB-09)

| Result | Requirement | Check | Evidence |
| --- | --- | --- | --- |
| PASS | CS-01 UC-045 | Copper work order exists for the job | CWO-14383-001 |
| PASS | BB-01 UC-045 | The copper operator receives the busbar work order on the copper shop terminal | CWO-14383-001 |
| PASS | CS-07 CS-08 CS-09 CS-10 CS-11 CS-12 CS-16 CS-18 CS-19 | Copper routing follows the client’s copper task list | CS-07 CS-08 CS-09 CS-10 CS-11 CS-12 CS-16 CS-13 CS-14 CS-15 CS-18 BB-08 CS-19 BB-09 |
| PASS | CS-02 UC-046 | Drawing revision checked against the released work order | 201 Created |
| PASS | CS-03 CS-04 BB-02 UC-047 | Copper material requested from the warehouse; availability compared with the bar length needed | MR-C-0015, short 0 m |
| fixture | FIXTURE | Time-shift fixture used: CWO-14383-002 set to need 900 m of bar, more than in stock | set through SWG_PG |
| PASS | UC-048 CS-04 | Copper shortage: the short length goes to the Short Material List, the order shows material short and planners are told | MR-C-0016 short 678 m; 1 shortage line(s); MATERIAL_SHORT |
| PASS | BB-02 CS-03 Q-14 UC-055 | Copper bars issued in bar length | 201 Created |
| PASS | BB-03 UC-060 | Heat and batch number verified before processing | 201 Created |
| PASS | OP-02 OP-03 OP-04 CO-01 CS-05 | Readiness before fabrication: copper operator reviews the drawing, verifies calibrated gauges and acknowledges safety | 3 gauges |
| PASS | CS-07 UC-049 | Copper Load CNC program from drawing: quantity and measured values recorded | 10 pcs |
| PASS | CS-08 BB-04 UC-049 | Copper Cut bars to length on CU-CNC-01: quantity and measured values recorded | 10 pcs; lengthMm 980 |
| PASS | CS-09 BB-05 UC-049 | Copper Punch / drill hole pattern on CU-CNC-01: quantity and measured values recorded | 10 pcs; holePitch 50 |
| PASS | CS-10 BB-06 UC-050 | Copper Bend to approved dimensions on CU-BND-01: quantity and measured values recorded | 10 pcs; angle 90 |
| PASS | CS-11 UC-051 | Copper Grind and deburr edges on CU-GRD-01: quantity and measured values recorded | 10 pcs |
| PASS | CS-12 UC-052 | Copper Tap threaded holes: quantity and measured values recorded | 10 pcs |
| PASS | CS-16 UC-052 | Copper Round milling and chamfer on CU-MIL-01: quantity and measured values recorded | 10 pcs |
| PASS | CS-13 CS-17 CS-23 UC-058 UC-053 | Shot blasting sent to the Steel Center as a tracked service request | 201 Created · REQUESTED |
| PASS | CS-24 UC-058 | Dispatch to the Steel Center raises a gate pass | 201 Created |
| PASS | CS-17 CS-23 Q-17 Q-18 | Return from the Steel Center checked (quantity and result) | 201 Created |
| PASS | CS-14 BB-07 UC-053 | Copper Epoxy coating: quantity and measured values recorded | 10 pcs; coating 300 |
| PASS | CS-15 BB-07 UC-053 | Copper Tin plating on PLT-01: quantity and measured values recorded | 10 pcs; thickness 12 |
| PASS | CS-18 UC-053 | Copper Clean and buff: quantity and measured values recorded | 10 pcs |
| PASS | CS-07 CS-10 CS-11 CS-12 CS-14 CS-15 CS-16 CS-18 CO-01 | Copper fabrication steps executed with machine, quantities and measured values | 10 steps |
| PASS | BB-08 UC-054 | Dimensional and visual inspection recorded | 201 Created |
| PASS | CS-19 UC-059 | Busbars packed and labelled | 201 Created |
| PASS | BB-09 UC-059 | Busbars transferred to the next stage | 201 Created |
| PASS | BB-09 PX-01 UC-059 | Receiving department confirms the busbars | 201 Created |
| PASS | UC-060 BB-03 BB-09 | Copper traceability: heat number verified on the bars issued, through to the busbar set received by the next stage | heat HT-88602, 2 bars, 10000 mm → CWO-14383-001 received |
| PASS | CS-21 Q-15 UC-056 | Copper operator raises a scrap request by weight | 201 Created · REQUESTED; 19.5 kg, with 534 kg of copper issued in the shop in 24 h |
| PASS | Q-16 SOR-17 | Only the Production Manager approves scrap | 403 Missing permission copper:approve |
| PASS | Q-16 CS-21 UC-056 | Production Manager approves the scrap | 201 Created |
| PASS | Q-20 CS-21 | Excess copper from the job is raised for return to stock | RTN-0001 |
| PASS | Q-20 | A return cannot be put back to stock without the quality check | 409 Returned material goes back to stock after the quality check, not by scrap approval |
| PASS | Q-20 UC-056 UC-055 | Quality passes the return and it is posted back to stock | RETURN_FROM_WIP 1.2 |
| PASS | Q-20 Q-16 UC-056 | An offcut that fails the quality check becomes scrap for the Production Manager | REJECTED_PIECE REQUESTED |
| PASS | CS-22 UC-057 | Chemical waste disposal request raised | 201 Created · REQUESTED |
| PASS | CS-22 MES-19 | HSE approves and records the disposal manifest | 201 Created · COMPLETED |
| PASS | CS-24 UC-058 | Gate pass requested for material movement | 201 Created · REQUESTED |
| PASS | CS-24 | Gate pass approved, exit and return recorded | 201 Created · APPROVED / 201 Created · APPROVED / 201 Created · COMPLETED |
| PASS | Q-01 | Shifts per client answer: Mech/Elec 07:00-17:00, Copper two shifts | Copper shift 2 (overtime), Copper shift 1, Mechanical and Electrical day shift, Evening shift B, Day shift A |

## 10. Traceability

| Result | Requirement | Check | Evidence |
| --- | --- | --- | --- |
| PASS | Q-09 UC-033 UC-075 EA-03 | Devices received in bulk under one barcode get a unique tag each | 9 tags: LOT-SA-12-01-001, LOT-SA-12-01-002, LOT-SA-12-01-003… |
| PASS | Q-09 UC-033 UC-075 PCA-05 | A printed tag scans to its own unit at the station | {"kind":"unit","id":"178832cd-279d-480b-817a-ff6b35d86814","label":"LOT-SA-12-01-001"} |
| PASS | UC-076 UC-079 AS-26 SOR-19.6 | Backward trace: components with serials, operations, people and checks | 4 components, 31 operations |
| PASS | AS-27 EL-41 UC-077 UC-074 | Search by serial number finds the unit | 14383M001 → panel 14383M001 |
| PASS | UC-075 UC-076 QA-22 | Forward trace from a component to the unit it went into | component VD4-02018 → 14383M001 (WO-14383-001) |

## 11. Alerts (SOR §14)

| Result | Requirement | Check | Evidence |
| --- | --- | --- | --- |
| PASS | MES-09 UC-088 Q-27 | Downtime recorded (start time can be entered after the fact) | 201 Created |
| PASS | SOR-14 | Alert watchdog runs (every 10 minutes and on demand) | 201 Created |
| PASS | ALERT-1 SOR-14 | Order delays alert | WO-14383-002 is overdue |
| PASS | ALERT-2 SOR-14 | Downtime alert (machine down longer than the set minutes) | CR-BAYD-01 down for 40 min |
| PASS | ALERT-3 SOR-14 | Production stop alert (andon not answered) | Andon at FAS-ME unanswered for 20 min |
| PASS | ALERT-4 SOR-14 | Overdue work orders alert | WO-14383-002 is overdue |
| PASS | ALERT-5 SOR-14 | CTQ failure alert | CTQ failed on 14383M001 EA-04 |
| PASS | ALERT-6 SOR-14 | Failed inspection / test alert | 14383M001 failed CTQ-3 |
| PASS | ALERT-7 SOR-14 | Excessive scrap alert | Copper scrap 22 kg in 24 h |
| PASS | ALERT-8 SOR-14 | Rework required alert | Rework required on 14383M001 |
| PASS | ALERT-9 SOR-14 | Preventive maintenance due alert | CR-BAYD-01 |
| PASS | ALERT-10 SOR-14 | KPI threshold exceeded alert | 5 KPI(s) off target |
| PASS | ALERT-11 SOR-14 | Productivity below target alert (operation over its standard time) | 12590M003 PCA-05: 480 min vs 20 std |
| PASS | ALERT-12 SOR-14 | Schedule delay alert (order not started on its planned start date) | WO-14383-002 not started on its planned start date |
| PASS | UC-090 Q-07 QA-28 | Calibration due / expired alerts |  |
| PASS | SOR-14 UC-086 | Alerts are configurable: notification rules (who is told, escalation) | 1 rule(s); e.g. "Critical safety alert — escalate to plant manager after 5 min" via in_app+email, escalates after 5 min |
| PASS | SOR-14 UC-086 | Alerts are configurable: thresholds per plant | {"downtimeMin":30,"andonMin":15,"slowFactor":1.5,"slowExtraMin":30,"scrapPct":3,"shortageLeadDays":3,"lateStartDays":1,"pmLeadDays":3} |
| PASS | SOR-17 UC-085 | Only administrators can change alert configuration | 403 Missing permission config:write |
| fixture | FIXTURE | Time-shift fixtures used: andon call 20 min old, operation PCA-05 8 h over standard | set through SWG_PG |

## 12. Reports, dashboards and KPIs (SOR §15)

| Result | Requirement | Check | Evidence |
| --- | --- | --- | --- |
| PASS | SOR-15 UC-091 | All 15 SOR reports in the catalogue (daily, weekly, monthly) | 16 reports |
| PASS | SOR-15 RPT-daily-production | Report daily-production returns columns and rows | 4 rows |
| PASS | SOR-15 RPT-shift | Report shift returns columns and rows | 5 rows |
| PASS | SOR-15 RPT-downtime | Report downtime returns columns and rows | 2 rows |
| PASS | SOR-15 RPT-material-consumption | Report material-consumption returns columns and rows | 5 rows |
| PASS | SOR-15 RPT-operator-productivity | Report operator-productivity returns columns and rows | 6 rows |
| PASS | SOR-15 RPT-rework | Report rework returns columns and rows | 5 rows |
| PASS | SOR-15 RPT-weekly-production | Report weekly-production returns columns and rows | 4 rows |
| PASS | SOR-15 RPT-machine-utilization | Report machine-utilization returns columns and rows | 7 rows |
| PASS | SOR-15 RPT-capacity-utilization | Report capacity-utilization returns columns and rows | 4 rows |
| PASS | SOR-15 RPT-delayed-orders | Report delayed-orders returns columns and rows | 3 rows |
| PASS | SOR-15 RPT-monthly-production | Report monthly-production returns columns and rows | 14 rows |
| PASS | SOR-15 RPT-inventory-consumption | Report inventory-consumption returns columns and rows | 5 rows |
| PASS | SOR-15 RPT-quality-summary | Report quality-summary returns columns and rows | 11 rows |
| PASS | SOR-15 RPT-delivery-performance | Report delivery-performance returns columns and rows | 13 rows |
| PASS | SOR-15 RPT-orders-summary | Report orders-summary returns columns and rows | 45 rows |
| PASS | SOR-15 RPT-daily-production | Daily report shows real hours for inspection and FAT work | QUALITY 4.2 h |
| PASS | SOR-15 QA-34 | Reports export to CSV/Excel | 3 lines |
| PASS | SOR-15 DASH-EXEC | Executive: today’s production, orders completed, delayed orders, schedule adherence | today, completed, open, late, schedule |
| PASS | SOR-15 DASH-EXEC | Executive: labour productivity and production efficiency | MECH-PROD,ELEC-PROD,MECH-OEE,ELEC-STA,MECH-WOC,SH-OTR,QA-FPYF,QA-CA |
| PASS | SOR-15 DASH-SF | Shop floor: current WOs, waiting operations, shortages, operator status, downtime, WIP, quality | kind,current,waiting,shortages,downtime,quality,operators,wip |
| PASS | SOR-15 DASH-SF | Operator status shows availability (working, idle, absent), not only who is booked | {"employeeId":"6b43e874-02d9-4513-b76c-26814e4bf693","employeeNo":"E-1025","name":"Adel Al-Shammari","nameAr":"عادل الشم |
| PASS | SOR-15 DASH-SUP | Supervisor: operator performance, bottlenecks, delays, rework, pending inspections | kind,bottlenecks,delayed,pending,rework,inspections,performance,workCenters,kpis |
| PASS | SOR-15 DASH-SUP | Supervisor: work center utilization per work center | 7 work centers |
| PASS | SOR-15 DASH-QA | Quality: defects, NCRs, FPY, rework, CTQ compliance | CTQ compliance 98.3 % |
| PASS | KPI UC-091 SOR-19.7 | All 37 client KPIs computed with target and status | 37 KPIs, 37 with values |
| PASS | UC-070 KPI | First Pass Yield measured per department from the checks that passed first time | CU-FPY 100%, MECH-FPY 91.7%, ELEC-FPY 91.7% |
| PASS | UC-093 UC-094 UC-095 UC-096 UC-097 UC-098 UC-099 | Phase 2 insights answer (delay, shortage, quality, torque, maintenance risk; schedule suggestion) | delay 24, shortageRisk 2, quality 3, torqueRisk yes, maintenance 10, schedule 22 |

## 13. Security, data and integration (SOR §12, §13, §17)

| Result | Requirement | Check | Evidence |
| --- | --- | --- | --- |
| PASS | SOR-17 UC-085 | User authentication required for every function | 401 |
| PASS | SOR-17 | Wrong password refused | 401 |
| PASS | SOR-17 UC-085 | Role-based authorization: an operator cannot manage users | 403 |
| PASS | SOR-17 | Configuration access control: an operator cannot change notification rules | 403 |
| PASS | SOR-17 UC-006 | Configuration access control: an operator cannot change a routing | 403 |
| PASS | SOR-17 | Controlled access to functions: a viewer cannot act | 403 |
| PASS | SOR-17 QA-36 SOR-12.2 | Audit trail of user actions | MACHINE_UPDATE, PRODUCTIONORDER_UPDATE, UNIT_TAGS_PRINTED, SCRAP_DECISION, RETURN_QUALITY_CHECK, COPPER_INSPECT, COPPERWORKORDER_UPDATE, RECORD_ARCHIVE, DISPATCH, DISPATCH_SCAN, SHIP_READY, DOSSIER_RELEASE |
| PASS | SOR-17 | User activity logging (sessions with time and address) | 24 sessions |
| PASS | SOR-17 SOR-19.5 | Approvals carry electronic signatures (who, meaning, when, record hash) | 138 signatures |
| PASS | SOR-12.1 UC-082 | Master data managed for all 13 SOR categories | Products, Materials, BOMs, Routings, Operations, Work centers, Equipment, Employees, Users, Departments, Locations, Quality characteristics, Inspection plans |
| PASS | SOR-12.1 UC-082 | Excel import template for a master-data table (column keys, explanations, drop-down lists) | 200 · 13593 bytes |
| PASS | SOR-12.1 UC-082 | An Excel export of a table imports back with no change (round trip) | 32 rows: 32 unchanged, 0 problems |
| PASS | SOR-12.1 SOR-18 | The import check names each problem by Excel row and column and saves nothing | row 3, uom: ref_not_found NOPE |
| PASS | SOR-12.1 SOR-18 | A file with problems is not imported, not even its good rows | 0 rows saved |
| PASS | SOR-12.1 UC-082 SOR-17 | A clean file is imported in one step and recorded in the audit trail | XL-14383-1 · LOT · 1 import audit entries |
| PASS | SOR-17 SOR-12.1 | Only roles that maintain master data can import it | 403 |
| PASS | UC-083 SOR-12.1 | Work centers and stations configured in MES; an administrator changes a station set-up | 24 stations in 8 areas; FAS-WR capacity 4 → 5, restored |
| PASS | UC-083 SOR-17 | An operator cannot change work center configuration | 403 |
| PASS | UC-084 SOR-12.1 | Product families with their routing, FAT test database and rules; the unit carries its ordered configuration | 4 families; MV-SWG: RT-MV-SWG; TP-62271-MV; customer tag required; unit 1250 A, 31.5 kA |
| PASS | SOR-12.2 | Transactional data captured for every SOR category | Work orders, Tasks, Material consumption, User actions, Inspection results, Approvals, Rework, Scrap, Exceptions, Equipment status |
| PASS | UC-089 MES-16 MES-17 MES-18 | Skill matrix with certification expiry and training records | 49 skills, 56 training records |
| PASS | INT-001 SOR-8 UC-081 | Feedback to ERP queued (operation completion, order status, traceability) |  |

## 14. Digital twin of the plant (live floor, layout drawing, replay, heat map, real 3D models, forecast and what-if scenarios)

| Result | Requirement | Check | Evidence |
| --- | --- | --- | --- |
| PASS | TWIN-01 SOR-15 | Every unit in work stands on the plant plan, each on a position of its own | 17 units on 17 positions in 6 areas; 1 released with the kit waiting in the stores |
| PASS | TWIN-01 UC-075 | A unit stands in the area its own record gives as its location | 12 units compared with their records |
| PASS | TWIN-01 | Each position lies inside the area it belongs to | 17 of 17 |
| PASS | TWIN-01 SOR-15 DASH-SF | People on shift are shown at the unit or machine they are booked on, or in their own area | 0 on shift: 0 working, 0 without a task |
| PASS | TWIN-01 SOR-15 | Each area carries its live figures; machines and terminals stand in their areas | 10 areas, 10 machines, 24 terminals |
| PASS | TWIN-01 SOR-14 | What needs attention is on the floor: each alert names its unit, machine, terminal or area | 9 alerts: andon, machine-down, shortage, calibration, maintenance, finding, permit |
| PASS | TWIN-02 SOR-12.1 | The plant layout places every area, machine and terminal of the master data | 10 areas, 10 machines, 24 terminals; building 111.91 × 114 m; 364 unit positions |
| PASS | TWIN-02 | A layout change is previewed with the unit positions it would give, and nothing is saved | OFF: 28 positions in one row at 43.91 m wide; saved layout unchanged |
| PASS | TWIN-02 SOR-18 | An area smaller than 2 m by 2 m is refused with the reason | 400 OFF must be at least 2 m by 2 m |
| PASS | TWIN-02 UC-083 | An administrator saves the layout and the plant in 3D follows; the layout is put back | OFF 40.91 → 43.91 m → 40.91 m |
| PASS | TWIN-02 SOR-17 | A supervisor cannot change the plant layout | 403 |
| PASS | TWIN-03 SOR-12.1 | A layout drawing (DXF) is read: areas by the name written inside them, machines by their code, the rest kept as underlay | 10 areas found (0 not), 7 machines, 264 lines, units mm header, plan 132 × 112 m; nothing saved |
| PASS | TWIN-03 | The layout downloads as a DXF drawing in metres and imports back to the same plan | 26564 characters; 10 areas back, none differing |
| PASS | TWIN-03 SOR-18 | A DWG file is refused with what to do instead (save as DXF) | 400 The layout must be a DXF file. In AutoCAD, use Save As and pick DXF. |
| PASS | TWIN-03 SOR-17 | Only an administrator can import a layout drawing | 403 |
| PASS | TWIN-04 UC-075 | A supervisor moves a unit to a free position and the plant shows it there | 12552M001: DSP R01 → R19 |
| PASS | TWIN-04 SOR-18 | A position that is taken is refused, and the other unit stays where it was | 409 Position R19 in DSP is taken by 12552M001 |
| PASS | TWIN-04 SOR-17 | An operator cannot move units on the plan | 403 |
| PASS | TWIN-04 | The unit goes back to its position | 200 OK |
| PASS | TWIN-05 UC-075 UC-079 | Today can be played back: where each unit stood, who worked on what, and the events of the day in order | 2026-12-17: 17 units, 21 people, 10 machines, 120 events (start, down, andon, done, move, fat, test, tested, ncr, hold, release, fat-closed, up); 45 earlier day(s) on record |
| PASS | TWIN-05 SOR-18 | A day that has not started cannot be replayed | 400 That day has not started yet |
| PASS | TWIN-01 SOR-17 | The plant view needs a signed-in user | 401 |
| PASS | TWIN-08 UC-075 UC-079 | A whole week can be played back: seven days ending today, the working hours of every day and the events in order | 2026-12-11 to 2026-12-17: 5 working days, 18 units, 23 people, 255 events (today alone 120) |
| PASS | TWIN-08 UC-079 | The week knows when each person was on the floor: every clocked-in stretch lies inside the week and they follow one another | 23 people, 77 stretches on the floor |
| PASS | TWIN-08 SOR-18 | The replay is kept to two weeks at most, and a length that is not a number is refused | 60 days asked: 14 played; "a-week": 400 days must be a whole number from 1 to 14 |
| PASS | TWIN-06 SOR-15 DASH-SF | Heat map by load: each area gives the units standing in it against its unit positions, or its machines running where it has no positions | BAY-C 3/106, CU 0/6, PLT 1/1, BAY-B 4/98, BAY-D 3/106, HVT 0/12, FAT 3/17, DSP 3/19 |
| PASS | TWIN-06 SOR-14 SOR-15 | Heat map by delays: each area gives the share of its units that are late, on hold or blocked, or its machines that are down | WH 0/1, BAY-C 0/3, CU 0/6, PLT 0/1, BAY-B 0/4, BAY-D 0/3, FAT 0/3, DSP 0/3 |
| PASS | TWIN-07 DASH-SF SOR-15 | The plant view of a department leader opens on the area of their own department; an administrator starts on the whole plant | mechanical leader BAY-C (department), electrical leader BAY-B (department), copper supervisor CU (department), administrator whole plant |
| PASS | TWIN-07 SOR-17 UC-083 | An area that the administrator gives a user comes first, and the view goes back when it is taken away | given DSP: opens on DSP (assigned); taken away: BAY-C (department) |
| PASS | TWIN-09 SOR-17 SOR-18 | Only an administrator adds models; a CAD file is refused with what to convert it to, and a file over the limit with the limit | supervisor 403; .dwg: 400 A .dwg file cannot be shown as it is. Convert it to glTF binary (.glb), which every CA; 400 MB + 1 byte: 413 |
| PASS | TWIN-09 SOR-12.1 SOR-18 | A model is uploaded in parts: a part sent twice is not added twice, a part out of place is refused with the byte expected, and an unfinished file cannot be completed | 23456 bytes in 3 parts; repeated part: 7819; out of place: 409 Expected the part that starts at byte 7819; early: 409 The file is not complete: 7819 of 23456 bytes arrived |
| PASS | TWIN-09 SOR-12.1 UC-083 | The GLB becomes the model of a machine: it stands in for the drawn machine at its place on the layout; a GLB is not accepted as a site scan | Acceptance machine model for CU-BND-01: 23456 bytes, offset 0, 0; as a scan: 400 A site scan is a Gaussian splat file; add a GLB as the building, as equipmen |
| PASS | TWIN-09 SOR-18 SOR-17 | A file is judged by what is in it: text named .glb and a mesh named .ply are refused with the reason, and nothing of them is kept | fake.glb: 400 This is not a GLB file (it does not start with "glTF"); mesh .ply: 400 This PLY is a point cloud or a mesh, not a Gaussian splat (its points have no scale, r |
| PASS | TWIN-09 SOR-12.1 | A scan of the site (Gaussian splats) is uploaded in parts and becomes the site scan: upright as captured scans are stored, cut open from above | Acceptance site scan: 520885 bytes in 3 parts, turned 180 about X, cut at 3.5 m |
| PASS | TWIN-09 SOR-15 SOR-17 | The models are part of the plant view of every reader; a file is served whole or in ranges, unchanged, kept by the browser, and not without signing in | 2 models in the view; whole 200 23456 bytes, same content: true; range 206 bytes 100-299/23456; again 304; unsigned 401 |
| PASS | TWIN-09 UC-083 SOR-18 | A model is placed on the plan in metres and degrees and every reader sees it there; a size of zero is refused and a supervisor cannot move it | x 7.847, y -0.127, turned 24 degrees (384 asked); size 0: 400 scale must be a number above 0; supervisor 403 |
| PASS | TWIN-09 SOR-12.1 | A new file for a machine that has a model takes its place: one model stays, with its name and its placement | Acceptance machine model: 23456 to 185452 bytes, still at 0.4 turned 90 |
| PASS | TWIN-09 SOR-17 SOR-12.1 | An administrator removes a model with its file; a supervisor cannot, and the space on the server is given back | supervisor 403; removed 2; file now 404; 0 bytes held as before (0) |
| PASS | TWIN-09 SOR-17 SOR-12.2 | Adding, placing and removing a model are in the audit trail with who did it and which model | 7 entries: TWIN_MODEL_UPLOAD 3, TWIN_MODEL_UPDATE 2, TWIN_MODEL_DELETE 2 |
| PASS | TWIN-10 UC-094 SOR-15 | Every open order and every unit in work has an expected finish between an early and a safe date, and is marked late or at risk against its planned end | 24 orders and 17 units from 200 runs: 41 of 41 dated early ≤ expected ≤ safe, 41 marked rightly |
| PASS | TWIN-10 UC-094 DASH-EXEC | The key figures of the forecast add up: orders late, at risk and on time, the days late in all, the last finish and the work left | 24 orders: 4 late (23.3 days in all), 2 at risk, 18 on time; last finish 2027-01-04; 684.1 hours of work left |
| PASS | TWIN-10 UC-093 DASH-SUP | The forecast names the bottleneck: the stations where units will wait longest for a free crew (stations of one kind in an area share their work and count as one), with what one more crew there would give, and it says what the waiting is for | MEC-01 + MEC-02 + MEC-03 in BAY-C (3 crews): 176.7 h of waiting, loaded 41%; one more crew gives back 8.2 unit-days and 3 order(s) earlier. Waiting: queue 272.4 h, fat 64.3 h, material 10 h, busbars 4.4 h |
| PASS | TWIN-10 UC-094 SOR-12.1 | The forecast says what it took for granted: the plant's own records behind its times, the way the plant works its day, holds, shortages and orders not yet released | history, whole-steps-run-on, through-break, learned-wait, shortage, busbars, stopped, not-released, ship; times from 818 finished steps of the last 365 days (× 1.02 of standard, 27 min between steps) |
| PASS | TWIN-10 FAT-01 UC-071 | A FAT date booked with the customer is kept: the units it is booked for do not start their FAT before it, and the forecast says how many will be ready | FAT-0021 on 2026-12-29: 2 of 2 unit(s) ready; FAT starts 2026-12-29T07:00, 2026-12-29T09:04 |
| PASS | TWIN-10 UC-094 SOR-15 | The days ahead play on the same floor as a replay does: each unit by position and step, the crews of the stations and machines at their work, and what is expected to happen in order | 22 days from 2026-12-17: 15 working days, 28 units (11 not yet released), 38 crews of stations and machines, 249 events (due, enter, up, finish, move, order, fat, test, leave, tested) |
| PASS | TWIN-10 SOR-17 | The forecast and its scenarios need a signed-in user | 401, 401 |
| PASS | TWIN-11 UC-095 UC-097 | A what-if scenario is the forecast with a change, set beside the plant as it stands: material six days late moves that order later, and nothing in the plant is changed | WO-12566-002: 2026-12-20T07:59 → 2026-12-24T05:59 (3.9 days later); late orders 4 → 4; the order itself still IN_PROGRESS |
| PASS | TWIN-11 UC-095 UC-093 | One more crew at the bottleneck: its stations are planned with the crew added and units wait there for less time | MEC-01 + MEC-02 + MEC-03: 3 → 4 crews, waiting 176.7 → 91.9 h; all waiting for a crew 272.4 → 213.5 h; bottleneck now MEC-01 + MEC-02 + MEC-03 |
| PASS | TWIN-11 UC-095 UC-088 | A station stopped for a week holds up the orders that need it, and its return is on the floor of the days ahead | MEC-01 stopped: 3 order(s) later, the most 1 days; back at work 2026-12-28T14:00 |
| PASS | TWIN-11 UC-095 UC-094 | A new order can be tried before it is accepted: it is planned on the approved routing of its product family with a finish date, the work left grows, and no order is created | 2 × LV-MCC: expected 2026-12-30, safe 2027-01-04; work left 684.1 → 772 h; 45 orders in the plant before and after |
| PASS | TWIN-11 SOR-18 | A change that cannot be is refused with the reason (a station or order that is not there, the last crew taken away, a unit that is not on hold), and a scenario holds twelve changes at most | 8 of 8 refused with their reason, e.g. "KIT-01 needs at least one crew. To close it for a time, use a station stop."; 13 changes: 400 A scenario holds at most 12 changes |
| PASS | TWIN-11 UC-095 SOR-17 | A planner keeps a scenario under a name with the figures it gave, and so does whoever releases production; every reader of production finds it, a reader alone cannot keep one, and a scenario that cannot run is not kept | "Acceptance 14383" by Hassan Al-Jaber: late 4 → 4, days late 23.3 → 23.3; quality manager keeps: 403; no name: 400; unknown station: 400; plant manager keeps: 201 |
| PASS | TWIN-11 UC-095 | A kept scenario runs again on the plant as it is now | 200 OK; late 4 → 4 |
| PASS | TWIN-11 SOR-17 | A supervisor or the plant manager removes a kept scenario; an operator cannot, and one that is gone is reported as not found | operator 403; removed 2 of 2; again 404; 0 kept now |
| PASS | TWIN-11 SOR-12.2 SOR-17 | Keeping and removing a scenario are in the audit trail with who did it and which scenario | 4 entries: TWIN_SCENARIO_SAVE 2, TWIN_SCENARIO_DELETE 2 |
| PASS | TWIN-12 UC-094 SOR-15 | The forecast is measured against what really happened: past moments are forecast again from only what was known then and set against the real finish, beside the plan at standard times | 34 forecasts of 12 units at 17 past moments (2026-10-20 to 2026-12-07): mean error 3.2 working hours against 4.1 at standard times; right day 71% against 62%; within a day 91%; safe date kept 79% |
| PASS | TWIN-12 UC-094 SOR-12.1 | A forecast of every unit in work is kept each day, to be set against the day the unit really finishes | 17 kept, of 17 of the 17 units in work today; 0 settled against a real finish |
