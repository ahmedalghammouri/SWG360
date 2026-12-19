import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { PrismaService } from '../../database/prisma.service';
import { StorageService } from '../storage/storage.service';
import { type Actor, can, factoryOf, requirePermission } from './common';
import { MesCore } from './core.service';
import { ScheduleService } from './schedule.service';
import { ShopFloorService } from './shop-floor.service';
import { TwinModelsService } from './twin-models.service';
import { maySaveScenario, type Change, ForecastService } from './forecast.service';
import { forecastPlay } from './twin.forecast';
import { OEE_AREA_DEPT, OeeService } from './oee.service';
import {
  type AreaInfo, type MachineInfo, type PlantLayout, type Placement, type Rect, type Slot, type SlotKind, type StationInfo,
  buildingOf, completeLayout, exportDxf, importDxf, overflowSlot, slotsFor, stagingSlot,
} from './twin.layout';

export type { Rect, Slot } from './twin.layout';

const MIN = 60_000;
const DAY = 86_400_000;
const round2 = (n: number) => Math.round(n * 100) / 100;
/** Units that stand in the plant: released to the floor and not yet shipped. */
const LIVE = ['RELEASED', 'KITTED', 'IN_ASSEMBLY', 'INSPECTED', 'IN_TEST', 'ON_HOLD', 'TESTED', 'FAT_PASSED', 'RELEASED_FOR_DISPATCH'] as const;
/** Where a department's people gather when they have no team area. */
const HOME_AREA: Record<string, string[]> = {
  MECHANICAL: ['MECHANICAL', 'FINAL_ASSEMBLY'], ELECTRICAL: ['ELECTRICAL'], COPPER: ['BUSBAR', 'COPPER'], QUALITY: ['FINAL_ASSEMBLY', 'FAT'],
  WAREHOUSE: ['STORES'], SHIPPING: ['DISPATCH'], PLANNING: ['OFFICE'], ENGINEERING: ['OFFICE'],
};

/** The area a production department works in: where its leader's twin opens. Quality, planning and management roam the plant and get no home area this way. */
const HOME_VIEW: Record<string, string[]> = {
  MECHANICAL: ['MECHANICAL'], ELECTRICAL: ['ELECTRICAL'], COPPER: ['BUSBAR', 'COPPER'], BUSBAR: ['BUSBAR', 'COPPER'],
  WAREHOUSE: ['STORES'], STORES: ['STORES'], SHIPPING: ['DISPATCH'], LOGISTICS: ['DISPATCH'], DISPATCH: ['DISPATCH'], TEST: ['HV_TEST', 'FAT'],
};
/** Where a user's twin opens, and why: an area an administrator gave them, the area of their team, or the area of their department. */
export interface TwinHome { area: string; by: 'assigned' | 'team' | 'department' }

export type AlertSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export interface TwinAlert {
  id: string;
  /** What happened; the screen names it in the reader's language. */
  kind: 'hold' | 'lot-hold' | 'andon' | 'machine-down' | 'blocked' | 'shortage' | 'safety' | 'permit' | 'ncr' | 'late' | 'finding' | 'calibration' | 'maintenance';
  severity: AlertSeverity;
  /** Serial, machine code, permit number: what the alert is about. */
  subject: string;
  text: string | null;
  textAr?: string | null;
  since: string | null;
  target: { kind: 'unit' | 'machine' | 'station' | 'area'; id: string; area: string | null };
  link: string | null;
}
/** Changes sent by the layout editor: only what moved. */
export interface LayoutChange { areas?: Record<string, Partial<Rect> & { slots?: SlotKind }>; machines?: Record<string, Placement>; stations?: Record<string, Placement>; height?: number }
type Fact = { k: string; v: number | string; tone?: 'good' | 'warn' | 'bad' | 'info' };
/** A share of an area, for the floor heat map: n of `of`, as a whole percentage, and what is counted. */
export interface AreaShare { n: number; of: number; pct: number; basis: 'positions' | 'machines' | 'units' | 'oee' }
const share = (n: number, of: number, basis: AreaShare['basis']): AreaShare => ({ n, of, pct: Math.round((n / of) * 100), basis });
type InfoRow = { code: string; text: string; textAr?: string | null; status?: string | null; link?: string | null };
const SEVERITY_ORDER: Record<AlertSeverity, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };

/**
 * Digital twin of the whole plant: live status (level T1), and the days
 * ahead as the forecast expects them (levels T2 and T3, see ForecastService).
 *
 * Every object on the floor is one MES record: an area, a unit, a workstation
 * terminal, a machine, a person on shift, a camera. The layout is in metres
 * (the approved drawing imported as DXF, or the default built from the bay
 * areas). Units keep their position while they are in an area; people stand
 * at the unit or machine their current booking is on, which is a position by
 * task and not location tracking. The same records give the alerts, the day
 * replay and the facts of each area.
 */
