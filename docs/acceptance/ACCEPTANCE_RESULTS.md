# SWG360 requirement acceptance run

Run 2026-12-31 12:27 UTC against `http://localhost:3003/api/v1`, job 18849. **510 of 510 checks passed**, covering 389 requirement IDs.

Each check drives the live API as the named role would and states the requirement IDs it proves (SOR sections, use cases, task steps, copper tasks, client answers Q-xx, alerts, reports, KPIs, and D2-xx: what the client asked to see at the second demonstration).

Chapter 21 (the AI chat assistant) talks to the scripted stand-in model of the checks (`scripts/fake-model.mjs`), never to a provider: it proves the assistant’s own rules (who may ask, what is read and in whose name, what is sent, what is kept), not the answers of a real model.

## 1. ERP release (INT-001) and production package

| Result | Requirement | Check | Evidence |
| --- | --- | --- | --- |
| PASS | SOR-17 UC-085 | An operator cannot post an ERP release | 403 Missing permission master:write |
| PASS | INT-001 UC-081 UC-001 PP-02 | A release with an unknown BOM item is refused whole | 400 Unknown item number(s) in the BOM: NOPE-1 |
| PASS | INT-001 UC-001 UC-081 PP-01 | Job 18849 released by ERP is accepted | {"duplicate":false,"messageId":"e3afc896-cd17-4b3a-b252-c25660bf6985","prifNo":"PRIF-12585","orders":[{"orderNo":"WO-18849-001","itemNo":"001","id":"18b0afba-ea77-4eeb-9e8d-f4a279abd919","packageCompl |
| PASS | INT-001 SOR-18 | The same release sent twice is recognised, not duplicated | {"duplicate":true,"messageId":"e3afc896-cd17-4b3a-b252-c25660bf6985","response":{"orders":[{"id":"18b0afba-ea77-4eeb-9e8 |
| PASS | UC-002 Q-24 Q-25 | One work order per item number | WO-18849-001, WO-18849-002 |
| PASS | UC-002 | Work orders are numbered by job and item (WO-<job>-<item>) | WO-18849-001, WO-18849-002 |
| PASS | INT-001 UC-006 PP-02 | BOM received with every line | 25 lines |
| PASS | INT-001 UC-037 | Wire list received with the BOM | 30 wires |
| PASS | INT-001 UC-006 UC-084 | Routing assigned from the product configuration | RT-MV-SWG |
| PASS | INT-001 UC-062 | Quality requirements and CTQs bound through the ITP | ITP linked |
| PASS | INT-001 UC-011 UC-012 | Drawings and work instructions registered against the job | 13 documents, types WORK_INSTRUCTION/OTHER/WIRE_LIST/SCHEMATIC/GA/SLD |
| PASS | INT-001 CS-06 UC-041 | Name plate schedule received | 6 plates |
| PASS | INT-001 UC-005 | Production dates carried (planned start and end) | 2027-01-10 → 2027-02-04 |
| PASS | PP-01 UC-007 | The job waits for the supervisor’s package review | PACKAGE_REVIEW |
| PASS | CS-01 UC-045 Q-13 Q-19 | Copper work orders generated per item for busbar fabrication | CWO-18849-001 DCN-18849-001-BB1, CWO-18849-002 DCN-18849-002-BB1 |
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
| PASS | Q-24 Q-31 UC-074 | Serial generated from job and item (e.g. 12579M001) | 18849M001 |
| PASS | Q-32 UC-074 | Unit carries the ERP tag of its item | ACC-18849-SG-301 |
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
| PASS | Q-33 UC-074 | A unit cannot start before quality adds the customer tag | 409 Quality must add the customer tag before the unit starts ["18849M001: customer tag not confirmed by quality"] |
| PASS | Q-32 | A customer tag already used on another unit is refused | 409 Tag G26-002-SG-134 is already on unit 12590M004 |
| PASS | Q-32 Q-33 UC-074 | Quality adds the customer tag (one complete unit) | 201 Created · 18849M001 |
| PASS | OP-01 PCA-01 UC-010 UC-002 | Operator logs in; the station terminal lists the released power cell work with its job and work order | MEC-03: WO-18849-001 18849M001 op 10 |
| PASS | LVC-01 UC-022 UC-008 | The LV compartment work order reaches the same bay in parallel | MEC-03: op 40 LVC-03 |
| PASS | OP-02 OP-03 OP-04 UC-011 | Operator cannot start before reviewing documents, tools and safety | 409 Operator preparation is not complete (OP-01..OP-04) ["Review the drawings, work instructions and CTQs","Verify tools and calibration","Acknowledge safety notices and PPE"] |
| PASS | OP-02 PCA-02 LVC-02 AFL-02 UC-011 UC-012 UC-087 | Pre-check shows drawings, work instructions and CTQs at the point of use | 6 documents (CTQ_LIST, WIRE_MARKER_TABLE, DRAWING, WORK_INSTRUCTION, NAMEPLATE_SCHEDULE, TORQUE_CHECKLIST), 3 safety notices |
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
| PASS | ME-10 EL-14 OP-02 PCA-02 ME-31 | The step shows its guide: instructions in order with their drawing or picture, what goes in and comes out, safety and quality points | PCA-03: 7 lines (3 with a picture), 5 drawings and pictures, 2 in, 1 out |
| PASS | ME-31 SOR-17 Q-30 | The design engineer attaches the drawing file to the approved revision; it cannot be swapped afterwards, and an operator cannot attach one | 18849-001-GA rev 0: 201 Created; swap 409; operator 403 |
| PASS | ME-31 BR-10 UC-015 | The approved drawing of the unit opens from the step, and the opening is recorded against the step | 18849-001-GA rev 0 (GA), 41583 bytes, 1 opening(s) recorded |
| PASS | ME-16 AS-17 EL-17 SOR-18 | The step cannot be completed before the photo it asks for is taken | 409 Operation cannot be completed ["Photo needed: Power cell as built"] Photo needed: Power cell as built |
| PASS | ME-16 SOR-17 | Only a real picture is taken as a photo of the work (a file named .jpg that is not one is refused) | 400 Only a photo (JPEG, PNG, WebP or HEIC) can be attached here |
| PASS | ME-16 AS-17 EL-17 UC-063 SH-02 | The photo is kept on the step with who took it, when and its fingerprint, beside the picture of how it should look, and quality sees it on the unit | Power cell as built: 1 photo(s) by Rajesh Nair, reference The power cell when it is finished; unit 1/12 asked photos taken |
| PASS | PCA-03 PCA-04 UC-020 UC-021 UC-014 | PCA-03, PCA-04 completed with its evidence | Assemble power cell structure and mechanical components by operator3 |
| PASS | PCA-05 UC-003 | PCA-05 started by operator3 at MEC-03 |  |
| PASS | UC-021 UC-024 UC-075 PCA-05 ME-34 | Scanning the wrong component is blocked | REJECTED |
| PASS | PCA-05 PCA-06 UC-020 UC-021 UC-014 | PCA-05, PCA-06 completed with its evidence | Scan traceable components and record genealogy by operator3 |
| PASS | PCA-07 UC-003 | PCA-07 started by operator3 at MEC-03 |  |
| PASS | UC-013 UC-025 UC-062 PCA-07 ME-36 | Mechanical CTQ failure is recorded (Power cell CTQ: shutters, racking, interlocks and earthing) | FAIL |
| PASS | Q-30 UC-013 UC-025 SOR-18 | A failed mechanical CTQ BLOCKS completion and the next step | 409 Operation cannot be completed ["Power cell CTQ: shutters, racking, interlocks and earthing: Fail"] |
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
| PASS | PX-09 OP-02 UC-026 | operator2: torque checklist retrieved with the drawings before busbar work | CTQ_LIST, WIRE_MARKER_TABLE, DRAWING, WORK_INSTRUCTION, NAMEPLATE_SCHEDULE, TORQUE_CHECKLIST |
| PASS | PX-01 UC-003 | PX-01 started by operator2 at FAS-BB |  |
| PASS | PX-01 UC-020 UC-014 | PX-01 completed with its evidence | Install busbars by operator2 |
| PASS | PX-02 UC-003 | PX-02 started by operator2 at FAS-BB |  |
| PASS | PX-02 PX-03 UC-039 Q-12 | CTs installed with serials, spacing and polarity recorded | CTW-02054, CTW-02053, CTW-02052 |
| PASS | PX-02 PX-03 UC-020 UC-014 | PX-02, PX-03 completed with its evidence | Install CTs, verify spacing and alignment, record serials by operator2 |
| PASS | PX-11 UC-003 | PX-11 started by operator2 at FAS-BB |  |
| PASS | PX-10 Q-07 QA-30 ME-38 UC-027 UC-090 | Torque with an expired-calibration wrench is refused | 409 TW-0304 is out of calibration (due 2026-12-28) and cannot be used |
| PASS | PX-13 Q-05 Q-28 UC-026 ME-37 | Torque below tolerance is judged FAIL (value entered by hand) | 61.5 Nm vs 70 Nm → FAIL |
| PASS | PX-14 Q-06 Q-30 SOR-18 UC-026 | The step cannot complete until the joint is re-torqued | 409 Operation cannot be completed ["Torque BB-J05 not in tolerance (61.5 Nm)","Photo needed: Torqued joints with paint marks"] |
| PASS | PX-14 UC-026 UC-067 D2-QUALITY | The third failed reading on one joint opens an NCR for quality in the operator’s name, and the unit is not held for it | NCR-0608: 18849M001 joint BB-J09: torque failed 3 times |
| PASS | PX-12 PX-15 UC-026 Q-05 | Torque checklist complete: every joint has its reading, wrench and result (entered by hand, client answer 5) | 16 readings on 12 joints, 4 re-torqued |
| PASS | PX-11 PX-09 PX-10 PX-12 PX-13 PX-14 PX-15 UC-020 UC-026 UC-014 | PX-11, PX-09, PX-10, PX-12, PX-13, PX-14, PX-15 completed with its evidence | Torque tightening sequence against the checklist by operator2 |
| PASS | EA-02 OP-02 UC-011 UC-037 | operator1: drawings, work instructions, wire marker table and CTQs reviewed before electrical work | CTQ_LIST, WIRE_MARKER_TABLE, DRAWING, WORK_INSTRUCTION, NAMEPLATE_SCHEDULE, TORQUE_CHECKLIST |
| PASS | EA-01 OP-01 UC-010 UC-032 | Electrical operator logs in; the electrical station lists the assigned job, work order and working area | DEV-02: WO-18849-001 18849M001 op 130 |
| PASS | EA-03 UC-003 | EA-03 started by operator1 at DEV-02 |  |
| PASS | EA-03 UC-032 UC-034 UC-014 | EA-03 completed with its evidence | Verify electrical components by barcode scan by operator1 |
| PASS | EA-04 UC-003 | EA-04 started by operator1 at DEV-02 |  |
| PASS | UC-013 UC-042 UC-062 EA-04 | Electrical CTQ failure is recorded (Electrical CTQ: device ratings, positions and labels match the drawing) | FAIL |
| PASS | Q-30 UC-013 UC-042 SOR-18 | A failed electrical CTQ BLOCKS completion and the next step | 409 Operation cannot be completed ["Electrical CTQ: device ratings, positions and labels match the drawing: Fail","Photo needed: LV compartment with devices"] |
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
| PASS | EA-02 OP-02 UC-011 UC-037 | operator5: drawings, work instructions, wire marker table and CTQs reviewed before electrical work | CTQ_LIST, WIRE_MARKER_TABLE, DRAWING, WORK_INSTRUCTION, NAMEPLATE_SCHEDULE, TORQUE_CHECKLIST |
| PASS | PX-22 UC-003 | PX-22 started by operator5 at FAS-WR |  |
| PASS | PX-22 Q-11 Q-30 UC-041 | A wrong name plate blocks the step and Quality/Engineering are told to correct it | 409 Operation cannot be completed ["Name plate Unit rating plate: accuracy not verified","Name plate Breaker compartment door: accuracy not verified","Name plate LV compartment door: accuracy not verified","Name plate Earthing switch label: accuracy not verified","Name plate CT identification plate: accuracy not verified","Name plate Feeder designation: accuracy not verified"] / Name plate Feeder  |
| PASS | PX-22 UC-032 UC-041 UC-014 | PX-22 completed with its evidence | Verify name plate accuracy by operator5 |
| PASS | ST-01 UC-003 | ST-01 started by operator5 at FIN-01 |  |
| PASS | ST-03 UC-016 UC-043 | Hold point cannot complete without QC verification | 409 Operation cannot be completed ["Hold point: QC verification required"] |
| PASS | ST-03 SOR-17 | An operator cannot sign the QC hold point | 403 Missing permission quality:write |
| PASS | ST-03 UC-043 UC-016 UC-063 | Quality inspector verifies CTQs and traceability at the hold point (PIN) | VERIFIED signature by qc.inspector@swg360.demo, record hash e536f5c8bd83 |
| PASS | ST-01 ST-02 ST-03 UC-032 UC-043 UC-044 UC-014 | ST-01, ST-02, ST-03 completed with its evidence | Scan completed assembly, verify identity, CTQs and traceability by operator5 |
| PASS | UC-020 UC-032 SOR-19.3 | All 27 manufacturing operations completed in the client’s sequence |  |
| PASS | SOR-12.2 UC-013 | Inspection results captured per operation | 11 checkpoint results |
| PASS | UC-019 CO-17 SOR-12.2 | Operator time captured per operation (task timestamps) | 28 labour bookings |
| PASS | UC-024 UC-061 PCA-06 EA-05 | Fitted components are consumed from stock against the work order (material ledger) | 4 components fitted, 4 issue-to-WIP postings |
| PASS | ST-02 UC-031 UC-044 UC-076 PCA-06 LVC-06 AFL-07 EA-05 WC-05 | Genealogy: every step keeps its operator, workstation and start and finish times; every fitted part its serial and installer | 27 steps on 7 workstations, 4 parts |
| PASS | UC-015 UC-086 | Completion alerts: leaders, supervisors and planners are told when the mechanical and electrical work on the unit is complete | 18849M001: Electrical work complete / 18849M001: Mechanical work complete |
| PASS | UC-015 LVC-09 AFL-09 | The role named on a routing step is told when that step completes (LV box release, front line hand-over) | 18849M001 LVC-07 complete / 18849M001 AFL-08 complete |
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
| PASS | Q-23 UC-071 IEC-62271-200 §8 | FAT PASS is refused until the FAT test results are recorded | 409 Record the FAT test results first ["18849M001: no passed run of TP-62271-MV (FAT database — MV switchgear (IEC 62271-200 routine tests))"] |
| PASS | SOR-17 MES-19 | High-voltage tests are refused without an active permit | 409 High-voltage tests need an active HV test permit (permit to work) |
| PASS | MES-19 SOR-17 | HV test permit approved, isolation verified and activated | PTW-0005 |
| PASS | QA-25 SOR-19.4 | A test run cannot be signed with results missing | 409 Results missing ["8.2 Power-frequency withstand, main circuit 28 kV 1 min","8.3 Dielectric test on auxiliary circuits 2 kV 1 min","8.4 Measurement of main circuit resistance","8.6 Design and visual checks","8.101 Mechanical operation and interlocks","CTQ-1 CT polarity and ratio","CTQ-2 Protection relay secondary injection","CTQ-3 Insulation resistance 5 kV DC"] |
| PASS | QA-25 UC-069 UC-067 UC-062 SOR-12.3 | Out-of-limit FAT value is judged FAIL and opens an NCR that holds the unit | CTQ-3 = 600 MΩ → NCR-0609 |
| PASS | QA-25 | The failed run closes as FAILED with no certificate | {"status":"FAILED","certificateNo":null,"panelStatus":"ON_HOLD"} |
| PASS | Q-30 SOR-18 | Retest is refused while the unit is on hold | 409 Panel is on hold: HLD-0002 |
| PASS | UC-068 UC-067 QA-23 Q-06 Q-08 | Test NCR reworked on its own order and closed; the hold is released | {"ok":true,"holdsReleased":1} |
| PASS | QA-25 QA-27 UC-071 | Retest passes; results signed and certificate issued | {"status":"PASSED","certificateNo":"TC-18849M001-2","panelStatus":"TESTED"} |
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
| PASS | UC-067 UC-069 QA-21 | Quality raises an NCR against the unit | 201 Created · NCR-0610 |
| PASS | Q-22 UC-067 SOR-17 | Only the Quality Manager can approve the NCR disposition | 403 Missing permission quality:approve |
| PASS | Q-22 UC-067 | Quality Manager approves the disposition (rework) with PIN | 201 Created |
| PASS | Q-08 UC-029 UC-068 | Rework runs on a separate work order linked to the parent work order | RW-0606 → order 895e4e4b |
| PASS | Q-08 | Rework cost is charged to the parent work order | WO-18849-001-RW2 parent WO-18849-001 |
| PASS | UC-029 UC-068 | Rework completed and recorded | 201 Created |
| PASS | UC-067 UC-029 QA-23 | NCR closed by the Quality Manager | 201 Created |

## 8. Data book, shipping and archive (SH-01..SH-04)

| Result | Requirement | Check | Evidence |
| --- | --- | --- | --- |
| PASS | SH-01 | Shipping preparation opened after FAT | 201 Created · IN_PROGRESS |
| PASS | SH-03 Q-30 | Shipping release is blocked while steps are open | Temporary interconnections not removed (SH-01); Fastening forms and installation hardware: missing; Packing list: missing; Quality documents (Manufacturing Record extract): missing |
| PASS | SH-02 | Shipping kit checked item by item | 200 items |
| PASS | SH-03 UC-080 | No shipping release before the Manufacturing Record is released | 409 Not ready for shipment ["Manufacturing Record not released by the Quality Manager"] |
| PASS | UC-080 SH-04 Q-26 UC-087 | Manufacturing Record (data book) compiled from the live records | 201 Created |
| PASS | IEC-62271-200 UC-080 | Routine test section names IEC 62271-200 for MV | Routine test report (IEC 62271-200) |
| PASS | SOR-17 UC-080 | Only the Quality Manager can release the Manufacturing Record | 403 Missing permission quality:approve |
| PASS | UC-080 SH-04 | Quality Manager releases the Manufacturing Record | 201 Created |
| PASS | AS-28 EL-42 UC-078 | Product QR passport opens without login | 18849M001 · tag ACC-18849-SG-301 · 4 device serials · published 2026-12-31 |
| PASS | SOR-17 QA-36 | Data book carries the e-signature trail | 15 signatures |
| PASS | SH-03 | Unit released for shipment | 201 Created |
| PASS | SH-03 | Shipment created for the project | 201 Created · PLANNED |
| PASS | SH-03 | Loading scan refuses an unknown unit | REJECTED |
| PASS | SH-03 | Unit scanned onto the truck | 18849M001 loaded as SHP-26-0419-01 |
| PASS | SH-03 | Shipment dispatched | 201 Created |
| PASS | SH-04 UC-080 SOR-19.6 | Manufacturing Record archived with a tamper-evident hash | 554e9d39f4074826 |

## 9. Copper and busbar shop (CS-01..CS-24, BB-01..BB-09)

| Result | Requirement | Check | Evidence |
| --- | --- | --- | --- |
| PASS | CS-01 UC-045 | Copper work order exists for the job | CWO-18849-001 |
| PASS | BB-01 UC-045 | The copper operator receives the busbar work order on the copper shop terminal | CWO-18849-001 |
| PASS | CS-07 CS-08 CS-09 CS-10 CS-11 CS-12 CS-16 CS-18 CS-19 | Copper routing follows the client’s copper task list | CS-07 CS-08 CS-09 CS-10 CS-11 CS-12 CS-16 CS-13 CS-14 CS-15 CS-18 BB-08 CS-19 BB-09 |
| PASS | CS-02 UC-046 | Drawing revision checked against the released work order | 201 Created |
| PASS | CS-03 CS-04 BB-02 UC-047 | Copper material requested from the warehouse; availability compared with the bar length needed | MR-C-0015, short 0 m |
| fixture | FIXTURE | Time-shift fixture used: CWO-18849-002 set to need 900 m of bar, more than in stock | set through SWG_PG |
| PASS | UC-048 CS-04 | Copper shortage: the short length goes to the Short Material List, the order shows material short and planners are told | MR-C-0016 short 678 m; 1 shortage line(s); MATERIAL_SHORT |
| PASS | BR-12 UC-069 Q-30 D2-QUALITY | A hold on an item stops the issue of its lots until quality releases it with a signature | 409 Lot L-2317 is on hold (HLD-0004): it cannot be issued until quality releases it; release 201 Created |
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
| PASS | UC-060 BB-03 BB-09 | Copper traceability: heat number verified on the bars issued, through to the busbar set received by the next stage | heat HT-88602, 2 bars, 10000 mm → CWO-18849-001 received |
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
| PASS | Q-09 UC-033 UC-075 PCA-05 | A printed tag scans to its own unit at the station | {"kind":"unit","id":"c859f10c-9fc4-4007-8677-3befa983834c","label":"LOT-SA-12-01-001"} |
| PASS | UC-076 UC-079 AS-26 SOR-19.6 | Backward trace: components with serials, operations, people and checks | 4 components, 31 operations |
| PASS | AS-27 EL-41 UC-077 UC-074 | Search by serial number finds the unit | 18849M001 → panel 18849M001 |
| PASS | UC-075 UC-076 QA-22 | Forward trace from a component to the unit it went into | component VD4-02018 → 18849M001 (WO-18849-001) |

## 11. Alerts (SOR §14)

| Result | Requirement | Check | Evidence |
| --- | --- | --- | --- |
| PASS | MES-09 UC-088 Q-27 | Downtime recorded (start time can be entered after the fact) | 201 Created |
| PASS | SOR-14 | Alert watchdog runs (every 10 minutes and on demand) | 201 Created |
| PASS | ALERT-1 SOR-14 | Order delays alert | WO-18849-002 is overdue |
| PASS | ALERT-2 SOR-14 | Downtime alert (machine down longer than the set minutes) | CR-BAYD-01 down for 40 min |
| PASS | ALERT-3 SOR-14 | Production stop alert (andon not answered) | Andon at FAS-ME unanswered for 20 min |
| PASS | ALERT-4 SOR-14 | Overdue work orders alert | WO-18849-002 is overdue |
| PASS | ALERT-5 SOR-14 | CTQ failure alert | CTQ failed on 18849M001 EA-04 |
| PASS | ALERT-6 SOR-14 | Failed inspection / test alert | 18849M001 failed CTQ-3 |
| PASS | ALERT-7 SOR-14 | Excessive scrap alert | Copper scrap 22 kg in 24 h |
| PASS | ALERT-8 SOR-14 | Rework required alert | Rework required on 18849M001 |
| PASS | ALERT-9 SOR-14 | Preventive maintenance due alert | CR-BAYD-01 |
| PASS | ALERT-10 SOR-14 | KPI threshold exceeded alert | 10 KPI(s) off target |
| PASS | ALERT-11 SOR-14 | Productivity below target alert (operation over its standard time) | 12590M003 PCA-05: 480 min vs 20 std |
| PASS | ALERT-12 SOR-14 | Schedule delay alert (order not started on its planned start date) | WO-18849-002 not started on its planned start date |
| PASS | UC-090 Q-07 QA-28 | Calibration due / expired alerts |  |
| PASS | SOR-14 UC-086 | Alerts are configurable: notification rules (who is told, escalation) | 1 rule(s); e.g. "Critical safety alert — escalate to plant manager after 5 min" via in_app+email, escalates after 5 min |
| PASS | SOR-14 UC-086 | Alerts are configurable: thresholds per plant | {"downtimeMin":30,"andonMin":15,"slowFactor":1.5,"slowExtraMin":30,"scrapPct":3,"shortageLeadDays":3,"lateStartDays":1,"pmLeadDays":3} |
| PASS | SOR-17 UC-085 | Only administrators can change alert configuration | 403 Missing permission config:write |
| fixture | FIXTURE | Time-shift fixtures used: andon call 20 min old, operation PCA-05 8 h over standard | set through SWG_PG |

## 12. Reports, dashboards and KPIs (SOR §15)

| Result | Requirement | Check | Evidence |
| --- | --- | --- | --- |
| PASS | SOR-15 UC-091 | All 15 SOR reports in the catalogue (daily, weekly, monthly) | 17 reports |
| PASS | SOR-15 RPT-daily-production | Report daily-production returns columns and rows | 4 rows |
| PASS | SOR-15 RPT-shift | Report shift returns columns and rows | 4 rows |
| PASS | SOR-15 RPT-downtime | Report downtime returns columns and rows | 4 rows |
| PASS | SOR-15 RPT-material-consumption | Report material-consumption returns columns and rows | 5 rows |
| PASS | SOR-15 RPT-operator-productivity | Report operator-productivity returns columns and rows | 8 rows |
| PASS | SOR-15 RPT-rework | Report rework returns columns and rows | 5 rows |
| PASS | SOR-15 RPT-weekly-production | Report weekly-production returns columns and rows | 4 rows |
| PASS | SOR-15 RPT-machine-utilization | Report machine-utilization returns columns and rows | 7 rows |
| PASS | SOR-15 RPT-capacity-utilization | Report capacity-utilization returns columns and rows | 4 rows |
| PASS | SOR-15 RPT-delayed-orders | Report delayed-orders returns columns and rows | 3 rows |
| PASS | SOR-15 RPT-monthly-production | Report monthly-production returns columns and rows | 14 rows |
| PASS | SOR-15 RPT-inventory-consumption | Report inventory-consumption returns columns and rows | 5 rows |
| PASS | SOR-15 RPT-quality-summary | Report quality-summary returns columns and rows | 11 rows |
| PASS | SOR-15 RPT-delivery-performance | Report delivery-performance returns columns and rows | 52 rows |
| PASS | SOR-15 RPT-orders-summary | Report orders-summary returns columns and rows | 84 rows |
| PASS | SOR-15 RPT-daily-production | Daily report shows real hours for inspection and FAT work | QUALITY 4.2 h |
| PASS | SOR-15 QA-34 | Reports export to CSV/Excel | 5 lines |
| PASS | SOR-15 DASH-EXEC | Executive: today’s production, orders completed, delayed orders, schedule adherence | today, completed, open, late, schedule |
| PASS | SOR-15 DASH-EXEC | Executive: labour productivity and production efficiency | MECH-PROD,ELEC-PROD,MECH-OEE,ELEC-STA,MECH-WOC,SH-OTR,QA-FPYF,QA-CA |
| PASS | SOR-15 DASH-SF | Shop floor: current WOs, waiting operations, shortages, operator status, downtime, WIP, quality | kind,current,waiting,shortages,downtime,quality,operators,wip |
| PASS | SOR-15 DASH-SF | Operator status shows availability (working, idle, absent), not only who is booked | {"employeeId":"d76f13bc-6cca-447d-811c-ab2b7a6910ec","employeeNo":"E-1025","name":"Adel Al-Shammari","nameAr":"عادل الشم |
| PASS | SOR-15 DASH-SUP | Supervisor: operator performance, bottlenecks, delays, rework, pending inspections | kind,bottlenecks,delayed,pending,rework,inspections,performance,workCenters,kpis |
| PASS | SOR-15 DASH-SUP | Supervisor: work center utilization per work center | 7 work centers |
| PASS | SOR-15 DASH-QA | Quality: defects, NCRs, FPY, rework, CTQ compliance | CTQ compliance 99.4 % |
| PASS | KPI UC-091 SOR-19.7 | All 37 client KPIs computed with target and status | 37 KPIs, 37 with values |
| PASS | UC-070 KPI | First Pass Yield measured per department from the checks that passed first time | CU-FPY 100%, MECH-FPY 93.9%, ELEC-FPY 93.9% |
| PASS | UC-093 UC-094 UC-095 UC-096 UC-097 UC-098 UC-099 | Phase 2 insights answer (delay, shortage, quality, torque, maintenance risk; schedule suggestion) | delay 24, shortageRisk 2, quality 10, torqueRisk yes, maintenance 10, schedule 22 |

## 13. Security, data and integration (SOR §12, §13, §17)

| Result | Requirement | Check | Evidence |
| --- | --- | --- | --- |
| PASS | SOR-17 UC-085 | User authentication required for every function | 401 |
| PASS | SOR-17 | Wrong password refused | 401 |
| PASS | SOR-17 UC-085 | Role-based authorization: an operator cannot manage users | 403 |
| PASS | SOR-17 | Configuration access control: an operator cannot change notification rules | 403 |
| PASS | SOR-17 UC-006 | Configuration access control: an operator cannot change a routing | 403 |
| PASS | SOR-17 | Controlled access to functions: a viewer cannot act | 403 |
| PASS | SOR-17 QA-36 SOR-12.2 | Audit trail of user actions | MACHINE_UPDATE, PRODUCTIONORDER_UPDATE, UNIT_TAGS_PRINTED, SCRAP_DECISION, RETURN_QUALITY_CHECK, COPPER_INSPECT, HOLD_RELEASE, HOLD_PLACE, COPPERWORKORDER_UPDATE, RECORD_ARCHIVE, DISPATCH, DISPATCH_SCAN |
| PASS | SOR-17 | User activity logging (sessions with time and address) | 25 sessions |
| PASS | SOR-17 SOR-19.5 | Approvals carry electronic signatures (who, meaning, when, record hash) | 141 signatures |
| PASS | SOR-12.1 UC-082 | Master data managed for all 13 SOR categories | Products, Materials, BOMs, Routings, Operations, Work centers, Equipment, Employees, Users, Departments, Locations, Quality characteristics, Inspection plans |
| PASS | SOR-12.1 UC-082 | Excel import template for a master-data table (column keys, explanations, drop-down lists) | 200 · 13592 bytes |
| PASS | SOR-12.1 UC-082 | An Excel export of a table imports back with no change (round trip) | 32 rows: 32 unchanged, 0 problems |
| PASS | SOR-12.1 SOR-18 | The import check names each problem by Excel row and column and saves nothing | row 3, uom: ref_not_found NOPE |
| PASS | SOR-12.1 SOR-18 | A file with problems is not imported, not even its good rows | 0 rows saved |
| PASS | SOR-12.1 UC-082 SOR-17 | A clean file is imported in one step and recorded in the audit trail | XL-18849-1 · LOT · 1 import audit entries |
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
| PASS | TWIN-01 SOR-15 DASH-SF | People on shift are shown at the unit or machine they are booked on, or in their own area | 32 on shift: 12 working, 20 without a task |
| PASS | TWIN-01 SOR-15 | Each area carries its live figures; machines and terminals stand in their areas | 10 areas, 10 machines, 24 terminals |
| PASS | TWIN-01 SOR-14 | What needs attention is on the floor: each alert names its unit, machine, terminal or area | 11 alerts: andon, machine-down, shortage, lot-hold, calibration, ncr, maintenance, finding, permit |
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
| PASS | TWIN-05 UC-075 UC-079 | Today can be played back: where each unit stood, who worked on what, and the events of the day in order | 2026-12-31: 20 units, 32 people, 10 machines, 132 events (start, down, done, ncr, andon, move, fat, test, tested, hold, release, fat-closed, up); 45 earlier day(s) on record |
| PASS | TWIN-05 SOR-18 | A day that has not started cannot be replayed | 400 That day has not started yet |
| PASS | TWIN-01 SOR-17 | The plant view needs a signed-in user | 401 |
| PASS | TWIN-08 UC-075 UC-079 | A whole week can be played back: seven days ending today, the working hours of every day and the events in order | 2026-12-25 to 2026-12-31: 5 working days, 32 units, 32 people, 471 events (today alone 132) |
| PASS | TWIN-08 UC-079 | The week knows when each person was on the floor: every clocked-in stretch lies inside the week and they follow one another | 32 people, 69 stretches on the floor |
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
| PASS | TWIN-10 UC-094 DASH-EXEC | The key figures of the forecast add up: orders late, at risk and on time, the days late in all, the last finish and the work left | 24 orders: 2 late (23.1 days in all), 2 at risk, 20 on time; last finish 2027-01-18; 706 hours of work left |
| PASS | TWIN-10 UC-093 DASH-SUP | The forecast names the bottleneck: the stations where units will wait longest for a free crew (stations of one kind in an area share their work and count as one), with what one more crew there would give, and it says what the waiting is for | MEC-01 + MEC-02 + MEC-03 in BAY-C (3 crews): 114.4 h of waiting, loaded 41%; one more crew gives back 1.8 unit-days and 2 order(s) earlier. Waiting: queue 294.9 h, fat 52 h, material 8.4 h, busbars 4.3 h |
| PASS | TWIN-10 UC-094 SOR-12.1 | The forecast says what it took for granted: the plant's own records behind its times, the way the plant works its day, holds, shortages and orders not yet released | history, whole-steps-run-on, through-break, learned-wait, shortage, busbars, stopped-expected, stopped, labour, not-released, ship; times from 1991 finished steps of the last 365 days (× 1.03 of standard, 34 min between steps) |
| PASS | TWIN-10 FAT-01 UC-071 | A FAT date booked with the customer is kept: the units it is booked for do not start their FAT before it, and the forecast says how many will be ready | FAT-0021 on 2027-01-12: 2 of 2 unit(s) ready; FAT starts 2027-01-12T07:00, 2027-01-12T09:05 |
| PASS | TWIN-10 UC-094 SOR-15 | The days ahead play on the same floor as a replay does: each unit by position and step, the crews of the stations and machines at their work, and what is expected to happen in order | 22 days from 2026-12-31: 16 working days, 28 units (11 not yet released), 39 crews of stations and machines, 250 events (enter, move, up, finish, order, fat, test, tested, leave, due) |
| PASS | TWIN-10 SOR-17 | The forecast and its scenarios need a signed-in user | 401, 401 |
| PASS | TWIN-11 UC-095 UC-097 | A what-if scenario is the forecast with a change, set beside the plant as it stands: material six days late moves that order later, and nothing in the plant is changed | WO-12566-002: 2027-01-03T07:03 → 2027-01-06T14:32 (3.3 days later); late orders 2 → 2; the order itself still IN_PROGRESS |
| PASS | TWIN-11 UC-095 UC-093 | One more crew at the bottleneck: its stations are planned with the crew added and units wait there for less time | MEC-01 + MEC-02 + MEC-03: 3 → 4 crews, waiting 114.4 → 79.5 h; all waiting for a crew 294.9 → 301.1 h; bottleneck now FAT-01 |
| PASS | TWIN-11 UC-095 UC-088 | A station stopped for a week holds up the orders that need it, and its return is on the floor of the days ahead | MEC-01 stopped: 4 order(s) later, the most 1.1 days; back at work 2027-01-11T12:26 |
| PASS | TWIN-11 UC-095 UC-094 | A new order can be tried before it is accepted: it is planned on the approved routing of its product family with a finish date, the work left grows, and no order is created | 2 × LV-MCC: expected 2027-01-13, safe 2027-01-14; work left 706 → 794.4 h; 84 orders in the plant before and after |
| PASS | TWIN-11 SOR-18 | A change that cannot be is refused with the reason (a station or order that is not there, the last crew taken away, a unit that is not on hold), and a scenario holds twelve changes at most | 8 of 8 refused with their reason, e.g. "KIT-01 needs at least one crew. To close it for a time, use a station stop."; 13 changes: 400 A scenario holds at most 12 changes |
| PASS | TWIN-11 UC-095 SOR-17 | A planner keeps a scenario under a name with the figures it gave, and so does whoever releases production; every reader of production finds it, a reader alone cannot keep one, and a scenario that cannot run is not kept | "Acceptance 18849" by Hassan Al-Jaber: late 2 → 2, days late 23.1 → 23.1; quality manager keeps: 403; no name: 400; unknown station: 400; plant manager keeps: 201 |
| PASS | TWIN-11 UC-095 | A kept scenario runs again on the plant as it is now | 200 OK; late 2 → 2 |
| PASS | TWIN-11 SOR-17 | A supervisor or the plant manager removes a kept scenario; an operator cannot, and one that is gone is reported as not found | operator 403; removed 2 of 2; again 404; 0 kept now |
| PASS | TWIN-11 SOR-12.2 SOR-17 | Keeping and removing a scenario are in the audit trail with who did it and which scenario | 4 entries: TWIN_SCENARIO_SAVE 2, TWIN_SCENARIO_DELETE 2 |
| PASS | TWIN-12 UC-094 SOR-15 | The forecast is measured against what really happened: past moments are forecast again from only what was known then and set against the real finish, beside the plan at standard times | 159 forecasts of 51 units at 20 past moments (2026-11-03 to 2026-12-28): mean error 2.8 working hours against 13.2 at standard times; right day 70% against 25%; within a day 93%; safe date kept 89% |
| PASS | TWIN-12 UC-094 SOR-12.1 | A forecast of every unit in work is kept each day, to be set against the day the unit really finishes | 17 kept, of 17 of the 17 units in work today; 0 settled against a real finish |

## 15. Plan to floor: the day plan, the station queue, qualified assignment, teams and absence

| Result | Requirement | Check | Evidence |
| --- | --- | --- | --- |
| PASS | GAP-01 UC-093 | The shop floor says which day is being planned and whether its plan is approved | 2026-12-31: not approved, 0 steps held |
| PASS | GAP-02 BR-05 | The people offered for a step are only the qualified ones (on shift when anyone is), best first; the others are listed with why they are left out | 12579M001 op 100 needs BUSBAR_TORQUE L2: 10 offered (best E-1025, score 45), 22 left out, e.g. E-1001: Does not hold Busbar fitting and torque |
| PASS | GAP-02 BR-05 Q-AR | Giving a step to a person who is not qualified is refused, with the reason start() gives, in English and Arabic | E-1001: 409 Yousef Al-Dossary is not qualified for Busbar fitting and torque (level 2 needed) ["Does not hold Busbar fitting and torque"] (Arabic sentence present) |
| PASS | GAP-02 UC-010 | The suggested person is given the step | 201 Created |
| PASS | GAP-02 UC-010 | A step given to a team shows on its members' tablets; a member takes it, somebody outside the team cannot | 12566M002 op 300 to T-WIR-A: on supervisor's tablet as a team step; quality.engineer 409; supervisor takes it 201 |
| PASS | GAP-02 UC-093 | The steps of a unit are given in one go, each to the best qualified person; every step answers given or why not | 29 of 29 given (Waleed Al-Harthi, Arif Hussain, Rajesh Nair, Imran Qureshi, Joseph Mathew, Ganesh Pillai, Yousef Al-Dossary, Sami Al-Khaldi, Hamza Yusuf, Kareem Fathy, Abdullah Al-Ruwaili, Saeed Al-Malki, Ali Al-Shehri, Nasser Al-Yami) |
| PASS | GAP-02 | A bulk assignment that does not say to whom is refused | 400 Say who gets the steps: a person, a team, or the best qualified person |
| PASS | GAP-01 SOR-17 | The supervisor approves the day's plan: each step is held at its station and start, with who and when; a viewer may not | 2026-12-31: 9 held, 0 planner pins kept; approved by Yousef Al-Dossary; viewer 403 |
| PASS | GAP-01 OP-01 UC-010 | A step held at a station by the day plan shows only in that station's queue, marked as held there, not at the other stations of its kind | 12590M003 op 40 at MEC-03; not at MEC-01, MEC-02 |
| PASS | GAP-01 UC-010 | The station queue lists running steps first, then the steps planned there in the order of the plan | MEC-03: 12590M003/40 READY 12-31T13:11 · 12590M004/10 READY 01-03T10:31 · 12590M004/40 READY 01-04T04:21 |
| PASS | GAP-02 UC-093 | When a person is absent, their open steps are listed, each with qualified replacements (not the absent person) | E-1001: 6 steps; e.g. 12566M002 op 300 → E-1017, E-1018, E-1019 |
| PASS | GAP-01 SOR-12.2 | Releasing the plan gives its steps back to the scheduler; approval and release are in the audit trail | 9 released; audit DAY_PLAN_RELEASE, DAY_PLAN_APPROVE |

## 16. Engineering change: impact, approval with holds and rework, new revision, implementation (ECN)

| Result | Requirement | Check | Evidence |
| --- | --- | --- | --- |
| PASS | WS4 | A released order with units in work is on the floor | WO-12552-001 |
| PASS | WS4 SOR-17 | An operator cannot raise an engineering change | 403 Missing permission engineering:write |
| PASS | WS4 | Engineering raises the change from a unit of the released order; it opens in impact review | ECN-0032 IMPACT_REVIEW |
| PASS | WS4 | The impact lists the order and its units with the step each reached | 12552M001 started 30/31 |
| PASS | WS4 | Units already in work are proposed for rework, units not started for the new revision | 12552M001 REWORK |
| PASS | WS4 | A disposition that does not fit where the unit stands is refused, in both languages | 400 A disposition does not fit where the unit stands ["12552M001: in work: it is reworked, used as it is, or scrapped and replaced"] |
| PASS | WS4 | A change is not implemented before it is approved, in both languages | 409 ECN-0032 is impact review: only an approved change is implemented |
| PASS | WS4 SOR-17 | Approval needs the signature PIN | 401 Signature PIN is not correct |
| PASS | WS4 BR-01 | The release gate names the open engineering change | ECN-0032 IMPACT_REVIEW |
| PASS | WS4 | Engineering approves the change with the PIN | held HLD-0005 12552M001; rework RW-0607 12552M001 |
| PASS | WS4 | Approval holds every unit in work and raises its rework order | 12552M001 HLD-0005 RW-0607 |
| PASS | WS4 BR-12 | A held unit cannot go on: its status is on hold | ON_HOLD |
| PASS | WS4 Q-08 | The rework runs on its own work order, charged to the order that was changed | WO-12552-001-RW1 → WO-12552-001 |
| PASS | WS4 SOR-14 | The supervisor hears of the approved change | ECN-0032 |
| PASS | WS4 | Quality cannot lift an engineering-change hold before the change is implemented, in both languages | 409 HLD-0005 waits for the engineering change ECN-0032: it is released when Engineering implements the change |
| PASS | WS4 | Implementation waits for the new revision to be approved for construction | 409 ECN-0032: no new revision is approved for construction yet. Enter the new revision in the engineering package of the order and approve it |
| PASS | WS4 UC-011 | The approved change opens the package of the released order for the new revision | ECN-0032 · edit true |
| PASS | WS4 UC-011 UC-012 | The changed drawing is saved as a new revision under the change | 12552-001-BB rev 11 |
| PASS | WS4 BR-10 | The new revision is approved for construction with the PIN | 200 OK |
| PASS | WS4 | The change is implemented; units waiting for rework stay held until it is done | released none · kept HLD-0005 |
| PASS | WS4 INT-001 | The ERP is told the change is implemented (ECN_IMPLEMENTED, neutral payload) | ECN_IMPLEMENTED |
| PASS | WS4 UC-029 | When the rework is done the unit goes back to work | RELEASED |

## 17. ERP-neutral integration and master data (gap 4)

| Result | Requirement | Check | Evidence |
| --- | --- | --- | --- |
| PASS | SOR-17 GAP-4 | Only roles that maintain master data can send it | 403 |
| PASS | GAP-4 SOR-12.1 | A master-data check names what would change and writes nothing | 2 new, saved 0 |
| PASS | GAP-4 SOR-12.1 | Items from the ERP are created in the neutral format | MD18849-2 NONE, MD18849-1 LOT |
| PASS | GAP-4 SOR-18 | The same master-data message sent twice is recognised and changes nothing | {"kind":"items","create":2,"system":"ORACLE_FUSION","update":0,"channel":"API","preview":[{"key":"MD18849-1","action":"create"},{"key":"MD18 |
| PASS | GAP-4 SOR-18 | Without a message id the content is the key: a change updates, an exact resend does not | 1 updated, 1 unchanged; resend duplicate=true |
| PASS | GAP-4 SOR-18 | A master-data message with a problem is refused whole and names each record | 400 The Items were not loaded: 2 problem(s), nothing was changed ["Record 1: uom NOPE is not known to SWG360","Record 2: description is required"] |
| PASS | GAP-4 SOR-12.1 | Customers and projects from the ERP; a project of an unknown customer is refused | MD18849-P · unknown customer: 400 |
| PASS | GAP-4 UC-089 MES-16 | Employees and their skills from HR: a new list replaces the old, an unknown skill is refused | 2 skills → 1 (level 3); unknown skill: 400 |
| PASS | GAP-4 PP-05 UC-048 | An ERP stock snapshot shows beside the warehouse confirmation; unknown items are left out | HW-M12: 999 on hand at MD18849-BIN; 1 line left out |
| PASS | SOR-17 | Only material roles may send stock | 403 |
| PASS | GAP-4 SOR-12.1 UC-082 | Excel template for ERP master data (column keys, Arabic help) | 200 · 8134 bytes |
| PASS | GAP-4 SOR-18 | An Excel upload is checked first and each problem is named by its Excel row | Row 3: name is required |
| PASS | GAP-4 SOR-12.1 SOR-18 | A clean Excel file loads once; the same file uploaded again is recognised | 2 customers; second upload duplicate=true |
| PASS | GAP-4 UC-081 SOR-19.8 | The sync log keeps every master-data message with what it changed, refusals and resends | 12 messages; first: 2 new, resent 1× |
| PASS | INT-001 G-02 | Adapters for Oracle EBS, Oracle Fusion and an ERP-neutral profile; the plant picks one | ORACLE_EBS, ORACLE_FUSION, GENERIC_ERP · plant: ORACLE_FUSION |
| PASS | G-02 SOR-18 | An ERP without an adapter cannot be chosen yet | 400 |
| PASS | INT-001 SOR-18 | A connection cannot go live without a passing connection test | 409 Test the connection to Oracle Fusion SCM first: going live needs a passing test from the last 24 hours |
| PASS | SOR-17 | Credentials are refused inside an endpoint address | 400 |
| PASS | INT-001 UC-081 | Connection test, then the switch to live and back to simulated, per endpoint | test passed (HTTP 200, 34 ms) → live → simulate |
| PASS | INT-001 GAP-4 G-02 | Integration readiness checklist: ERP, mapping, endpoint, test, live, outbox and master data | erp-chosen:ok erp-mapped:ok endpoint:ok connection:open live:open outbox:ok item-classes:ok items:ok customers:ok projects:ok skills:ok employees:open stock:ok polling:ok |

## 18. Role inbox and Job journey (what waits for whom, one Job end to end)

| Result | Requirement | Check | Evidence |
| --- | --- | --- | --- |
| PASS | GAP-3 SOR-9 | GET /me/inbox answers each item with its link, age, due date and who it waits on, in both languages | 9 item(s) for the supervisor: task 1, stage-approval 1, dispatch 1, package-review 2, fat-finding 1, shipping-prep 3 |
| PASS | GAP-3 PP-03 UC-007 | The production supervisor's inbox shows the package review of WO-20014-001 | Review the production package of WO-20014-001 → /preparation?id=9748fa40-72dd-4ab9-8be0-7626e0f9f256 |
| PASS | GAP-3 SOR-17 | An operator does not see the package review; their inbox holds only their own tasks | 2 task(s) of their own |
| PASS | GAP-3 SOR-17 | A read-only role has nothing waiting for it | 0 item(s) |
| PASS | GAP-3 PP-01 | The journey shows the PRIF, the work order and its gate: package review, waiting on the production supervisor | PRIF-12586 · WO-20014-001: Production package review (Production supervisor) |
| PASS | GAP-3 | An unknown job is answered as not found, in words | 404 Job NO-SUCH-JOB-1 is not known in this plant |
| PASS | GAP-3 PP-04 PP-05 | The warehouse inbox shows every material request of the order; the review left the supervisor’s inbox | MR-M-0021, MR-S-0021 for the warehouse |
| PASS | GAP-3 PP-05 | The journey moves on: the gate is the warehouse confirmation | Warehouse to confirm MR-S-0021, MR-M-0021 |
| PASS | GAP-3 PP-09 PP-10 | The material planner’s inbox shows the shortage to plan | 1 shortage(s); 2 to plan |
| PASS | GAP-3 PP-09 | The journey names the shortage and the material planner | 1 material shortage(s) without replenishment |
| PASS | GAP-3 PP-11 | Readiness approval then waits in the supervisor’s inbox; the shortage left the planner’s | Approve the readiness of WO-20014-001 and release it |
| PASS | GAP-3 UC-002 UC-074 | After release the journey lists the unit with its stages in routing order and where it stands | 20014M001: PCA → LVC → AFL → EA → WC → DA → PX → ST → IQI → FAT → PACK; now Quality to add the customer tag before the unit starts (QC inspector) |
| PASS | GAP-3 Q-33 | The unit waits for the customer tag, and the QC inspector’s inbox shows it | Add the customer tag of 20014M001 before it starts |
| PASS | GAP-3 TWIN-10 | Planned finish stands beside the forecast finish of the plant forecast | planned 2027-02-04, forecast 2027-01-18 (safe 2027-01-19) |
| PASS | GAP-3 | The job is found by its number in the job list | 1 match(es) |
| PASS | GAP-3 UC-016 | A department leader sees the stage approvals of their own department, the same as the approvals screen | 1 mechanical of 1 pending |
| PASS | GAP-3 UC-063 | The quality manager sees the same NCRs waiting for a disposition as the quality centre | 2 waiting |
| PASS | GAP-3 UC-010 | An operator sees the tasks assigned to them, each opening the unit on the tablet | 2 task(s) for operator1: Start 150 Prepare cables, crimp terminals and cut wires per the wire marker table (WC-01, WC-02) on 12579M001; Start 150 Prepare cables, crimp terminals and cut wires per the wire marker table (WC-01, WC-02) on 12571M003 |
| PASS | GAP-3 SOR-16 | The whole inbox of an administrator answers in under two seconds | 32 ms |

## 19. OEE per department (MECH-OEE, ELEC-OEE, CU-OEE): live, analysis, report, digital twin

| Result | Requirement | Check | Evidence |
| --- | --- | --- | --- |
| PASS | KPI-OEE SOR-15 | OEE is measured for each department the client names: mechanical, electrical, copper | MECH-OEE 80.3%, ELEC-OEE 60.4%, CU-OEE 36.3% |
| PASS | KPI-OEE | Targets come from the client sheet: mechanical >70% weekly, electrical >70% daily, copper to be confirmed | MECH-OEE >70% WEEKLY, ELEC-OEE >70% DAILY, CU-OEE To be confirmed DAILY |
| PASS | KPI-OEE | The demo plant gives a measured OEE for the departments that worked | MECH-OEE, ELEC-OEE, CU-OEE |
| PASS | KPI-OEE | OEE = Availability × Performance × Quality, as the client formula | MECH-OEE: A 85.1 × P 99 × Q 95.3 = 80.3; ELEC-OEE: A 62.6 × P 98 × Q 98.5 = 60.4; CU-OEE: A 49.6 × P 73.2 × Q 100 = 36.3 |
| PASS | KPI-OEE | Time model: planned production time less availability, performance and quality losses down to fully productive time | MECH-OEE 210 h → 168 h, ELEC-OEE 431 h → 260 h, CU-OEE 65 h → 24 h |
| PASS | KPI-OEE | Availability losses are named (stops and waiting by reason) | MECH-OEE: Waiting for material, Waiting for tool or instrument; ELEC-OEE: Waiting for crane, Waiting for material; CU-OEE: Machine breakdown, No job on the machine |
| PASS | KPI-OEE | Copper OEE is per machine; mechanical and electrical per crew and station | 7 copper machines |
| PASS | KPI-OEE UC-091 | OEE trend by day for the analysis page | MECH-OEE 15 points, ELEC-OEE 15 points, CU-OEE 15 points |
| PASS | KPI-OEE DASH-SUP | Live OEE for the dashboard: today (or the last working day) and the KPI period of each department | MECH-OEE 2.3% (7 d 46.2%), ELEC-OEE 8.2% (1 d 8.2%), CU-OEE 14.6% (1 d 14.6%) · today |
| PASS | KPI-OEE KPI | The KPI list computes MECH-OEE, ELEC-OEE and CU-OEE from the same calculation | CU-OEE 84.2, MECH-OEE 87.6, ELEC-OEE 64.2 |
| PASS | KPI-OEE SOR-15 | OEE report with each department and each day | 27 rows |
| PASS | KPI-OEE QA-34 | OEE report exports to CSV | 28 lines |
| PASS | KPI-OEE | Each mechanical and electrical workstation has its own OEE (A × P × Q as a work centre) | MEC-01 52.5%, FAS-WR 26.1%, FAS-BB 18.1%, FAS-ME 3.2% |
| PASS | KPI-OEE UC-091 | A machine and a workstation each open their own OEE detail: factors, time model, losses, trend and stops | CU-BND-01 23.8%, MEC-01 52.5% |
| PASS | KPI-OEE | An object OEE is not measured for gets a clear refusal | 400 OEE is measured for the mechanical and electrical workstations |
| PASS | KPI-OEE TWIN-01 | The digital twin shows OEE per department and colours each bay by the OEE of the department working there | BAY-C 2.3%, CU 14.6%, BAY-B 8.2%, BAY-D 2.3% |
| PASS | KPI-OEE TWIN-01 | Each workstation and machine card in the digital twin carries its own live OEE | 7 machines, 10 workstations with a figure today |

## 20. Asked for at the second demonstration: auto-schedule, report export, quality analysis and waiting work, AI centre, work cycle, camera clips (D2)

| Result | Requirement | Check | Evidence |
| --- | --- | --- | --- |
| PASS | D2-AUTOSCHED D2-SCHEDULE UC-095 GAP-01 | Auto-schedule proposes a loading sequence of the open orders, measured by the plan itself, with the gain against the current plan; it saves nothing | 25 orders, 239 sequences measured in 1620 ms; now 7 late order(s), 32.6 late day(s); proposed 3 late order(s), 19.6 late day(s); 7 order(s) move (start CURRENT) |
| PASS | D2-AUTOSCHED UC-095 SOR-17 | A planner approves the sequence and the plan loads the orders in it from then on; a viewer may not approve | approved by Reem Al-Ghamdi (ريم الغامدي): 25 orders in sequence; the plan now has 3 late order(s), 19.6 late day(s); viewer 403 |
| PASS | D2-AUTOSCHED SOR-12.2 SOR-17 | Going back to the standard loading rule clears the sequence; approval and return are in the audit trail | 25 orders cleared; audit SCHEDULE_SEQUENCE, SCHEDULE_SEQUENCE_RESET |
| PASS | D2-REPORTS SOR-15 UC-091 | A report is a document: its title in both languages, its period, headline figures, a chart and typed columns | Quality Performance Summary / ملخص أداء الجودة: 4 headline figures, pie chart, 7 columns, 11 rows |
| PASS | D2-EXPORT SOR-15 QA-34 | Every report of the catalogue exports as an Excel workbook, in the language of the screen | 17 of 17 workbooks, 8 to 12 kB |
| PASS | D2-QUALITY UC-070 DASH-QA KPI | Quality analysis: right first time, rolled yield over the inspection stages, defects per million with the sigma level, and the trend by week | right first time 96.6% of 1639 checks; rolled yield 70.1%; 21947 per million (3.52 sigma); 5 weeks |
| PASS | D2-QUALITY UC-069 DASH-QA | Pareto of nonconformances by cause, with the few causes that make most of them | 24 NCRs, 8 causes, 6 make 80%: D-MARKER 7, D-TORQUE 3, D-WIRING 3 |
| PASS | D2-QUALITY UC-099 KPI | Capability of the torque process (Cp, Cpk) from the first readings, a control chart with its limits, and each wrench on its own | 594 readings: Cp 0.89, Cpk 0.82 (NOT_CAPABLE); chart -11.76..9.64%, 11 beyond; TW-0301 Cpk 0.81, TW-0141 Cpk 1.52 |
| PASS | D2-QUALITY KPI | Cost of poor quality is counted with the two rates the plant itself has set, and says whose rates they are | 6334 SAR in 30 days at 85 SAR/h and 45 SAR/kg (set by Nora Al-Otaibi, نورة العتيبي): REWORK_LABOUR 255, REWORK_MATERIAL 0, SCRAP 6079, NCR_DIRECT 0 |
| PASS | D2-QUALITY SOR-17 | Only who approves in quality sets the cost rates; a value that is not a rate is refused; the change is in the audit trail | viewer 403, QC inspector 403, wrong value 400, quality manager 200 |
| PASS | D2-QUALITY UC-067 UC-069 | The demonstration plant has quality work waiting for a person: reports that wait for their disposition and a corrective action plan in work with its history; none of it holds a unit | 2 await a disposition (NCR-0607, NCR-0606); CAPA-0001 ACTION: DONE and OPEN, 5 history lines, 4 NCRs linked; holds 0 |
| PASS | D2-AI UC-093 UC-094 UC-095 UC-096 UC-097 UC-098 UC-099 | AI centre: a briefing of the plant and ranked recommendations, each naming its method, the figures it rests on and where to act | 7 briefing lines; 14 recommendations: RESEQUENCE (OPTIMISER), ORDER_LATE (FORECAST), ORDER_LATE (FORECAST), ADD_CREW (FORECAST), WRENCH_NOT_CAPABLE (SPC) |
| PASS | D2-AI UC-094 TWIN-12 | Delivery forecast of every open order with its risk, and its proof: forecasts made from the past set against what really happened | 12 orders forecast, 2 late, 2 at risk; proof: 159 past forecasts, 93% within one working day (standard times alone 40%) |
| PASS | D2-AI D2-SCHEDULE UC-094 | An order that ends late because its FAT is booked after its planned end is told so: the AI centre names the booked test, and names none where that is not the reason | 1 booked test(s) ahead; 4 late-order line(s), 1 name a test booked after the planned end (WO-26-0193: FAT-0021 on 2027-01-12, planned end 2027-01-09) |
| PASS | D2-AI UC-096 D2-QUALITY | Quality risk of the steps ahead, per unit, from a model whose score against the past is shown with it | learned from 2283 checks, tested on 2083: AUC 0.812, the riskiest fifth holds 72.3% of the failures; 15 steps ranked, first 12590M001 step 120 at 60.7% |
| PASS | D2-CYCLE SOR-15 | The work cycle from the production package to shipping: nine phases in order, what stands at each and on whom it waits, and how long the cycle takes by part | 34 orders and 18 units in the cycle: package 5, material 2, release 3, build 12, inspection 0, test 1, fat 2, databook 3, shipping 0; median 15.2 days over 69 shipped units |
| PASS | D2-VIDEO D2-AI | The demonstration plant keeps a sample clip with its camera alerts and with the camera inspection that waits for a person; an operator sees none | 3 alert clips, 1 inspection clip(s), all marked as samples: true |
| PASS | D2-VIDEO SOR-17 | A supervisor stores the clip of a safety alert; a file that is not a video is refused; the clip is kept until the retention of its camera ends | SA-0004: 608 kB stored by Yousef Al-Dossary, kept 30 days; text file 400 |
| PASS | D2-VIDEO SOR-17 | Who may see cameras watches the clip; it is not left in a cache, and the opening is in the audit trail | viewer 200, 622832 bytes, cache-control private, no-store |
| PASS | D2-VIDEO SOR-17 | A clip leaves the system only with who holds the camera right and the safety right together; the export names who and when and is in the audit trail | viewer 403, supervisor 403, QC inspector 403, HSE 201; exported by Fahad Al-Subaie |
| PASS | D2-VIDEO SOR-17 | Footage is kept apart from ordinary attachments: the general routes do not list it, and its record cannot be changed or deleted there, even by an administrator | list 0 rows, edit 403, delete 403 |
| PASS | D2-VIDEO SOR-17 | HSE removes a clip before its time; the removal is in the audit trail | 200 OK |

## 21. AI chat assistant: questions answered from the plant’s own figures in the asker’s name, what is sent and what is kept (D2-ASSIST)

| Result | Requirement | Check | Evidence |
| --- | --- | --- | --- |
| PASS | D2-ASSIST D2-AI SOR-17 | The assistant of this run talks to the stand-in model of the checks: no key is needed and nothing goes to a provider | connected through 127.0.0.1:4010, model name claude-opus-5-6, 17 readings on offer, 1000 questions a minute for one person |
| PASS | D2-ASSIST D2-AI SOR-17 SOR-9 | Asking needs its own permission, which an operator account does not hold; an empty or overlong question is refused; none of them reaches the model | operator: status 403, question 403; empty 400 "Write a question first"; overlong 400; requests to the model 0 |
| PASS | D2-ASSIST D2-AI UC-094 | A question in plain words is answered from the production plan as it stands: the browser is told what is being read, then the answer, then the screen it was read from | DONE: The plan has 7 late order(s): WO-18849-002, WO-12579-002, WO-12579-003, WO-26-0193, WO-26-0194, WO-12552-001, ; the plan route says 7 late (WO-18849-002, WO-12552-001, WO-12552-002, WO-26-0193); events start > reading > read > text > sources > done; read from /schedule |
| PASS | D2-ASSIST D2-AI SOR-17 | What goes to the model with a question: the question, the asker’s role, the hour at the plant, the screen they came from and the reading; the question is not stamped with the asker’s name or e-mail or with the plant’s name, and the reading carries no record id | stamp: Time at the plant: 2026-12-31 15:27, Thursday (Asia/Riyadh) / Asked by: plant manager / Answer in: English / Screen open: /orders; 7 names looked for in the request, found 0; reading handed over 3046 characters, ids in it: none |
| PASS | D2-ASSIST D2-AI | The model is offered the system’s readings and nothing that changes a record; requests ask for caching, a medium effort, leave thinking to the model, set no sampling value and switch on the provider’s fallback for a declined answer | 17 readings offered (ai_centre, auto_schedule, forecast, job_journey, kpis, …); 2 requests for the question; effort medium, cache true, fallbacks default, beta server-side-fallback-2026-07-01 |
| PASS | D2-ASSIST D2-AI SOR-17 SOR-12.2 | The conversation is kept in the plant’s own database for its asker alone: another account cannot open it or ask in it, and the records browser does not show conversations even to an administrator | kept: "Which orders are late in the plan?", 1 question; another account: open 404, ask 404; records browser 404, 404 |
| PASS | D2-ASSIST D2-AI UC-093 TWIN-10 | A follow-up question in the same conversation is answered from the delivery forecast, and the model gets the earlier question and answer with it | DONE: The forecast sees 2 late and 21 on time of 25 orders.; the forecast route says 2 late, 21 on time of 25; the request carried 7 messages, 2 of them questions |
| PASS | D2-ASSIST D2-AI D2-QUALITY | A question in Arabic is answered in Arabic from the quality analysis: the cost of poor quality and the rates it was counted with are the ones the quality screen shows | DONE: تكلفة الجودة الرديئة 6334 ريال بسعر 85 ريال للساعة و45 ريال للكيلوجرام.; the quality route says 6334 SAR at 85 and 45 |
| PASS | D2-ASSIST D2-AI SOR-17 SOR-9 | The assistant reads in the asker’s name: a reading their account does not open is not made, the model is told why, and no figure of it leaves the plant | HSE officer: quality route 403; 3 readings closed (quality_analysis, quality_cases, materials_readiness); reading made: false; the model was told: "The person asking has no permission for this reading (it needs quality:read). Their account does not open this part of t"; DONE: That reading was not available: The person asking has no permission for this reading (it needs quality:read).  |
| PASS | D2-ASSIST D2-AI | A reading asked for with an input that does not fit is not made and the model is told what is wrong; a reading that does not exist is refused and shown to nobody | wrong input: readings refused, made; DONE: After a refused input, the second reading gave first-time pass 96.6%. / unknown: DONE: The reading was refused: There is no reading called "delete_everything". |
| PASS | D2-ASSIST D2-AI | Stopping an answer keeps what was written, marked as stopped, and the next question is taken at once | stopped after 5 words; kept as STOPPED with 6 words; then DONE: 18 units are in work. |
| PASS | D2-ASSIST D2-AI | When the model declines or the provider is busy, the person is told so in both languages and can ask again; the system does not make up an answer | declined: REFUSED "The AI model declined to answer this question."; busy: FAILED "The AI provider is busy right now. Try again in a minute."; then DONE: 18 units are in work. |
| PASS | D2-ASSIST D2-AI SOR-17 | When the provider refuses a request, the person is told whether it is the plant's account or the request itself; an administrator also reads the provider's own sentence, anybody else is told whom to turn to | no credit, plant manager: FAILED "The plant's account at the AI provider has no credit to use, or has reached its spending limit. The administrator needs to check the account at the provider. The provider's message: "Stand-in: the credit balance of this account is too low to use the API.""; planner: "The plant's account at the AI provider has no credit to use, or has reached its spending limit. Th |
| PASS | D2-ASSIST D2-AI SOR-17 SOR-12.2 | Each question is in the audit trail with who asked, how it ended and which readings it used, and without its words | 2 entries for the conversation: DONE [forecast]; DONE [orders_and_plan] |
| PASS | D2-ASSIST D2-AI SOR-17 SOR-12.2 | A person removes a conversation of their own with its questions and answers; the removal is in the audit trail | 200 OK; opening it again 404; audit entries 1 |
| PASS | D2-ASSIST D2-AI SOR-17 | The plant can switch the assistant off (Administration, Modules): nobody can ask and nothing is sent until it is switched on again; only an administrator holds the switch | off: status enabled false, question 403 "The AI chat assistant is switched off for this plant", requests to the model 0; on again: enabled true; a viewer at the switch 403 |
