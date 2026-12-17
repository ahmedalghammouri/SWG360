import { Injectable } from '@nestjs/common';

import { PrismaService } from '../../database/prisma.service';
import { type Actor, factoryOf, requirePermission } from './common';
import { KpiService } from './kpi.service';
import { ShopFloorService } from './shop-floor.service';
import { AREA_LAYOUT, LAYOUT_SOURCE, SLOT_GROUP, SLOT_GROUP_GAP, SLOT_PITCH, type AreaSpec } from './twin.layout';

export interface Rect { x: number; z: number; w: number; d: number }
export interface Slot { id: string; x: number; z: number; /** direction the front door faces, radians about the vertical axis */ facing: number }

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Digital twin (level T1, live status): the plant laid out in metres from the
 * area master data, with every unit in work standing in its position, the
 * stations and crews with their live state, machines and cranes, holds and
 * andon calls. A unit keeps its position while it is in an area (the unit
 * stays put and the crews come to it), stored as a TwinObject of the scene.
 */
@Injectable()
export class TwinService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly kpi: KpiService,
    private readonly floor: ShopFloorService,
  ) {}

  async state(user: Actor) {
    requirePermission(user, 'production:read');
    const factoryId = factoryOf(user);
    const [factory, areas, board, wip, machines, downtime, tools] = await Promise.all([
      this.prisma.factory.findUnique({ where: { id: factoryId }, select: { name: true, twinLevel: true } }),
      this.prisma.area.findMany({ where: { factoryId, isActive: true }, orderBy: { sortOrder: 'asc' } }),
      this.floor.board(user),
      this.kpi.wipBoard(factoryId),
      this.prisma.machine.findMany({ where: { factoryId, isActive: true }, orderBy: { code: 'asc' } }),
      this.prisma.machineDowntime.findMany({ where: { factoryId, endAt: null, machineId: { not: null } }, include: { reasonCode: { select: { name: true, nameAr: true } } } }),
      this.prisma.tool.findMany({ where: { factoryId, calibrationStatus: { not: 'VALID' } }, select: { assetNo: true, name: true, calibrationStatus: true, calibrationDue: true, location: true } }),
    ]);
    const scene = await this.scene(factoryId, factory?.twinLevel ?? 'T1');

    // ── areas: rectangles from the layout, sized by their m²
    const rects = new Map<string, Rect>();
    let fallbackX = 0;
    for (const a of areas) {
      const spec: AreaSpec = AREA_LAYOUT[a.code] ?? { x: fallbackX, z: 120, d: 20, slots: 'one-row' };
      const m2 = a.areaM2 ?? 400;
      const w = spec.w ?? m2 / (spec.d ?? 20);
      const d = spec.d ?? m2 / (spec.w ?? 20);
      rects.set(a.code, { x: spec.x, z: spec.z, w: round2(w), d: round2(d) });
      if (!AREA_LAYOUT[a.code]) fallbackX += w + 2;
    }
    const building = {
      w: round2(Math.max(...[...rects.values()].map((r) => r.x + r.w))),
      d: round2(Math.max(...[...rects.values()].map((r) => r.z + r.d))),
    };

    // ── unit positions (kept while a unit stays in its area)
    const slotsByArea = new Map<string, Slot[]>();
    for (const a of areas) slotsByArea.set(a.code, slotsFor(AREA_LAYOUT[a.code]?.slots ?? 'one-row', rects.get(a.code)!));
    const placed = await this.place(scene.id, wip.map((p) => ({ id: p.id, serial: p.serialNo, job: p.jobNo ?? p.productionOrder.orderNo, area: p.currentArea?.code ?? null })), slotsByArea);

    // ── crews on units, from the live steps on the stations
    const stationRows = board.areas.flatMap((a) => a.stations);
    const crewOn = new Map<string, { people: string[]; peopleAr: string[]; stations: string[]; step: { opNo: number; name: string; nameAr: string | null; status: string; pct: number | null } }>();
    for (const s of stationRows) for (const c of s.current) {
      const e = crewOn.get(c.panelId) ?? { people: [], peopleAr: [], stations: [], step: { opNo: c.opNo, name: c.name, nameAr: c.nameAr ?? null, status: c.status, pct: c.pct } };
      e.people.push(...c.people); e.peopleAr.push(...c.peopleAr); e.stations.push(s.code);
      crewOn.set(c.panelId, e);
    }

    const units = wip.map((p) => {
      const area = p.currentArea?.code ?? null;
      const crew = crewOn.get(p.id);
      return {
        id: p.id, serial: p.serialNo, tag: p.tag, status: p.status, jobNo: p.jobNo, orderNo: p.productionOrder.orderNo,
        project: p.productionOrder.salesOrderLine?.salesOrder?.project ?? null, plannedEnd: p.productionOrder.plannedEnd,
        progress: p.progress, opsDone: p.opsDone, opsTotal: p.opsTotal,
        current: p.current ? { opNo: p.current.opNo, name: p.current.name, nameAr: p.current.nameAr, status: p.current.status, startedAt: p.current.startedAt } : null,
        stage: p.stage, holds: p.holds, area, station: p.currentStation?.code ?? null,
        slot: placed.get(p.id) ?? null,
        crew: crew ? { people: [...new Set(crew.people)], peopleAr: [...new Set(crew.peopleAr)], stations: crew.stations, step: crew.step } : null,
      };
    });

    // ── stations, machines and cranes placed in their area
    const areaOf = new Map(areas.map((a) => [a.id, a.code]));
    const stationsOut = board.areas.map((a) => {
      const r = rects.get(a.code);
      const n = a.stations.length;
      return a.stations.map((s, i) => ({
        id: s.id, code: s.code, name: s.name, nameAr: s.nameAr, type: s.type, area: a.code, state: s.state,
        pos: r ? { x: round2(r.x + (r.w * (i + 1)) / (n + 1)), z: round2(r.z + r.d - 2.5) } : null,
        current: s.current.map((c) => ({ panelId: c.panelId, serial: c.serial, opNo: c.opNo, name: c.name, nameAr: c.nameAr, status: c.status, people: c.people, peopleAr: c.peopleAr, pct: c.pct, blockedReason: c.blockedReason })),
        andon: s.andon, downtime: s.downtime,
      }));
    }).flat();

    const down = new Map(downtime.map((d) => [d.machineId!, d]));
    const perArea = new Map<string, number>();
    const machinesOut = machines.map((m) => {
      const area = m.areaId ? areaOf.get(m.areaId) ?? null : null;
      const r = area ? rects.get(area) : undefined;
      const crane = m.type === 'CRANE';
      const i = crane ? 0 : perArea.get(area ?? '') ?? 0;
      if (!crane) perArea.set(area ?? '', i + 1);
      const slotted = area ? (AREA_LAYOUT[area]?.slots ?? 'none') !== 'none' : false;
      const pos = !r ? null : crane
        ? { x: round2(r.x + r.w / 2), z: round2(r.z + r.d / 2) }
        : slotted
          ? { x: round2(r.x + 6 + i * 5), z: round2(r.z + 3) }
          : { x: round2(r.x + r.w / 2), z: round2(r.z + 5 + i * Math.min(11, (r.d - 10) / Math.max(1, machines.filter((x) => x.areaId === m.areaId && x.type !== 'CRANE').length - 1))) };
      const d = down.get(m.id);
      return {
        id: m.id, code: m.code, name: m.name, nameAr: m.nameAr, type: m.type, area, status: d ? 'DOWN' : m.status, pos, span: crane && r ? r.w : null,
        downtime: d ? { reason: d.reasonCode?.name ?? null, reasonAr: d.reasonCode?.nameAr ?? null, minutes: Math.round((Date.now() - d.startAt.getTime()) / 60_000) } : null,
        nextPmDue: m.nextPmDue,
      };
    });

    const areasOut = areas.map((a) => {
      const st = stationsOut.filter((s) => s.area === a.code);
      const us = units.filter((u) => u.area === a.code);
      const short = a.name.split(' — ')[0];
      const toolAlerts = tools.filter((t) => t.location && t.location.toLowerCase().startsWith(short.toLowerCase()));
      return {
        id: a.id, code: a.code, name: a.name, nameAr: a.nameAr, type: a.type, areaM2: a.areaM2, craneT: a.craneCapacityT, restricted: a.isRestricted,
        rect: rects.get(a.code)!, slots: slotsByArea.get(a.code) ?? [],
        units: us.length, held: us.filter((u) => u.holds.length).length,
        running: st.filter((s) => s.state === 'running').length,
        attention: st.filter((s) => s.state === 'andon' || s.state === 'down' || s.state === 'blocked').length + us.filter((u) => u.holds.length).length,
        tools: toolAlerts.map((t) => ({ assetNo: t.assetNo, name: t.name, status: t.calibrationStatus, due: t.calibrationDue })),
      };
    });

    return {
      generatedAt: board.generatedAt,
      scene: { id: scene.id, name: scene.name, level: scene.level, factory: factory?.name ?? null, source: LAYOUT_SOURCE, building },
      shift: board.shift,
      kpis: board.kpis,
      areas: areasOut,
      stations: stationsOut,
      machines: machinesOut,
      units,
    };
  }

  /** The factory's active twin scene, created on first use. */
  private async scene(factoryId: string, level: 'T0' | 'T1' | 'T2' | 'T3') {
    const found = await this.prisma.twinScene.findFirst({ where: { factoryId, isActive: true }, orderBy: { createdAt: 'asc' } });
    if (found) return found;
    return this.prisma.twinScene.create({ data: { factoryId, name: 'Plant twin', level: level === 'T0' ? 'T1' : level, isActive: true } });
  }

  /**
   * Keep each unit in the position it was given in its area; give a new
   * arrival the free position next to a unit of the same job, else the first
   * free one. Positions are stored on the scene's TwinObjects.
   */
  private async place(sceneId: string, units: Array<{ id: string; serial: string; job: string; area: string | null }>, slotsByArea: Map<string, Slot[]>) {
    const objects = await this.prisma.twinObject.findMany({ where: { sceneId, panelId: { in: units.map((u) => u.id) } } });
    const byPanel = new Map(objects.map((o) => [o.panelId!, o]));
    const result = new Map<string, Slot & { area: string }>();
    const taken = new Map<string, Set<string>>();
    const jobAt = new Map<string, string>(); // area:slot -> job
    const take = (area: string, slot: string, job: string) => {
      const s = taken.get(area) ?? new Set<string>();
      s.add(slot); taken.set(area, s); jobAt.set(`${area}:${slot}`, job);
    };

    // keep valid positions first
    for (const u of units) {
      const o = byPanel.get(u.id);
      const t = o?.transform as { area?: string; slot?: string } | null | undefined;
      if (!u.area || !t?.area || t.area !== u.area) continue;
      const slot = slotsByArea.get(u.area)?.find((s) => s.id === t.slot);
      if (!slot || taken.get(u.area)?.has(slot.id)) continue;
      take(u.area, slot.id, u.job);
      result.set(u.id, { ...slot, area: u.area });
    }
    // then place new arrivals, oldest serial first
    for (const u of [...units].sort((a, b) => a.serial.localeCompare(b.serial))) {
      if (!u.area || result.has(u.id)) continue;
      const slots = slotsByArea.get(u.area) ?? [];
      const free = slots.filter((s) => !taken.get(u.area!)?.has(s.id));
      if (!free.length) continue;
      const nextToJob = free.find((s) => {
        const i = slots.indexOf(s);
        return [slots[i - 1], slots[i + 1]].some((n) => n && jobAt.get(`${u.area}:${n.id}`) === u.job);
      });
      const slot = nextToJob ?? free[0];
      take(u.area, slot.id, u.job);
      result.set(u.id, { ...slot, area: u.area });
      const transform = { area: u.area, slot: slot.id, x: slot.x, z: slot.z, facing: slot.facing };
      const o = byPanel.get(u.id);
      if (o) await this.prisma.twinObject.update({ where: { id: o.id }, data: { transform } });
      else await this.prisma.twinObject.create({ data: { sceneId, name: u.serial, panelId: u.id, transform } });
    }
    return result;
  }
}

/** Unit positions in an area: two rows facing a central aisle, or one row across the area. */
function slotsFor(kind: 'two-rows' | 'one-row' | 'none', r: Rect): Slot[] {
  if (kind === 'none') return [];
  const along = (from: number, to: number) => {
    const out: number[] = [];
    let p = from, k = 0;
    while (p <= to) { out.push(round2(p)); k += 1; p += SLOT_PITCH + (k % SLOT_GROUP === 0 ? SLOT_GROUP_GAP : 0); }
    return out;
  };
  if (kind === 'two-rows') {
    const zs = along(r.z + 8, r.z + r.d - 8);
    return [
      ...zs.map((z, i) => ({ id: `A${String(i + 1).padStart(2, '0')}`, x: round2(r.x + 4), z, facing: Math.PI / 2 })),
      ...zs.map((z, i) => ({ id: `B${String(i + 1).padStart(2, '0')}`, x: round2(r.x + r.w - 4), z, facing: -Math.PI / 2 })),
    ];
  }
  return along(r.x + 3, r.x + r.w - 3).map((x, i) => ({ id: `R${String(i + 1).padStart(2, '0')}`, x, z: round2(r.z + r.d / 2), facing: Math.PI }));
}