@Injectable()
export class TwinService {
  /** One placement at a time per scene, so two readers never give the same unit two positions. */
  private placing = new Map<string, Promise<unknown>>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly floor: ShopFloorService,
    private readonly schedule: ScheduleService,
    private readonly core: MesCore,
    private readonly storage: StorageService,
    private readonly models: TwinModelsService,
    private readonly forecasts: ForecastService,
    private readonly oee: OeeService,
  ) {}

  // ═════════════════════════════════════════════════════════ plant and layout

  /** Master data of the plant and its layout, completed for anything added since the layout was saved. */
  private async plant(factoryId: string) {
    const [factory, areas, machines, stations] = await Promise.all([
      this.prisma.factory.findUnique({ where: { id: factoryId }, select: { name: true, nameAr: true, twinLevel: true } }),
      this.prisma.area.findMany({ where: { factoryId, isActive: true }, orderBy: { sortOrder: 'asc' } }),
      this.prisma.machine.findMany({ where: { factoryId, isActive: true }, orderBy: { code: 'asc' } }),
      this.prisma.station.findMany({ where: { factoryId, isActive: true }, orderBy: { code: 'asc' } }),
    ]);
    const areaCode = new Map(areas.map((a) => [a.id, a.code]));
    const scene = await this.scene(factoryId, factory?.twinLevel ?? 'T1');
    const info = {
      areas: areas.map((a): AreaInfo => ({ code: a.code, name: a.name, type: a.type, areaM2: a.areaM2 })),
      machines: machines.map((m): MachineInfo => ({ code: m.code, type: m.type, area: m.areaId ? areaCode.get(m.areaId) ?? null : null })),
      stations: stations.filter((s) => areaCode.has(s.areaId)).map((s): StationInfo => ({ code: s.code, type: s.type, area: areaCode.get(s.areaId)! })),
    };
    const layout = completeLayout(scene.layout, info.areas, info.machines, info.stations);
    return { factory, areas, machines, stations, areaCode, scene, info, layout };
  }

  /** The factory's active twin scene, created on first use. */
  private async scene(factoryId: string, level: 'T0' | 'T1' | 'T2' | 'T3') {
    const found = await this.prisma.twinScene.findFirst({ where: { factoryId, isActive: true }, orderBy: { createdAt: 'asc' } });
    if (found) return found;
    return this.prisma.twinScene.create({ data: { factoryId, name: 'Plant twin', level: level === 'T0' ? 'T1' : level, isActive: true } });
  }

  /** The layout with the drawing underlay, for the viewer and the layout editor. */
  async layout(user: Actor) {
    requirePermission(user, 'production:read');
    const p = await this.plant(factoryOf(user));
    return {
      layout: p.layout,
      slots: Object.fromEntries(p.areas.map((a) => [a.code, slotsFor(p.layout.areas[a.code].slots, p.layout.areas[a.code])])),
      isDefault: !p.scene.layout,
      canEdit: can(user, 'plant:write'),
      areas: p.areas.map((a) => ({ code: a.code, name: a.name, nameAr: a.nameAr, type: a.type, areaM2: a.areaM2 })),
      machines: p.machines.map((m) => ({ code: m.code, name: m.name, nameAr: m.nameAr, type: m.type, area: m.areaId ? p.areaCode.get(m.areaId) ?? null : null })),
      stations: p.stations.map((s) => ({ code: s.code, name: s.name, nameAr: s.nameAr, type: s.type, area: p.areaCode.get(s.areaId) ?? null })),
    };
  }

  /** The layout with a set of changes from the editor applied and checked; nothing is saved. */
  private draft(current: PlantLayout, body: LayoutChange | undefined): PlantLayout {
    const next: PlantLayout = { ...current, areas: { ...current.areas }, machines: { ...current.machines }, stations: { ...current.stations } };
    const num = (v: unknown, what: string) => {
      const n = Number(v);
      if (!Number.isFinite(n) || n < -50 || n > 3000) throw new BadRequestException(`${what} must be a number of metres on the plan`);
      return round2(n);
    };
    for (const [code, r] of Object.entries(body?.areas ?? {})) {
      const cur = next.areas[code];
      if (!cur) throw new BadRequestException(`Unknown area ${code}`);
      const rect = { x: num(r.x ?? cur.x, `${code} x`), z: num(r.z ?? cur.z, `${code} z`), w: num(r.w ?? cur.w, `${code} width`), d: num(r.d ?? cur.d, `${code} depth`) };
      if (rect.w < 2 || rect.d < 2) throw new BadRequestException(`${code} must be at least 2 m by 2 m`);
      if (rect.x < 0 || rect.z < 0) throw new BadRequestException(`${code} must stay inside the plan (x and z from 0)`);
      const slots = r.slots ?? cur.slots;
      if (!['two-rows', 'one-row', 'side', 'none'].includes(slots)) throw new BadRequestException(`${code}: unknown unit arrangement ${slots}`);
      next.areas[code] = { ...rect, slots };
    }
    const place = (into: Record<string, Placement>, from: Record<string, Placement> | undefined, what: string) => {
      for (const [code, v] of Object.entries(from ?? {})) {
        if (!into[code]) throw new BadRequestException(`Unknown ${what} ${code}`);
        into[code] = { x: num(v.x, `${code} x`), z: num(v.z, `${code} z`), r: ((Math.round(Number(v.r ?? into[code].r ?? 0)) % 360) + 360) % 360 };
      }
    };
    place(next.machines, body?.machines, 'machine');
    place(next.stations, body?.stations, 'terminal');
    if (body?.height != null) {
      const h = Number(body.height);
      if (!Number.isFinite(h) || h < 3 || h > 40) throw new BadRequestException('The building height must be between 3 and 40 m');
      next.building = { ...next.building, h: round2(h) };
    }
    next.building = buildingOf(next);
    return next;
  }

  /** What the layout would be with the editor's changes: the unit positions each area would have. Nothing is saved. */
  async previewLayout(user: Actor, body: LayoutChange) {
    requirePermission(user, 'plant:write');
    const p = await this.plant(factoryOf(user));
    const layout = this.draft(p.layout, body);
    return { layout: { ...layout, underlay: [] }, slots: Object.fromEntries(p.areas.map((a) => [a.code, slotsFor(layout.areas[a.code].slots, layout.areas[a.code])])) };
  }

  /** Save the layout from the editor: area rectangles, how units stand in each area, and machine and terminal positions. */
  async saveLayout(user: Actor, body: LayoutChange) {
    requirePermission(user, 'plant:write');
    const p = await this.plant(factoryOf(user));
    const next = this.draft(p.layout, body);
    next.source = p.layout.source === 'dxf' ? 'dxf' : 'editor';
    next.updatedAt = new Date().toISOString();
    next.updatedBy = user.name ?? null;
    await this.prisma.twinScene.update({ where: { id: p.scene.id }, data: { layout: next as unknown as Prisma.InputJsonValue } });
    this.core.emit('swg.twin.layout', { factoryId: factoryOf(user), title: 'Plant layout changed', message: `${Object.keys(body?.areas ?? {}).length} area(s) updated by ${user.name ?? 'a user'}`, link: '/twin' });
    return this.layout(user);
  }

  /** Back to the default layout (bay order of the client's layout, each bay sized by its m²). */
  async resetLayout(user: Actor) {
    requirePermission(user, 'plant:write');
    const p = await this.plant(factoryOf(user));
    await this.prisma.twinScene.update({ where: { id: p.scene.id }, data: { layout: null as unknown as Prisma.InputJsonValue } }).catch(async () => {
      await this.prisma.$executeRaw`UPDATE twin_scenes SET layout = NULL WHERE id = ${p.scene.id}`;
    });
    this.core.emit('swg.twin.layout', { factoryId: factoryOf(user), title: 'Plant layout reset', message: `Default layout restored by ${user.name ?? 'a user'}`, link: '/twin' });
    return this.layout(user);
  }

  /**
   * Read a DXF drawing and show the layout it gives (commit=false), or save it
   * as the plant layout and keep the file with the scene (commit=true).
   */
  async importLayout(user: Actor, file: { buffer: Buffer; originalname: string; mimetype?: string; size: number } | undefined, commit: boolean, units?: string) {
    requirePermission(user, 'plant:write');
    if (!file?.buffer?.length) throw new BadRequestException('Attach the layout drawing as a DXF file');
    if (!/\.dxf$/i.test(file.originalname)) throw new BadRequestException('The layout must be a DXF file. In AutoCAD, use Save As and pick DXF.');
    const factoryId = factoryOf(user);
    const p = await this.plant(factoryId);
    const text = decodeDxf(file.buffer);
    let result: ReturnType<typeof importDxf>;
    try {
      result = importDxf(text, p.info, p.layout, units);
    } catch (e) {
      throw new BadRequestException((e as Error).message);
    }
    if (!commit) return { committed: false, fileName: file.originalname, ...result };
    const storageKey = await this.storage.save(factoryId, file.originalname, file.buffer);
    const att = await this.prisma.attachment.create({
      data: { factoryId, entityType: 'TwinScene', entityId: p.scene.id, category: 'INSTRUCTION', storageKey, originalName: file.originalname, mimeType: 'application/dxf', size: file.size, description: 'Plant layout drawing imported into the digital twin', uploadedById: user.id, uploadedByName: user.name ?? null },
    });
    const layout: PlantLayout = { ...result.layout, file: { attachmentId: att.id, name: file.originalname, units: result.units, importedAt: new Date().toISOString(), by: user.name ?? null }, updatedAt: new Date().toISOString(), updatedBy: user.name ?? null };
    await this.prisma.twinScene.update({ where: { id: p.scene.id }, data: { layout: layout as unknown as Prisma.InputJsonValue } });
    this.core.emit('swg.twin.layout', { factoryId, title: 'Plant layout imported from drawing', message: `${file.originalname}: ${result.matched.length} area(s) placed`, link: '/twin' });
    return { committed: true, fileName: file.originalname, ...result, layout };
  }

  /** The current layout as a DXF drawing in metres. */
  async exportLayout(user: Actor) {
    requirePermission(user, 'production:read');
    const p = await this.plant(factoryOf(user));
    const text = exportDxf(p.layout, Object.fromEntries(p.areas.map((a) => [a.code, a.name.replace(/[—–]/g, '-')])));
    return { buffer: Buffer.from(text, 'latin1'), filename: 'swg360-plant-layout.dxf' };
  }

  // ═════════════════════════════════════════════════════════ live state

  async state(user: Actor) {
    requirePermission(user, 'production:read');
    const factoryId = factoryOf(user);
    const now = Date.now();
    // OEE today of each department and machine (kept for 30 s, so the twin's quick refresh stays light)
    const oeeLive = this.oee.liveOf(factoryId).catch(() => null);
    const p = await this.plant(factoryId);
    const { layout, areas, machines } = p;
    const [board, panels, downtime, tools, cwos, cwoWaiting, permits, safety, cameras, zones, shortages, lotHolds, fats, runs, preps, shipments, stock, requests, employees, mine, models] = await Promise.all([
      this.floor.board(user),
      this.prisma.panelUnit.findMany({
        where: { factoryId, status: { in: [...LIVE] } },
        include: {
          productionOrder: { select: { id: true, orderNo: true, plannedEnd: true, priority: true, salesOrderLine: { select: { salesOrder: { select: { project: { select: { code: true, name: true } } } } } } } },
          currentArea: { select: { code: true } },
          currentStation: { select: { code: true } },
          panelOperations: { select: { opNo: true, name: true, nameAr: true, clientStep: true, status: true, startedAt: true, blockedReason: true, stage: { select: { code: true, name: true, nameAr: true, color: true } } }, orderBy: { opNo: 'asc' } },
          holds: { where: { status: 'ACTIVE' }, select: { holdNo: true, reason: true, type: true, createdAt: true } },
          ncrs: { where: { status: { notIn: ['CLOSED', 'CANCELLED'] } }, select: { id: true, ncrNo: true, title: true, severity: true, createdAt: true } },
          punchItems: { where: { status: { in: ['OPEN', 'REOPENED', 'ACTION_DONE'] } }, select: { id: true, description: true, category: true } },
          snagItems: { where: { status: { in: ['OPEN', 'IN_PROGRESS'] } }, select: { id: true } },
        },
        orderBy: { serialNo: 'asc' },
      }),
      this.prisma.machineDowntime.findMany({ where: { factoryId, endAt: null, machineId: { not: null } }, include: { reasonCode: { select: { name: true, nameAr: true } } } }),
      this.prisma.tool.findMany({ where: { factoryId, isActive: true, calibrationStatus: { not: 'VALID' } }, select: { id: true, assetNo: true, name: true, calibrationStatus: true, calibrationDue: true, location: true, station: { select: { areaId: true } } } }),
      this.prisma.copperWorkOrder.findMany({
        where: { factoryId, status: { in: ['DRAWING_CHECKED', 'MATERIAL_SHORT', 'MATERIAL_READY', 'IN_PROGRESS', 'AT_VENDOR', 'INSPECTION', 'ACCEPTED', 'REJECTED', 'PACKED'] } },
        include: { copperOperations: { orderBy: { seq: 'asc' }, select: { id: true, seq: true, type: true, name: true, nameAr: true, status: true, machineId: true, qtyPlanned: true, startedAt: true, operatorId: true, operator: { select: { name: true, nameAr: true } } } } },
        orderBy: { cwoNo: 'asc' },
      }),
      this.prisma.copperWorkOrder.count({ where: { factoryId, status: 'RECEIVED' } }),
      this.prisma.permit.findMany({ where: { factoryId, status: { in: ['ACTIVE', 'APPROVED', 'REQUESTED', 'SUSPENDED'] } }, select: { id: true, permitNo: true, type: true, status: true, areaId: true, description: true, validFrom: true, validTo: true } }),
      this.prisma.safetyAlert.findMany({ where: { factoryId, status: { in: ['OPEN', 'ACKNOWLEDGED', 'ESCALATED'] } }, select: { id: true, alertNo: true, type: true, severity: true, status: true, areaId: true, note: true, createdAt: true, camera: { select: { code: true, areaId: true } } }, orderBy: { createdAt: 'desc' } }),
      this.prisma.camera.findMany({ where: { factoryId, isActive: true }, select: { id: true, code: true, name: true, purpose: true, areaId: true, complianceGateOk: true, station: { select: { code: true } } }, orderBy: { code: 'asc' } }),
      this.prisma.restrictedZone.findMany({ where: { factoryId }, select: { id: true, code: true, name: true, areaId: true, requiresPermit: true } }),
      this.prisma.shortageItem.findMany({ where: { factoryId, status: { not: 'RESOLVED' } }, select: { id: true, status: true, shortQty: true, eta: true, warehouse: true, createdAt: true, item: { select: { itemNo: true, description: true } }, productionOrder: { select: { orderNo: true } }, copperWorkOrder: { select: { cwoNo: true } } } }),
      this.prisma.hold.findMany({ where: { factoryId, status: 'ACTIVE', panelId: null }, select: { id: true, holdNo: true, reason: true, target: true, createdAt: true, inventoryUnit: { select: { lotNo: true, serialNo: true } }, item: { select: { itemNo: true } } } }),
      this.prisma.fatEvent.findMany({ where: { factoryId, status: { in: ['SCHEDULED', 'IN_PROGRESS'] } }, select: { id: true, fatNo: true, round: true, status: true, customerWitness: true, scheduledAt: true, startedAt: true, fatPanels: { select: { result: true, panel: { select: { serialNo: true } } } } }, orderBy: { scheduledAt: 'asc' } }),
      this.prisma.testRun.findMany({ where: { factoryId, status: 'IN_PROGRESS' }, select: { id: true, runNo: true, startedAt: true, panelId: true, panel: { select: { serialNo: true } } } }),
      this.prisma.shippingPrep.findMany({ where: { factoryId, panel: { status: { in: [...LIVE] } } }, select: { panelId: true, status: true, tempRemoved: true, packingStartedAt: true, packingCompletedAt: true, readyAt: true } }),
      this.prisma.shipment.findMany({ where: { factoryId, status: { in: ['PLANNED', 'PACKING', 'READY'] } }, select: { id: true, shipmentNo: true, status: true, destination: true, plannedAt: true, vehicleNo: true }, orderBy: { plannedAt: 'asc' }, take: 6 }),
      this.prisma.inventoryUnit.groupBy({ by: ['locationId', 'status'], where: { factoryId, locationId: { not: null }, status: { in: ['AVAILABLE', 'RESERVED', 'QUARANTINE', 'ON_HOLD'] } }, _count: { _all: true } }),
      this.prisma.materialRequest.count({ where: { factoryId, status: { in: ['ISSUED', 'IN_REVIEW', 'PARTIAL'] } } }),
      this.prisma.employee.findMany({ where: { factoryId, isActive: true, userId: { not: null } }, select: { id: true, userId: true } }),
      this.home(user.id, factoryId),
      this.models.forFactory(factoryId),
    ]);
    const locations = await this.prisma.inventoryLocation.findMany({ where: { factoryId, isActive: true }, select: { id: true, code: true, name: true, type: true, areaId: true }, orderBy: { code: 'asc' } });
    const areaById = new Map(areas.map((a) => [a.id, a]));
    const areaOf = (id: string | null | undefined) => (id ? areaById.get(id)?.code ?? null : null);
    const firstOfType = (...types: string[]) => areas.find((a) => types.includes(a.type))?.code ?? null;
    const stores = firstOfType('STORES');

    // ── units: progress, flags and position
    const slotsByArea = new Map<string, Slot[]>();
    for (const a of areas) slotsByArea.set(a.code, slotsFor(layout.areas[a.code].slots, layout.areas[a.code]));
    const placed = await this.lock(p.scene.id, () => this.place(p.scene.id, panels.map((u) => ({
      id: u.id, serial: u.serialNo, job: u.jobNo ?? u.productionOrder.orderNo,
      area: u.currentArea?.code ?? null,
      // A released unit that has not reached a bay yet is a kit of parts waiting in the stores.
      staged: !u.currentArea,
    })), layout, slotsByArea, stores));

    const stationRows = board.areas.flatMap((a) => a.stations);
    const crewOn = new Map<string, { people: string[]; peopleAr: string[]; stations: string[] }>();
    for (const s of stationRows) for (const c of s.current) {
      const e = crewOn.get(c.panelId) ?? { people: [], peopleAr: [], stations: [] };
      e.people.push(...c.people); e.peopleAr.push(...c.peopleAr); e.stations.push(s.code);
      crewOn.set(c.panelId, e);
    }
    const prepOf = new Map(preps.map((s) => [s.panelId, s]));
    const runOf = new Map(runs.map((r) => [r.panelId, r]));
    const units = panels.map((u) => {
      const ops = u.panelOperations;
      const open = ops.filter((o) => o.status !== 'COMPLETED' && o.status !== 'SKIPPED');
      const current = open.find((o) => o.status === 'IN_PROGRESS' || o.status === 'PAUSED') ?? open.find((o) => o.status === 'BLOCKED') ?? open.find((o) => o.status === 'READY') ?? open[0] ?? null;
      const next = current ? open.find((o) => o.opNo > current.opNo) ?? null : null;
      const done = ops.filter((o) => o.status === 'COMPLETED').length;
      const crew = crewOn.get(u.id);
      const due = u.productionOrder.plannedEnd?.getTime() ?? null;
      const finished = ['FAT_PASSED', 'RELEASED_FOR_DISPATCH'].includes(u.status);
      const prep = prepOf.get(u.id);
      const slot = placed.get(u.id) ?? null;
      return {
        id: u.id, serial: u.serialNo, tag: u.tag, status: u.status, jobNo: u.jobNo, orderNo: u.productionOrder.orderNo, priority: u.productionOrder.priority,
        project: u.productionOrder.salesOrderLine?.salesOrder?.project ?? null, plannedEnd: u.productionOrder.plannedEnd,
        ratedVoltageV: u.ratedVoltageV, ratedCurrentA: u.ratedCurrentA,
        progress: ops.length ? Math.round((done / ops.length) * 100) : 0, opsDone: done, opsTotal: ops.length,
        current: current ? { opNo: current.opNo, name: current.name, nameAr: current.nameAr, step: current.clientStep, status: current.status, startedAt: current.startedAt, blockedReason: current.blockedReason } : null,
        next: next ? { opNo: next.opNo, name: next.name, nameAr: next.nameAr, step: next.clientStep } : null,
        stage: current?.stage ?? null,
        holds: u.holds.map((h) => ({ holdNo: h.holdNo, reason: h.reason, type: h.type })),
        ncrs: u.ncrs.map((n) => ({ id: n.id, ncrNo: n.ncrNo, title: n.title, severity: n.severity })),
        findings: u.punchItems.length, snags: u.snagItems.length,
        late: !!due && due < now && !finished, lateDays: due && due < now && !finished ? Math.ceil((now - due) / DAY) : 0,
        startedAt: u.startedAt, daysInPlant: u.startedAt ? Math.max(0, Math.floor((now - u.startedAt.getTime()) / DAY)) : null,
        area: u.currentArea?.code ?? null, station: u.currentStation?.code ?? null,
        staged: !u.currentArea,
        slot,
        testing: runOf.has(u.id),
        packing: prep ? { status: prep.status, started: !!prep.packingStartedAt, packed: !!prep.packingCompletedAt } : null,
        crew: crew ? { people: [...new Set(crew.people)], peopleAr: [...new Set(crew.peopleAr)], stations: [...new Set(crew.stations)] } : null,
      };
    });
    const unitBySerial = new Map(units.map((u) => [u.serial, u]));

    // ── terminals
    const stationsOut = stationRows.map((s) => {
      const pos = layout.stations[s.code] ?? null;
      return {
        id: s.id, code: s.code, name: s.name, nameAr: s.nameAr, type: s.type, area: s.area, state: s.state, capacity: s.capacity, loadToday: s.loadToday,
        pos: pos ? { x: pos.x, z: pos.z, r: pos.r ?? 0 } : null,
        current: s.current.map((c) => ({ panelId: c.panelId, serial: c.serial, opNo: c.opNo, name: c.name, nameAr: c.nameAr, status: c.status, people: c.people, peopleAr: c.peopleAr, pct: c.pct, blockedReason: c.blockedReason })),
        next: s.next.slice(0, 2).map((n) => ({ serial: n.serial, opNo: n.opNo, name: n.name, nameAr: n.nameAr, start: n.start })),
        andon: s.andon, downtime: s.downtime,
      };
    });

    // ── machines: state, the job on them and what waits for them
    const down = new Map(downtime.map((d) => [d.machineId!, d]));
    const running = new Map<string, { cwoId: string; cwoNo: string; step: string; stepAr: string | null; qty: number; since: Date | null; operator: string | null; operatorAr: string | null; operatorId: string | null }>();
    const waiting = new Map<string, Array<{ cwoId: string; cwoNo: string; step: string; stepAr: string | null }>>();
    for (const w of cwos) {
      const nextOp = w.copperOperations.find((o) => o.status !== 'COMPLETED' && o.status !== 'SKIPPED');
      for (const o of w.copperOperations) {
        if (!o.machineId) continue;
        if (o.status === 'IN_PROGRESS') running.set(o.machineId, { cwoId: w.id, cwoNo: w.cwoNo, step: o.name, stepAr: o.nameAr, qty: o.qtyPlanned, since: o.startedAt, operator: o.operator?.name ?? null, operatorAr: o.operator?.nameAr ?? null, operatorId: o.operatorId });
        else if (o === nextOp && ['MATERIAL_READY', 'IN_PROGRESS'].includes(w.status)) waiting.set(o.machineId, [...(waiting.get(o.machineId) ?? []), { cwoId: w.id, cwoNo: w.cwoNo, step: o.name, stepAr: o.nameAr }]);
      }
    }
    const machinesOut = machines.map((m) => {
      const area = areaOf(m.areaId);
      const r = area ? layout.areas[area] : undefined;
      const pos = layout.machines[m.code] ?? null;
      const d = down.get(m.id);
      const job = running.get(m.id) ?? null;
      const crane = m.type === 'CRANE';
      return {
        id: m.id, code: m.code, name: m.name, nameAr: m.nameAr, type: m.type, make: m.make, area,
        status: d ? 'DOWN' : m.status === 'RUNNING' || job ? (m.status === 'MAINTENANCE' ? 'MAINTENANCE' : 'RUNNING') : m.status,
        pos: pos ? { x: pos.x, z: pos.z, r: pos.r ?? 0 } : null,
        span: crane && r ? Math.min(r.w, r.d) : null,
        downtime: d ? { id: d.id, kind: d.kind, reason: d.reasonCode?.name ?? null, reasonAr: d.reasonCode?.nameAr ?? null, note: d.note, since: d.startAt, minutes: Math.round((now - d.startAt.getTime()) / MIN) } : null,
        job: job ? { cwoId: job.cwoId, cwoNo: job.cwoNo, step: job.step, stepAr: job.stepAr, qty: job.qty, since: job.since, operator: job.operator, operatorAr: job.operatorAr } : null,
        queue: waiting.get(m.id) ?? [],
        nextPmDue: m.nextPmDue,
      };
    });
    const machineById = new Map(machinesOut.map((m) => [m.id, m]));

    // ── people on shift, standing where their current booking is (position by task, not tracking)
    const empOfUser = new Map(employees.map((e) => [e.userId!, e.id]));
    const atMachine = new Map<string, string>();
    for (const [machineId, j] of running) { const e = j.operatorId ? empOfUser.get(j.operatorId) : null; if (e) atMachine.set(e, machineId); }
    const standing = new Map<string, number>();
    const turn = (key: string) => { const n = standing.get(key) ?? 0; standing.set(key, n + 1); return n; };
    const SIDE = [0, 0.75, -0.75, 1.5, -1.5, 2.25, -2.25];
    const people = board.crew.filter((c) => c.state !== 'off' || atMachine.has(c.id)).map((c) => {
      const unit = c.current ? unitBySerial.get(c.current.serial) : undefined;
      const machine = !unit && atMachine.has(c.id) ? machineById.get(atMachine.get(c.id)!) : undefined;
      let at: { kind: 'unit' | 'machine' | 'area'; id: string; code: string };
      let pos: { x: number; z: number } | null = null;
      let area: string | null;
      if (unit?.slot) {
        const k = turn(`u:${unit.id}`);
        const f = unit.slot.facing;
        const side = SIDE[k % SIDE.length];
        pos = { x: round2(unit.slot.x + Math.sin(f) * 1.35 + Math.cos(f) * side), z: round2(unit.slot.z + Math.cos(f) * 1.35 - Math.sin(f) * side) };
        at = { kind: 'unit', id: unit.id, code: unit.serial };
        area = unit.slot.area;
      } else if (machine?.pos) {
        const k = turn(`m:${machine.id}`);
        const rot = ((machine.pos.r ?? 0) * Math.PI) / 180;
        pos = { x: round2(machine.pos.x - Math.cos(rot) * 2.1 + Math.sin(rot) * SIDE[k % SIDE.length]), z: round2(machine.pos.z - Math.sin(rot) * 2.1 + Math.cos(rot) * SIDE[k % SIDE.length]) };
        at = { kind: 'machine', id: machine.id, code: machine.code };
        area = machine.area;
      } else {
        const dept = (c.department ?? '').toUpperCase();
        area = (c.team?.area && layout.areas[c.team.area] ? c.team.area : null) ?? firstOfType(...(HOME_AREA[dept] ?? [])) ?? null;
        const r = area ? layout.areas[area] : undefined;
        if (r) {
          const k = turn(`a:${area}`);
          const long = r.d >= r.w;
          const col = (k % 5) - 2, row = Math.floor(k / 5);
          pos = long
            ? { x: round2(r.x + r.w / 2 + col * 0.95), z: round2(r.z + r.d - Math.min(6, r.d * 0.2) - row * 0.95) }
            : { x: round2(r.x + r.w - Math.min(6, r.w * 0.2) - row * 0.95), z: round2(r.z + r.d / 2 + col * 0.95) };
        }
        at = { kind: 'area', id: area ? areas.find((a) => a.code === area)?.id ?? '' : '', code: area ?? '' };
      }
      const job = machine ? running.get(machine.id) : undefined;
      return {
        id: c.id, no: c.employeeNo, name: c.name, nameAr: c.nameAr, department: c.department, jobTitle: c.jobTitle, team: c.team?.name ?? null,
        state: machine && (c.state === 'idle' || c.state === 'off') ? 'working' : c.state, onShift: c.onShift, clockIn: c.clockIn,
        at, area, pos,
        task: c.current
          ? { serial: c.current.serial, opNo: c.current.opNo, name: c.current.name, nameAr: c.current.nameAr, minutes: c.current.minutes, type: c.current.type, reason: c.current.reason, reasonAr: c.current.reasonAr }
          : job ? { serial: job.cwoNo, opNo: null, name: job.step, nameAr: job.stepAr, minutes: job.since ? Math.round((now - job.since.getTime()) / MIN) : null, type: 'DIRECT', reason: null, reasonAr: null } : null,
      };
    });

    // ── team tablets: each team's tablet goes with its leader, else with a member at work, else rests on its charging dock in the team's area
    const teamRows = await this.prisma.team.findMany({
      where: { factoryId, isActive: true },
      select: { id: true, code: true, name: true, leaderId: true, area: { select: { code: true } }, teamMembers: { where: { toDate: null }, select: { employeeId: true } } },
      orderBy: { code: 'asc' },
    });
    const personById = new Map(people.map((x) => [x.id, x]));
    const docks = new Map<string, number>();
    const teams = teamRows.map((t) => {
      const here = t.teamMembers.map((m) => personById.get(m.employeeId)).filter((x): x is (typeof people)[number] => !!x && !!x.pos);
      const lead = t.leaderId ? here.find((x) => x.id === t.leaderId) : undefined;
      const carrier = lead ?? here.find((x) => x.state === 'working' || x.state === 'rework') ?? here[0] ?? null;
      const area = t.area?.code && layout.areas[t.area.code] ? t.area.code : null;
      let dock: { x: number; z: number } | null = null;
      if (area) {
        const r = layout.areas[area];
        const k = docks.get(area) ?? 0;
        docks.set(area, k + 1);
        dock = r.d >= r.w ? { x: round2(r.x + 0.9), z: round2(r.z + 2 + k * 1.1) } : { x: round2(r.x + 2 + k * 1.1), z: round2(r.z + 0.9) };
      }
      return {
        id: t.id, code: t.code, name: t.name, area, device: `TAB-${t.code}`,
        members: t.teamMembers.length, onShift: here.length, working: here.filter((x) => x.state === 'working' || x.state === 'rework').length,
        carrier: carrier?.id ?? null, carrierName: carrier?.name ?? null, carrierNameAr: carrier?.nameAr ?? null, dock,
        units: [...new Set(here.map((x) => x.task?.serial).filter((x): x is string => !!x))],
      };
    });

    // ── cameras and restricted zones
    const camCount = new Map<string, number>();
    const camerasOut = cameras.map((c) => {
      const area = areaOf(c.areaId);
      const r = area ? layout.areas[area] : undefined;
      const st = c.station?.code ? layout.stations[c.station.code] : undefined;
      const k = area ? camCount.get(area) ?? 0 : 0;
      if (area) camCount.set(area, k + 1);
      // A camera hangs over its station, else at a corner of its area.
      const pos = st ? { x: st.x, z: round2(st.z - 1.2) } : r ? { x: round2(k % 2 ? r.x + r.w - 1 : r.x + 1), z: round2(k % 4 < 2 ? r.z + 1 : r.z + r.d - 1) } : null;
      return { id: c.id, code: c.code, name: c.name, purpose: c.purpose, area, pos, privacyOk: c.complianceGateOk, look: r ? { x: round2(r.x + r.w / 2), z: round2(r.z + r.d / 2) } : null };
    });
    const activePermitAreas = new Set(permits.filter((x) => x.status === 'ACTIVE').map((x) => x.areaId));
    const zonesOut = zones.map((z) => ({ id: z.id, code: z.code, name: z.name, area: areaOf(z.areaId), requiresPermit: z.requiresPermit, active: activePermitAreas.has(z.areaId) }));

    // ── alerts: everything on the floor that needs someone, most severe first
    const alerts: TwinAlert[] = [];
    for (const u of units) {
      const target = { kind: 'unit' as const, id: u.id, area: u.slot?.area ?? u.area };
      for (const h of u.holds) alerts.push({ id: `hold:${h.holdNo}`, kind: 'hold', severity: 'high', subject: u.serial, text: `${h.holdNo}: ${h.reason}`, since: null, target, link: `/station/traveler/${u.id}` });
      for (const n of u.ncrs) alerts.push({ id: `ncr:${n.id}`, kind: 'ncr', severity: n.severity === 'CRITICAL' ? 'critical' : n.severity === 'MAJOR' ? 'high' : 'medium', subject: u.serial, text: `${n.ncrNo}: ${n.title}`, since: null, target, link: `/quality/ncr/${n.id}` });
      if (u.current?.status === 'BLOCKED' || u.current?.blockedReason) alerts.push({ id: `blocked:${u.id}`, kind: 'blocked', severity: 'medium', subject: u.serial, text: u.current.blockedReason ?? u.current.name, since: u.current.startedAt?.toISOString() ?? null, target, link: `/station/traveler/${u.id}` });
      if (u.late) alerts.push({ id: `late:${u.id}`, kind: 'late', severity: u.lateDays > 5 ? 'high' : 'medium', subject: u.serial, text: `${u.lateDays}`, since: u.plannedEnd?.toISOString() ?? null, target, link: '/schedule' });
      if (u.findings) alerts.push({ id: `finding:${u.id}`, kind: 'finding', severity: 'low', subject: u.serial, text: `${u.findings}`, since: null, target, link: '/fat' });
    }
    for (const s of stationsOut) {
      if (s.andon) alerts.push({ id: `andon:${s.andon.id}`, kind: 'andon', severity: s.andon.status === 'OPEN' ? 'high' : 'medium', subject: s.code, text: s.andon.reason, textAr: s.andon.reasonAr, since: new Date(now - s.andon.minutes * MIN).toISOString(), target: { kind: 'station', id: s.id, area: s.area }, link: `/shop-floor?area=${s.area}` });
    }
    for (const m of machinesOut) {
      if (m.downtime) alerts.push({ id: `down:${m.downtime.id}`, kind: 'machine-down', severity: m.downtime.kind === 'PLANNED' ? 'low' : 'high', subject: m.code, text: [m.downtime.reason, m.downtime.note].filter(Boolean).join(': ') || null, textAr: m.downtime.reasonAr ? [m.downtime.reasonAr, m.downtime.note].filter(Boolean).join(': ') : null, since: m.downtime.since.toISOString(), target: { kind: 'machine', id: m.id, area: m.area }, link: '/equipment' });
      else if (m.nextPmDue && m.nextPmDue.getTime() < now + 2 * DAY) alerts.push({ id: `pm:${m.id}`, kind: 'maintenance', severity: m.nextPmDue.getTime() < now ? 'medium' : 'low', subject: m.code, text: null, since: m.nextPmDue.toISOString(), target: { kind: 'machine', id: m.id, area: m.area }, link: '/equipment' });
    }
    const areaTarget = (code: string | null) => ({ kind: 'area' as const, id: areas.find((a) => a.code === code)?.id ?? '', area: code });
    for (const s of shortages) alerts.push({ id: `short:${s.id}`, kind: 'shortage', severity: s.status === 'CRITICAL' ? 'high' : 'medium', subject: s.item.itemNo, text: `${Number(s.shortQty)} × ${s.item.description ?? s.item.itemNo} · ${s.productionOrder?.orderNo ?? s.copperWorkOrder?.cwoNo ?? ''}`, since: s.createdAt.toISOString(), target: areaTarget(s.warehouse === 'COPPER' ? firstOfType('BUSBAR', 'COPPER') ?? stores : stores), link: '/preparation' });
    for (const h of lotHolds) alerts.push({ id: `lot:${h.holdNo}`, kind: 'lot-hold', severity: 'medium', subject: h.inventoryUnit?.lotNo ?? h.inventoryUnit?.serialNo ?? h.item?.itemNo ?? h.holdNo, text: `${h.holdNo}: ${h.reason}`, since: h.createdAt.toISOString(), target: areaTarget(stores), link: '/quality' });
    for (const s of safety) alerts.push({ id: `safety:${s.id}`, kind: 'safety', severity: s.severity === 'CRITICAL' ? 'critical' : s.severity === 'HIGH' ? 'high' : s.severity === 'MEDIUM' ? 'medium' : 'low', subject: s.alertNo, text: [s.type, s.note].filter(Boolean).join(': '), since: s.createdAt.toISOString(), target: areaTarget(areaOf(s.areaId ?? s.camera?.areaId)), link: '/safety' });
    for (const x of permits.filter((y) => y.status === 'ACTIVE')) alerts.push({ id: `permit:${x.id}`, kind: 'permit', severity: 'info', subject: x.permitNo, text: x.description, since: x.validFrom?.toISOString() ?? null, target: areaTarget(areaOf(x.areaId)), link: '/safety' });
    const toolArea = (t: (typeof tools)[number]) => {
      if (t.station?.areaId) return areaOf(t.station.areaId);
      const loc = (t.location ?? '').toLowerCase();
      if (!loc) return null;
      return areas.find((a) => { const head = a.name.split(' — ')[0].toLowerCase(); const first = head.split(' ')[0]; return loc.startsWith(head) || (first.length >= 5 && loc.startsWith(first)); })?.code ?? null;
    };
    for (const t of tools.filter((x) => x.calibrationStatus === 'OVERDUE' || x.calibrationStatus === 'OUT_OF_SERVICE')) alerts.push({ id: `cal:${t.id}`, kind: 'calibration', severity: 'medium', subject: t.assetNo, text: t.name, since: t.calibrationDue?.toISOString() ?? null, target: areaTarget(toolArea(t)), link: '/equipment' });
    alerts.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || (b.since ?? '').localeCompare(a.since ?? ''));

    // ── areas with their live facts
    const stockAt = new Map<string, { available: number; quarantine: number }>();
    for (const g of stock) {
      const e = stockAt.get(g.locationId!) ?? { available: 0, quarantine: 0 };
      if (g.status === 'AVAILABLE' || g.status === 'RESERVED') e.available += g._count._all; else e.quarantine += g._count._all;
      stockAt.set(g.locationId!, e);
    }
    const areasOut = areas.map((a) => {
      const st = stationsOut.filter((s) => s.area === a.code);
      const us = units.filter((u) => (u.slot?.area ?? u.area) === a.code);
      const here = people.filter((x) => x.area === a.code);
      const mine = machinesOut.filter((m) => m.area === a.code);
      const myAlerts = alerts.filter((x) => x.target.area === a.code && x.severity !== 'info' && x.severity !== 'low');
      const facts: Fact[] = [];
      const rows: InfoRow[] = [];
      if (a.type === 'STORES') {
        const locs = locations.filter((l) => l.areaId === a.id);
        const staged = us.filter((u) => u.staged).length;
        facts.push({ k: 'Kits waiting for a bay', v: staged, tone: staged ? 'info' : undefined }, { k: 'Open shortages', v: shortages.length, tone: shortages.length ? 'bad' : 'good' }, { k: 'Material requests in work', v: requests }, { k: 'In quarantine', v: locs.reduce((n, l) => n + (stockAt.get(l.id)?.quarantine ?? 0), 0) });
        for (const l of locs) rows.push({ code: l.code, text: `${l.name} · ${stockAt.get(l.id)?.available ?? 0}`, link: '/materials' });
      } else if (a.type === 'BUSBAR' || a.type === 'COPPER' || a.type === 'PLATING') {
        const ids = new Set(mine.map((m) => m.id));
        const here2 = cwos.filter((w) => { const o = w.copperOperations.find((x) => x.status === 'IN_PROGRESS') ?? w.copperOperations.find((x) => x.status !== 'COMPLETED' && x.status !== 'SKIPPED'); return a.type === 'PLATING' ? !!o?.machineId && ids.has(o.machineId) : !o?.machineId || ids.has(o.machineId) || !machineById.get(o.machineId); });
        facts.push({ k: 'Busbar sets in work', v: here2.filter((w) => w.status === 'IN_PROGRESS').length }, { k: 'Machines running', v: mine.filter((m) => m.status === 'RUNNING').length, tone: 'good' }, { k: 'Machines down', v: mine.filter((m) => m.status === 'DOWN').length, tone: mine.some((m) => m.status === 'DOWN') ? 'bad' : undefined });
        if (a.type !== 'PLATING') facts.push({ k: 'Sets not started', v: cwoWaiting + cwos.filter((w) => ['DRAWING_CHECKED', 'MATERIAL_READY'].includes(w.status)).length }, { k: 'Short of copper', v: cwos.filter((w) => w.status === 'MATERIAL_SHORT').length, tone: cwos.some((w) => w.status === 'MATERIAL_SHORT') ? 'bad' : undefined });
        for (const w of here2) { const o = w.copperOperations.find((x) => x.status === 'IN_PROGRESS') ?? w.copperOperations.find((x) => x.status !== 'COMPLETED' && x.status !== 'SKIPPED'); rows.push({ code: w.cwoNo, text: o?.name ?? w.description, textAr: o?.nameAr ?? null, status: o?.status === 'IN_PROGRESS' ? 'IN_PROGRESS' : w.status, link: `/copper?id=${w.id}` }); }
      } else if (a.type === 'HV_TEST') {
        const permit = permits.find((x) => x.areaId === a.id && x.status === 'ACTIVE');
        facts.push({ k: 'Test permit', v: permit ? permit.permitNo : '—', tone: permit ? 'warn' : undefined }, { k: 'Tests running', v: runs.length, tone: runs.length ? 'warn' : undefined }, { k: 'Open safety alerts', v: safety.filter((s) => areaOf(s.areaId ?? s.camera?.areaId) === a.code).length, tone: safety.some((s) => areaOf(s.areaId ?? s.camera?.areaId) === a.code) ? 'bad' : 'good' });
        for (const r of runs) rows.push({ code: r.runNo, text: r.panel.serialNo, status: 'IN_PROGRESS', link: '/test' });
        for (const x of permits.filter((y) => y.areaId === a.id)) rows.push({ code: x.permitNo, text: x.description, status: x.status, link: '/safety' });
      } else if (a.type === 'FAT') {
        facts.push({ k: 'FAT in progress', v: fats.filter((f) => f.status === 'IN_PROGRESS').length, tone: 'info' }, { k: 'FAT scheduled', v: fats.filter((f) => f.status === 'SCHEDULED').length }, { k: 'Open findings', v: us.reduce((n, u) => n + u.findings, 0), tone: us.some((u) => u.findings) ? 'warn' : 'good' });
        for (const f of fats) rows.push({ code: f.fatNo, text: `FAT-${f.round} · ${f.fatPanels.map((x) => x.panel.serialNo).join(', ')}${f.customerWitness ? ` · ${f.customerWitness}` : ''}`, status: f.status, link: '/fat' });
      } else if (a.type === 'DISPATCH') {
        facts.push({ k: 'Being packed', v: us.filter((u) => u.packing?.started && !u.packing.packed).length, tone: 'info' }, { k: 'Packed', v: us.filter((u) => u.packing?.packed).length, tone: 'good' }, { k: 'Shipments planned', v: shipments.length });
        for (const s of shipments) rows.push({ code: s.shipmentNo, text: s.destination ?? '', status: s.status, link: '/shipping' });
      } else if (a.type === 'OFFICE') {
        facts.push({ k: 'People on shift', v: here.length });
      } else {
        facts.push({ k: 'Steps running', v: st.reduce((n, s) => n + s.current.filter((c) => c.status === 'IN_PROGRESS').length, 0), tone: 'good' }, { k: 'Units on hold', v: us.filter((u) => u.holds.length).length, tone: us.some((u) => u.holds.length) ? 'bad' : undefined }, { k: 'Late units', v: us.filter((u) => u.late).length, tone: us.some((u) => u.late) ? 'warn' : undefined });
      }
      // Heat map figures. Load: how full the area is, the units standing in it against its unit positions; an area
      // without positions is as loaded as the share of its machines that run. Delays: the share of its units that
      // are late, on hold or blocked; an area without units counts its machines that are down.
      const capacity = slotsByArea.get(a.code)?.length ?? 0;
      const floorMachines = mine.filter((m) => m.type !== 'CRANE');
      const standing = us.filter((u) => !u.staged).length;
      const troubled = us.filter((u) => u.late || u.holds.length > 0 || u.current?.status === 'BLOCKED' || !!u.current?.blockedReason).length;
      const load = capacity ? share(standing, capacity, 'positions') : floorMachines.length ? share(floorMachines.filter((m) => m.status === 'RUNNING').length, floorMachines.length, 'machines') : null;
      const delay = us.length ? share(troubled, us.length, 'units') : floorMachines.length ? share(floorMachines.filter((m) => m.status === 'DOWN').length, floorMachines.length, 'machines') : null;
      return {
        id: a.id, code: a.code, name: a.name, nameAr: a.nameAr, type: a.type, areaM2: a.areaM2, craneT: a.craneCapacityT, restricted: a.isRestricted,
        rect: { x: layout.areas[a.code].x, z: layout.areas[a.code].z, w: layout.areas[a.code].w, d: layout.areas[a.code].d }, slotKind: layout.areas[a.code].slots, positions: capacity,
        units: us.length, held: us.filter((u) => u.holds.length).length, people: here.length,
        load, delay,
        running: st.filter((s) => s.state === 'running').length + mine.filter((m) => m.status === 'RUNNING').length,
        attention: myAlerts.length,
        energised: a.type === 'HV_TEST' && (runs.length > 0 || activePermitAreas.has(a.id)),
        tools: tools.filter((t) => toolArea(t) === a.code).map((t) => ({ assetNo: t.assetNo, name: t.name, status: t.calibrationStatus, due: t.calibrationDue })),
        facts, rows,
      };
    });

    // the OEE heat map: each production bay shows its department's OEE today
    const live = await oeeLive;
    const oeeOf = (v: number | null | undefined): AreaShare | null => (v == null ? null : { n: Math.round(v), of: 100, pct: v, basis: 'oee' });
    const machineOee = new Map((live?.machines ?? []).map((m) => [m.id, m]));
    for (const a of areasOut as Array<(typeof areasOut)[number] & { oee?: AreaShare | null; oeeDept?: string | null }>) {
      const dept = OEE_AREA_DEPT[a.type] ?? null;
      const row = dept ? live?.departments.find((d) => d.department === dept) : undefined;
      a.oeeDept = dept;
      a.oee = oeeOf(row?.result.oee);
    }
    for (const m of machinesOut as Array<(typeof machinesOut)[number] & { oee?: unknown }>) {
      const o = machineOee.get(m.id);
      m.oee = o ? { oee: o.oee, availability: o.availability, performance: o.performance, quality: o.quality } : null;
    }
    // each mechanical and electrical workstation: its own OEE today, as a work centre
    const stationOee = new Map((live?.stations ?? []).map((x) => [x.id, x]));
    for (const st of stationsOut as Array<(typeof stationsOut)[number] & { oee?: unknown }>) {
      const o = stationOee.get(st.id);
      st.oee = o ? { oee: o.oee, availability: o.availability, performance: o.performance, quality: o.quality } : null;
    }

    return {
      generatedAt: board.generatedAt,
      oee: live ? { at: live.at, day: live.day, isToday: live.isToday, departments: live.departments.map((d) => ({ department: d.department, code: d.code, target: d.target, targetText: d.targetText, status: d.status, oee: d.result.oee, availability: d.result.availability, performance: d.result.performance, quality: d.result.quality, period: d.period })) } : null,
      scene: {
        id: p.scene.id, name: p.scene.name, level: p.scene.level, factory: p.factory?.name ?? null, factoryAr: p.factory?.nameAr ?? null,
        building: layout.building,
        layout: { source: layout.source, rev: layout.updatedAt ?? 'default', file: layout.file?.name ?? null, underlay: layout.underlay.length },
        canEdit: can(user, 'plant:write'), canMove: can(user, 'production:write'),
        home: this.homeOf(mine, areas.filter((a) => layout.areas[a.code])),
      },
      shift: board.shift,
      kpis: { ...board.kpis, onHold: units.filter((u) => u.holds.length).length, late: units.filter((u) => u.late).length, machinesDown: machinesOut.filter((m) => m.status === 'DOWN').length, alerts: alerts.filter((x) => x.severity === 'critical' || x.severity === 'high').length },
      areas: areasOut,
      stations: stationsOut,
      machines: machinesOut,
      units,
      people,
      teams,
      cameras: camerasOut,
      zones: zonesOut,
      alerts,
      // real 3D models and the site scan, each with its placement on the plan
      models,
    };
  }

  /** What the records say about where a user works: areas given to them, the teams they lead or belong to, their department. */
  private async home(userId: string, factoryId: string) {
    const [scopes, me] = await Promise.all([
      this.prisma.userScope.findMany({ where: { userId, factoryId, areaId: { not: null } }, select: { area: { select: { code: true, sortOrder: true } } } }),
      this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          department: true,
          employee: {
            select: {
              department: true,
              teams: { where: { isActive: true, areaId: { not: null } }, select: { area: { select: { code: true } } }, orderBy: { code: 'asc' }, take: 1 },
              teamMembers: { where: { toDate: null, team: { isActive: true, areaId: { not: null } } }, select: { team: { select: { area: { select: { code: true } } } } }, take: 1 },
            },
          },
        },
      }),
    ]);
    return {
      assigned: scopes.map((x) => x.area).filter((a): a is { code: string; sortOrder: number } => !!a).sort((a, b) => a.sortOrder - b.sortOrder)[0]?.code ?? null,
      team: me?.employee?.teams[0]?.area?.code ?? me?.employee?.teamMembers[0]?.team.area?.code ?? null,
      department: (me?.employee?.department ?? me?.department ?? '').toUpperCase(),
    };
  }

  /**
   * The area a user's twin opens on. An area an administrator gave the user
   * comes first (Records, user scopes), then the area of the team they lead or
   * work in, then the area of their production department. It is where the
   * view starts, not a limit: whoever may read production sees the whole plant.
   */
  private homeOf(mine: { assigned: string | null; team: string | null; department: string }, areas: Array<{ code: string; type: string }>): TwinHome | null {
    const has = (code: string | null) => !!code && areas.some((a) => a.code === code);
    if (has(mine.assigned)) return { area: mine.assigned!, by: 'assigned' };
    if (has(mine.team)) return { area: mine.team!, by: 'team' };
    const types = HOME_VIEW[mine.department];
    const byDept = types ? types.map((t) => areas.find((a) => a.type === t)?.code).find(Boolean) : undefined;
    return byDept ? { area: byDept, by: 'department' } : null;
  }

  private lock<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.placing.get(key) ?? Promise.resolve();
    const run = prev.catch(() => undefined).then(fn);
    this.placing.set(key, run.catch(() => undefined));
    return run;
  }

  /**
   * Keep each unit in the position it was given in its area; give a new
   * arrival the free position next to a unit of the same job, else the first
   * free one, else a position in the area's free end. A released unit that has
   * no bay yet waits as a kit in the stores. Positions are kept on the scene's
   * TwinObjects by position name, so they follow the layout when it changes.
   */
  private async place(sceneId: string, units: Array<{ id: string; serial: string; job: string; area: string | null; staged: boolean }>, layout: PlantLayout, slotsByArea: Map<string, Slot[]>, stores: string | null) {
    const objects = await this.prisma.twinObject.findMany({ where: { sceneId, panelId: { in: units.map((u) => u.id) } }, orderBy: { createdAt: 'asc' } });
    const byPanel = new Map<string, (typeof objects)[number]>();
    for (const o of objects) if (o.panelId && !byPanel.has(o.panelId)) byPanel.set(o.panelId, o);
    const result = new Map<string, Slot & { area: string; kind: 'position' | 'extra' | 'kit' }>();
    const taken = new Map<string, Set<string>>();
    const jobAt = new Map<string, string>();
    const take = (area: string, slot: string, job: string) => {
      const s = taken.get(area) ?? new Set<string>();
      s.add(slot); taken.set(area, s); jobAt.set(`${area}:${slot}`, job);
    };
    const home = (u: { area: string | null; staged: boolean }) => (u.staged ? stores : u.area);
    const resolve = (area: string, id: string, staged: boolean): (Slot & { kind: 'position' | 'extra' | 'kit' }) | null => {
      const r = layout.areas[area];
      if (!r) return null;
      const n = Number(id.slice(1)) - 1;
      if (staged) return id.startsWith('K') && n >= 0 ? { ...stagingSlot(r, n), kind: 'kit' } : null;
      if (id.startsWith('X')) return n >= 0 ? { ...overflowSlot(r, n), kind: 'extra' } : null;
      const s = slotsByArea.get(area)?.find((x) => x.id === id);
      return s ? { ...s, kind: 'position' } : null;
    };
    // keep valid positions first
    for (const u of units) {
      const area = home(u);
      const t = byPanel.get(u.id)?.transform as { area?: string; slot?: string } | null | undefined;
      if (!area || !t?.slot || t.area !== area || taken.get(area)?.has(t.slot)) continue;
      const slot = resolve(area, t.slot, u.staged);
      if (!slot) continue;
      take(area, slot.id, u.job);
      result.set(u.id, { ...slot, area });
    }
    // then place new arrivals, oldest serial first
    for (const u of [...units].sort((a, b) => a.serial.localeCompare(b.serial))) {
      const area = home(u);
      if (!area || result.has(u.id) || !layout.areas[area]) continue;
      const used = taken.get(area) ?? new Set<string>();
      let slot: (Slot & { kind: 'position' | 'extra' | 'kit' }) | null = null;
      if (!u.staged) {
        const slots = slotsByArea.get(area) ?? [];
        const free = slots.filter((s) => !used.has(s.id));
        const nextToJob = free.find((s) => { const i = slots.indexOf(s); return [slots[i - 1], slots[i + 1]].some((n) => n && jobAt.get(`${area}:${n.id}`) === u.job); });
        const pick = nextToJob ?? free[0];
        if (pick) slot = { ...pick, kind: 'position' };
      }
      for (let n = 0; !slot && n < 200; n++) {
        const s = u.staged ? stagingSlot(layout.areas[area], n) : overflowSlot(layout.areas[area], n);
        if (!used.has(s.id)) slot = { ...s, kind: u.staged ? 'kit' : 'extra' };
      }
      if (!slot) continue;
      take(area, slot.id, u.job);
      result.set(u.id, { ...slot, area });
      const transform = { area, slot: slot.id, x: slot.x, z: slot.z, facing: slot.facing };
      const o = byPanel.get(u.id);
      if (o) await this.prisma.twinObject.update({ where: { id: o.id }, data: { transform } });
      else await this.prisma.twinObject.create({ data: { sceneId, name: u.serial, panelId: u.id, transform } });
    }
    return result;
  }

  // ═════════════════════════════════════════════════════════ moving a unit

  /**
   * A supervisor records on the twin that a unit was moved: to another area
   * (the move goes into its location history) or to another position in the
   * same area. The unit's status does not change; it follows from the work.
   */
  async moveUnit(user: Actor, panelId: string, body: { area?: string; slot?: string; method?: 'CRANE' | 'TROLLEY' }) {
    requirePermission(user, 'production:write');
    const factoryId = factoryOf(user);
    const p = await this.plant(factoryId);
    const unit = await this.prisma.panelUnit.findFirst({ where: { id: panelId, factoryId }, select: { id: true, serialNo: true, status: true, currentAreaId: true } });
    if (!unit) throw new NotFoundException('Unit not found');
    if (!(LIVE as readonly string[]).includes(unit.status)) throw new ConflictException(`${unit.serialNo} is ${unit.status}; only a unit in the plant can be moved`);
    const target = body?.area ? p.areas.find((a) => a.code === body.area) : p.areas.find((a) => a.id === unit.currentAreaId);
    if (!target) throw new BadRequestException(body?.area ? `Unknown area ${body.area}` : 'Pick the area the unit was moved to');
    if (body?.method && !['CRANE', 'TROLLEY'].includes(body.method)) throw new BadRequestException('The move is by CRANE or TROLLEY');
    const rect = p.layout.areas[target.code];
    let slotId: string | null = null;
    if (body?.slot) {
      const id = String(body.slot).toUpperCase();
      const known = slotsFor(rect.slots, rect).some((s) => s.id === id) || /^X\d{2,3}$/.test(id);
      if (!known) throw new BadRequestException(`${target.code} has no position ${id}`);
      const others = await this.prisma.twinObject.findMany({ where: { sceneId: p.scene.id, panelId: { not: panelId }, panel: { currentAreaId: target.id, status: { in: [...LIVE] } } }, select: { transform: true, panel: { select: { serialNo: true } } } });
      const holder = others.find((o) => { const t = o.transform as { area?: string; slot?: string } | null; return t?.area === target.code && t.slot === id; });
      if (holder) throw new ConflictException(`Position ${id} in ${target.code} is taken by ${holder.panel?.serialNo}`);
      slotId = id;
    }
    const changing = target.id !== unit.currentAreaId;
    if (!changing && !slotId) throw new BadRequestException(`${unit.serialNo} is already in ${target.code}; pick a position or another area`);
    if (changing) await this.core.moveUnit({ factoryId, panelId, areaId: target.id, userId: user.id, method: body?.method ?? (target.craneCapacityT ? 'CRANE' : 'TROLLEY') });
    await this.lock(p.scene.id, async () => {
      const objects = await this.prisma.twinObject.findMany({ where: { sceneId: p.scene.id, panelId }, orderBy: { createdAt: 'asc' } });
      // With no position picked, the next reading of the twin gives the unit a free one in its new area.
      const transform = slotId ? { area: target.code, slot: slotId } : { area: null, slot: null };
      if (objects[0]) await this.prisma.twinObject.update({ where: { id: objects[0].id }, data: { transform } });
      else await this.prisma.twinObject.create({ data: { sceneId: p.scene.id, name: unit.serialNo, panelId, transform } });
      if (objects.length > 1) await this.prisma.twinObject.deleteMany({ where: { id: { in: objects.slice(1).map((o) => o.id) } } });
    });
    if (!changing) this.core.emit('swg.unit.moved', { factoryId, title: `${unit.serialNo} moved to position ${slotId}`, message: target.code, data: { panelId, areaCode: target.code } });
    return { ok: true, moved: changing, serial: unit.serialNo, area: target.code, slot: slotId };
  }

  // ═════════════════════════════════════════════════════════ day replay

  /**
   * One day of the plant, to play back on the twin: where each unit stood and
   * when it moved, the steps worked on it and by whom, the machines' runs and
   * stops, and the events of the day. Built from the same records the live
   * view reads: location history, operations, labour bookings, copper steps,
   * downtime, holds, andon calls, non-conformances and test runs.
   */
  /**
   * The plant as the records say it was, over one day or over several days
   * ending on `date` (a week is seven). Everything is cut to that window; the
   * screen plays the working hours and skips the nights between them.
   */
  async replay(user: Actor, date?: string, days?: string | number) {
    requirePermission(user, 'production:read');
    const factoryId = factoryOf(user);
    const now = Date.now();
    const { cal, timeZone } = await this.schedule.calendar(factoryId);
    const startOf = (d: number) => { const g = d * DAY; return g - cal.offset(g); };
    const iso = (d: number) => new Date(d * DAY).toISOString().slice(0, 10);
    let day = cal.dayIndex(now);
    if (date) {
      const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
      if (!m) throw new BadRequestException('date must be YYYY-MM-DD');
      day = Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY);
    }
    if (startOf(day) > now) throw new BadRequestException('That day has not started yet');
    if (days != null && days !== '' && !/^\d+$/.test(String(days))) throw new BadRequestException('days must be a whole number from 1 to 14');
    const span = Math.max(1, Math.min(14, Number(days) || 1));
    const firstDay = day - (span - 1);
    // the window replayed: from the start of the first day to the end of the last, or to now
    const dayStart = startOf(firstDay);
    const dayEnd = Math.min(startOf(day + 1), now);
    const from = new Date(dayStart), to = new Date(dayEnd);
    const p = await this.plant(factoryId);
    const { layout, areas } = p;
    const areaCode = (id: string | null | undefined) => (id ? p.areaCode.get(id) ?? null : null);
    const stores = areas.find((a) => a.type === 'STORES')?.code ?? null;

    const [panels, labour, attendance, employees, copperOps, downtime, andon, holds, ncrs, safety, runs, fats, recent, objects] = await Promise.all([
      this.prisma.panelUnit.findMany({
        where: { factoryId, status: { notIn: ['PLANNED', 'SCRAPPED'] }, OR: [{ shippedAt: null }, { shippedAt: { gte: from } }], AND: [{ OR: [{ startedAt: { lt: to } }, { panelLocationEvents: { some: { createdAt: { lt: to } } } }] }] },
        select: {
          id: true, serialNo: true, tag: true, jobNo: true, shippedAt: true, productionOrder: { select: { orderNo: true } },
          panelLocationEvents: { where: { createdAt: { lt: to } }, select: { createdAt: true, areaId: true }, orderBy: { createdAt: 'asc' } },
          panelOperations: { select: { id: true, opNo: true, name: true, nameAr: true, areaId: true, startedAt: true, completedAt: true, status: true }, orderBy: { opNo: 'asc' } },
          holds: { where: { createdAt: { lt: to }, OR: [{ releasedAt: null }, { releasedAt: { gt: from } }] }, select: { holdNo: true, reason: true, createdAt: true, releasedAt: true } },
        },
        orderBy: { serialNo: 'asc' },
      }),
      this.prisma.operationLabour.findMany({
        where: { factoryId, startAt: { lt: to }, OR: [{ endAt: null }, { endAt: { gt: from } }] },
        select: { employeeId: true, type: true, startAt: true, endAt: true, operation: { select: { opNo: true, name: true, nameAr: true, panelId: true } } },
        orderBy: { startAt: 'asc' },
      }),
      this.prisma.attendance.findMany({ where: { factoryId, clockIn: { gte: from, lt: to } }, select: { employeeId: true, clockIn: true, clockOut: true }, orderBy: { clockIn: 'asc' } }),
      this.prisma.employee.findMany({ where: { factoryId }, select: { id: true, userId: true, employeeNo: true, name: true, nameAr: true, department: true, teamMembers: { where: { toDate: null }, select: { team: { select: { area: { select: { code: true } } } } }, take: 1 } } }),
      this.prisma.copperOperation.findMany({
        where: { factoryId, machineId: { not: null }, startedAt: { lt: to }, OR: [{ completedAt: { gt: from } }, { completedAt: null, status: 'IN_PROGRESS' }] },
        select: { machineId: true, name: true, nameAr: true, startedAt: true, completedAt: true, operatorId: true, cwo: { select: { cwoNo: true } } },
        orderBy: { startedAt: 'asc' },
      }),
      this.prisma.machineDowntime.findMany({ where: { factoryId, machineId: { not: null }, startAt: { lt: to }, OR: [{ endAt: null }, { endAt: { gt: from } }] }, select: { machineId: true, startAt: true, endAt: true, kind: true, note: true, reasonCode: { select: { name: true, nameAr: true } }, machine: { select: { code: true } } } }),
      this.prisma.andonCall.findMany({ where: { factoryId, createdAt: { gte: from, lt: to } }, select: { createdAt: true, resolvedAt: true, station: { select: { code: true, areaId: true } }, reasonCode: { select: { name: true, nameAr: true } }, panel: { select: { id: true, serialNo: true } } } }),
      this.prisma.hold.findMany({ where: { factoryId, panelId: { not: null }, OR: [{ createdAt: { gte: from, lt: to } }, { releasedAt: { gte: from, lt: to } }] }, select: { holdNo: true, reason: true, createdAt: true, releasedAt: true, panel: { select: { id: true, serialNo: true } } } }),
      this.prisma.ncr.findMany({ where: { factoryId, createdAt: { gte: from, lt: to } }, select: { ncrNo: true, title: true, createdAt: true, panel: { select: { id: true, serialNo: true } } } }),
      this.prisma.safetyAlert.findMany({ where: { factoryId, createdAt: { gte: from, lt: to } }, select: { alertNo: true, type: true, severity: true, note: true, createdAt: true, areaId: true } }),
      this.prisma.testRun.findMany({ where: { factoryId, startedAt: { lt: to }, OR: [{ completedAt: null }, { completedAt: { gt: from } }] }, select: { runNo: true, status: true, startedAt: true, completedAt: true, panel: { select: { id: true, serialNo: true } } } }),
      this.prisma.fatEvent.findMany({ where: { factoryId, OR: [{ startedAt: { gte: from, lt: to } }, { completedAt: { gte: from, lt: to } }] }, select: { fatNo: true, round: true, status: true, startedAt: true, completedAt: true } }),
      this.prisma.panelOperation.findMany({ where: { factoryId, startedAt: { gte: new Date(now - 60 * DAY) } }, select: { startedAt: true } }),
      this.prisma.twinObject.findMany({ where: { sceneId: p.scene.id, panelId: { not: null } }, select: { panelId: true, transform: true }, orderBy: { createdAt: 'asc' } }),
    ]);

    const clip = (a: Date | number, b: Date | number | null) => ({ from: new Date(Math.max(+a, dayStart)).toISOString(), to: new Date(Math.min(b == null ? dayEnd : +b, dayEnd)).toISOString() });
    const events: Array<{ t: string; kind: string; subject: string; text?: string | null; textAr?: string | null; unitId?: string | null; area?: string | null; machineId?: string | null }> = [];
    const inDay = (t: Date | null | undefined): t is Date => !!t && +t >= dayStart && +t < dayEnd;

    // ── where each unit stood: its location history, completed by the areas of the steps worked on it
    type Stay = { from: number; to: number; area: string; unit: string; job: string; slot?: Slot };
    const stays: Stay[] = [];
    const unitRows = panels.map((u) => {
      const marks: Array<{ t: number; area: string }> = [];
      for (const e of u.panelLocationEvents) { const a = areaCode(e.areaId); if (a) marks.push({ t: +e.createdAt, area: a }); }
      for (const o of u.panelOperations) { const a = areaCode(o.areaId); if (a && o.startedAt && +o.startedAt < dayEnd) marks.push({ t: +o.startedAt, area: a }); }
      marks.sort((x, y) => x.t - y.t);
      const path = marks.filter((m, i) => i === 0 || marks[i - 1].area !== m.area);
      const gone = u.shippedAt && +u.shippedAt < dayEnd ? +u.shippedAt : dayEnd;
      const mine: Stay[] = [];
      for (const [i, m] of path.entries()) {
        const end = Math.min(path[i + 1]?.t ?? gone, gone);
        if (end <= dayStart || m.t >= dayEnd || end <= m.t) continue;
        mine.push({ from: Math.max(m.t, dayStart), to: end, area: m.area, unit: u.id, job: u.jobNo ?? u.productionOrder.orderNo });
        if (m.t >= dayStart && i > 0) events.push({ t: new Date(m.t).toISOString(), kind: 'move', subject: u.serialNo, text: m.area, unitId: u.id, area: m.area });
      }
      stays.push(...mine);
      const ops = u.panelOperations.filter((o) => o.startedAt && +o.startedAt < dayEnd && (!o.completedAt || +o.completedAt > dayStart));
      for (const o of u.panelOperations) {
        if (inDay(o.startedAt)) events.push({ t: o.startedAt.toISOString(), kind: 'start', subject: u.serialNo, text: o.name, textAr: o.nameAr, unitId: u.id, area: areaCode(o.areaId) });
        if (inDay(o.completedAt)) events.push({ t: o.completedAt.toISOString(), kind: 'done', subject: u.serialNo, text: o.name, textAr: o.nameAr, unitId: u.id, area: areaCode(o.areaId) });
      }
      return {
        id: u.id, serial: u.serialNo, tag: u.tag, jobNo: u.jobNo, total: u.panelOperations.length,
        done0: u.panelOperations.filter((o) => o.completedAt && +o.completedAt <= dayStart).length,
        stays: mine,
        ops: ops.map((o) => ({ opNo: o.opNo, name: o.name, nameAr: o.nameAr, ...clip(o.startedAt!, o.completedAt), done: !!o.completedAt && +o.completedAt <= dayEnd })),
        holds: u.holds.map((h) => ({ reason: h.reason, ...clip(h.createdAt, h.releasedAt) })),
      };
    }).filter((u) => u.stays.length);

    // positions: a unit keeps the one it has today when it stood in the same area, else the first free one at the time
    const slotsByArea = new Map<string, Slot[]>();
    for (const a of areas) slotsByArea.set(a.code, slotsFor(layout.areas[a.code].slots, layout.areas[a.code]));
    const kept = new Map<string, { area?: string; slot?: string }>();
    for (const o of objects) if (o.panelId && !kept.has(o.panelId)) kept.set(o.panelId, (o.transform ?? {}) as { area?: string; slot?: string });
    const given = new Map<string, Array<{ slot: string; from: number; to: number }>>();
    const freeAt = (area: string, slot: string, from: number, to: number) => !(given.get(area) ?? []).some((g) => g.slot === slot && g.from < to && g.to > from);
    const give = (st: Stay, slot: Slot) => { st.slot = slot; given.set(st.area, [...(given.get(st.area) ?? []), { slot: slot.id, from: st.from, to: st.to }]); };
    const ordered = [...stays].sort((x, y) => x.from - y.from);
    // first the units that stand in the same area today: they keep today's position
    for (const st of ordered) {
      const r = layout.areas[st.area];
      const mine = kept.get(st.unit);
      if (!r || mine?.area !== st.area || !mine.slot || !freeAt(st.area, mine.slot, st.from, st.to)) continue;
      const slot = (slotsByArea.get(st.area) ?? []).find((x) => x.id === mine.slot) ?? (/^X\d+$/.test(mine.slot) ? overflowSlot(r, Number(mine.slot.slice(1)) - 1) : undefined);
      if (slot) give(st, slot);
    }
    for (const st of ordered) {
      const r = layout.areas[st.area];
      if (!r || st.slot) continue;
      let slot = (slotsByArea.get(st.area) ?? []).find((x) => freeAt(st.area, x.id, st.from, st.to));
      for (let n = 0; !slot && n < 200; n++) { const x = overflowSlot(r, n); if (freeAt(st.area, x.id, st.from, st.to)) slot = x; }
      if (slot) give(st, slot);
    }
    const slotAt = (unitId: string, t: number) => stays.find((s) => s.unit === unitId && s.from <= t && s.to > t)?.slot ?? stays.filter((s) => s.unit === unitId && s.slot).sort((a, b) => Math.abs(a.from - t) - Math.abs(b.from - t))[0]?.slot ?? null;

    // ── people: where their bookings put them through the day
    const SIDE = [0, 0.75, -0.75, 1.5, -1.5, 2.25, -2.25];
    const empOfUser = new Map(employees.filter((e) => e.userId).map((e) => [e.userId!, e.id]));
    const work = new Map<string, Array<{ from: string; to: string; unitId: string | null; machineId: string | null; label: string; labelAr: string | null; subject: string; type: string; pos: { x: number; z: number } | null }>>();
    const rank = new Map<string, string[]>();
    const sideOf = (key: string, employeeId: string) => { const l = rank.get(key) ?? []; if (!l.includes(employeeId)) l.push(employeeId); rank.set(key, l); return SIDE[l.indexOf(employeeId) % SIDE.length]; };
    const serialOf = new Map(panels.map((u) => [u.id, u.serialNo]));
    for (const l of labour) {
      const slot = slotAt(l.operation.panelId, Math.max(+l.startAt, dayStart));
      const side = sideOf(`u:${l.operation.panelId}`, l.employeeId);
      const pos = slot ? { x: round2(slot.x + Math.sin(slot.facing) * 1.35 + Math.cos(slot.facing) * side), z: round2(slot.z + Math.cos(slot.facing) * 1.35 - Math.sin(slot.facing) * side) } : null;
      work.set(l.employeeId, [...(work.get(l.employeeId) ?? []), { ...clip(l.startAt, l.endAt), unitId: l.operation.panelId, machineId: null, label: l.operation.name, labelAr: l.operation.nameAr, subject: serialOf.get(l.operation.panelId) ?? '', type: l.type, pos }]);
    }
    const machineRuns = new Map<string, Array<{ from: string; to: string; cwoNo: string; step: string; stepAr: string | null }>>();
    for (const o of copperOps) {
      const span = clip(o.startedAt!, o.completedAt);
      machineRuns.set(o.machineId!, [...(machineRuns.get(o.machineId!) ?? []), { ...span, cwoNo: o.cwo.cwoNo, step: o.name, stepAr: o.nameAr }]);
      const e = o.operatorId ? empOfUser.get(o.operatorId) : null;
      const code = p.machines.find((m) => m.id === o.machineId)?.code;
      const at = code ? layout.machines[code] : undefined;
      if (e && at) {
        const rot = ((at.r ?? 0) * Math.PI) / 180;
        const side = sideOf(`m:${o.machineId}`, e);
        work.set(e, [...(work.get(e) ?? []), { ...span, unitId: null, machineId: o.machineId, label: o.name, labelAr: o.nameAr, subject: o.cwo.cwoNo, type: 'DIRECT', pos: { x: round2(at.x - Math.cos(rot) * 2.1 + Math.sin(rot) * side), z: round2(at.z - Math.sin(rot) * 2.1 + Math.cos(rot) * side) } }]);
      }
    }
    const firstOfType = (...types: string[]) => areas.find((a) => types.includes(a.type))?.code ?? null;
    const homeCount = new Map<string, number>();
    // every time someone was clocked in during the window; a day left open ends with that day
    const att = new Map<string, Array<{ from: number; to: number; open: boolean }>>();
    for (const a of attendance) {
      const endOfDay = startOf(cal.dayIndex(+a.clockIn) + 1);
      const to = Math.min(a.clockOut ? +a.clockOut : endOfDay, dayEnd);
      const from = Math.max(+a.clockIn, dayStart);
      if (to > from) att.set(a.employeeId, [...(att.get(a.employeeId) ?? []), { from, to, open: !a.clockOut && to === dayEnd }]);
    }
    // in order of time, and stretches that run into each other count as one stretch on the floor
    const joined = <T extends { from: number; to: number }>(list: T[]): T[] => {
      const out: T[] = [];
      for (const x of [...list].sort((p, q) => p.from - q.from)) {
        const last = out[out.length - 1];
        if (last && x.from <= last.to) { if (x.to >= last.to) Object.assign(last, x, { from: last.from }); } else out.push({ ...x });
      }
      return out;
    };
    for (const [id, list] of att) att.set(id, joined(list));
    const peopleOut = employees.filter((e) => att.has(e.id) || work.has(e.id)).map((e) => {
      const home = (e.teamMembers[0]?.team.area?.code && layout.areas[e.teamMembers[0].team.area.code] ? e.teamMembers[0].team.area.code : null) ?? firstOfType(...(HOME_AREA[(e.department ?? '').toUpperCase()] ?? [])) ?? stores;
      const r = home ? layout.areas[home] : undefined;
      const k = home ? homeCount.get(home) ?? 0 : 0;
      if (home) homeCount.set(home, k + 1);
      const col = (k % 5) - 2, row = Math.floor(k / 5);
      const homePos = r ? (r.d >= r.w
        ? { x: round2(r.x + r.w / 2 + col * 0.95), z: round2(r.z + r.d - Math.min(6, r.d * 0.2) - row * 0.95) }
        : { x: round2(r.x + r.w - Math.min(6, r.w * 0.2) - row * 0.95), z: round2(r.z + r.d / 2 + col * 0.95) }) : null;
      const a = att.get(e.id) ?? [];
      const segments = (work.get(e.id) ?? []).sort((x, y) => x.from.localeCompare(y.from));
      const lastIn = a[a.length - 1];
      return {
        id: e.id, no: e.employeeNo, name: e.name, nameAr: e.nameAr, department: e.department, home, homePos,
        in: a.length ? new Date(a[0].from).toISOString() : segments[0]?.from ?? null,
        out: lastIn && !lastIn.open ? new Date(lastIn.to).toISOString() : null,
        // on the floor: while clocked in; someone with bookings but no clocking is there for the time of the bookings
        present: (a.length ? a : joined(segments.map((x) => ({ from: +new Date(x.from), to: +new Date(x.to) })))).map((x) => ({ from: new Date(x.from).toISOString(), to: new Date(x.to).toISOString() })),
        work: segments,
      };
    });

    // ── machines and the events of the day
    const machinesOut = p.machines.map((m) => ({
      id: m.id, code: m.code,
      runs: machineRuns.get(m.id) ?? [],
      down: downtime.filter((d) => d.machineId === m.id).map((d) => ({ ...clip(d.startAt, d.endAt), reason: d.reasonCode?.name ?? d.note ?? null, reasonAr: d.reasonCode?.nameAr ?? null })),
    }));
    for (const d of downtime) {
      const area = areaCode(p.machines.find((m) => m.id === d.machineId)?.areaId);
      if (inDay(d.startAt)) events.push({ t: d.startAt.toISOString(), kind: 'down', subject: d.machine?.code ?? '', text: d.reasonCode?.name ?? d.note, textAr: d.reasonCode?.nameAr ?? null, machineId: d.machineId, area });
      if (inDay(d.endAt)) events.push({ t: d.endAt.toISOString(), kind: 'up', subject: d.machine?.code ?? '', machineId: d.machineId, area });
    }
    for (const a of andon) events.push({ t: a.createdAt.toISOString(), kind: 'andon', subject: a.station.code, text: a.reasonCode.name, textAr: a.reasonCode.nameAr, unitId: a.panel?.id ?? null, area: areaCode(a.station.areaId) });
    for (const h of holds) {
      if (inDay(h.createdAt)) events.push({ t: h.createdAt.toISOString(), kind: 'hold', subject: h.panel?.serialNo ?? h.holdNo, text: h.reason, unitId: h.panel?.id ?? null });
      if (inDay(h.releasedAt)) events.push({ t: h.releasedAt.toISOString(), kind: 'release', subject: h.panel?.serialNo ?? h.holdNo, text: h.holdNo, unitId: h.panel?.id ?? null });
    }
    for (const n of ncrs) events.push({ t: n.createdAt.toISOString(), kind: 'ncr', subject: n.ncrNo, text: n.title, unitId: n.panel?.id ?? null });
    for (const s of safety) events.push({ t: s.createdAt.toISOString(), kind: 'safety', subject: s.alertNo, text: [s.type, s.note].filter(Boolean).join(': '), area: areaCode(s.areaId) });
    for (const r of runs) {
      if (inDay(r.startedAt)) events.push({ t: r.startedAt.toISOString(), kind: 'test', subject: r.panel.serialNo, text: r.runNo, unitId: r.panel.id });
      if (inDay(r.completedAt)) events.push({ t: r.completedAt.toISOString(), kind: 'tested', subject: r.panel.serialNo, text: `${r.runNo} ${r.status}`, unitId: r.panel.id });
    }
    for (const f of fats) {
      if (inDay(f.startedAt)) events.push({ t: f.startedAt.toISOString(), kind: 'fat', subject: f.fatNo, text: `FAT-${f.round}` });
      if (inDay(f.completedAt)) events.push({ t: f.completedAt.toISOString(), kind: 'fat-closed', subject: f.fatNo, text: f.status });
    }
    events.sort((a, b) => a.t.localeCompare(b.t));

    const windows = cal.windows(day);
    const recentDays = [...new Set(recent.map((o) => cal.dayIndex(o.startedAt!.getTime())))].sort((a, b) => b - a).slice(0, 45).map(iso);
    // the working hours of every day of the window: what the screen plays, with the nights in between skipped
    const shifts: Array<{ date: string; start: string; end: string }> = [];
    for (let d = firstDay; d <= day; d++) {
      const w = cal.windows(d);
      if (w.length && w[0][0] < dayEnd) shifts.push({ date: iso(d), start: new Date(w[0][0]).toISOString(), end: new Date(Math.min(w[w.length - 1][1], dayEnd)).toISOString() });
    }
    return {
      date: iso(day), first: iso(firstDay), span, timeZone, from: from.toISOString(), to: to.toISOString(), live: dayEnd === now,
      shift: windows.length ? { start: new Date(windows[0][0]).toISOString(), end: new Date(windows[windows.length - 1][1]).toISOString() } : null,
      shifts,
      days: recentDays,
      units: unitRows.map((u) => ({ ...u, stays: u.stays.filter((s) => s.slot).map((s) => ({ from: new Date(s.from).toISOString(), to: new Date(s.to).toISOString(), area: s.area, slot: s.slot! })) })),
      people: peopleOut,
      machines: machinesOut,
      events,
    };
  }

  // ═════════════════════════════════════════════════════════ the days ahead

  /**
   * The forecast of the plant: when every order and unit is expected to
   * finish with the range of each date, where work will wait, what could make
   * an order late and what the forecast took for granted. With changes it is
   * a scenario (one more crew, overtime, a stop, late material, a new order),
   * set against the forecast as things stand. With `play` the answer also
   * carries the days ahead in the shape of a replay, so the same scene that
   * shows the past shows the plan: units moving through the bays, crews at
   * the steps, machines running.
   */
  async forecast(user: Actor, opts: { changes?: Change[]; play?: boolean; fresh?: boolean } = {}) {
    requirePermission(user, 'production:read');
    const factoryId = factoryOf(user);
    const built = opts.changes?.length ? await this.forecasts.scenario(factoryId, opts.changes) : await this.forecasts.baseline(factoryId, !!opts.fresh);
    const out = { ...built.out, canSave: maySaveScenario(user) };
    if (!opts.play) return out;
    const p = await this.plant(factoryId);
    const objects = await this.prisma.twinObject.findMany({ where: { sceneId: p.scene.id, panelId: { not: null } }, select: { panelId: true, transform: true }, orderBy: { createdAt: 'asc' } });
    const kept = new Map<string, { area?: string; slot?: string }>();
    for (const o of objects) if (o.panelId && !kept.has(o.panelId)) kept.set(o.panelId, (o.transform ?? {}) as { area?: string; slot?: string });
    return { ...out, play: forecastPlay(built.plan, { timeZone: built.out.timeZone, layout: p.layout, areas: p.areas, stations: p.stations, machines: p.machines, kept }) };
  }
}

/** DXF text is UTF-8 from recent CAD programs and Latin-1 from older ones; DWG and binary DXF are named so the user knows what to do. */
function decodeDxf(buffer: Buffer): string {
  const head = buffer.subarray(0, 22).toString('latin1');
  if (/^AC10\d\d/.test(head)) throw new BadRequestException('This is a DWG file. Open it in the CAD program and save it as DXF (ASCII), then import the DXF.');
  if (head.startsWith('AutoCAD Binary DXF')) throw new BadRequestException('This is a binary DXF. Save the drawing as ASCII DXF and import it again.');
  const utf8 = buffer.toString('utf8');
  return utf8.includes('\uFFFD') ? buffer.toString('latin1') : utf8.replace(/^\uFEFF/, '');
}
