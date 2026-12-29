import { Body, Controller, Get, Header, HttpCode, Param, Post, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { AuditLog } from '../../common/decorators/audit-log.decorator';
import { type Actor, factoryOf, requirePermission } from './common';
import { PrepService } from './prep.service';
import { CopperService } from './copper.service';
import { FloorService } from './floor.service';
import { ProductionService } from './production.service';
import { ShippingService } from './shipping.service';
import { AnalyticsService } from './analytics.service';
import { AiService } from './ai.service';
import { ErpService } from './erp.service';
import { TestService } from './test.service';
import { WatchdogService } from './watchdog.service';

type Body_ = Record<string, any>;

// ═════════════════════════════════════════════════════════ PP-01..PP-11

@ApiTags('Production preparation')
@ApiBearerAuth('JWT-auth')
@Controller('prep')
export class PrepController {
  constructor(private readonly svc: PrepService, private readonly production: ProductionService) {}

  @Get('board') @ApiOperation({ summary: 'Work orders in preparation, by status (PP-01..PP-11)' })
  board(@CurrentUser() u: Actor) { return this.svc.board(u); }
  @Get('orders/:id') detail(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.detail(u, id); }
  @Get('orders/:id/readiness') readiness(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.readiness(u, id); }
  @Post('orders/:id/intake') @ApiOperation({ summary: 'PP-01/02: build the production package from ERP and engineering data' })
  intake(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.intake(u, id); }
  @Post('orders/:id/review') @AuditLog('PACKAGE_REVIEW') @ApiOperation({ summary: 'PP-03: supervisor approves the package or returns it for correction' })
  review(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.reviewPackage(u, id, b as never); }
  @Post('orders/:id/material-requests') @ApiOperation({ summary: 'PP-04: material requests to the steel and material warehouses' })
  requests(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.issueMaterialRequests(u, id); }
  @Post('lines/:id') @ApiOperation({ summary: 'PP-05..PP-08: warehouse availability per line' })
  line(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.updateLine(u, id, b as never); }
  @Post('requests/:id/confirm') confirm(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.confirmRequest(u, id); }
  @Post('orders/:id/evaluate') @ApiOperation({ summary: 'PP-09: evaluate availability and raise the Short Material Report' })
  evaluate(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.evaluate(u, id); }
  @Post('shortages/:id/plan') @ApiOperation({ summary: 'PP-10: material planner replenishment (Kanban / PR / ETA)' })
  plan(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.planShortage(u, id, b as never); }
  @Post('shortages/:id/resolve') resolve(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.resolveShortage(u, id); }
  @Post('orders/:id/approve') @AuditLog('READINESS_APPROVE') @ApiOperation({ summary: 'PP-11: approve for production (or authorized override) and release' })
  approve(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.approve(u, id, b as never, (x, oid) => this.production.release(x, oid)); }
  @Post('orders/:id/hold') @AuditLog('ORDER_HOLD') hold(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.hold(u, id, b as never); }
  @Post('exchanges') exchange(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.exchange(u, b as never); }
  @Post('exchanges/:id/decide') decide(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.decideExchange(u, id, b as never); }
}

// ═════════════════════════════════════════════════════════ copper shop CS-01..CS-24

@ApiTags('Copper and busbar')
@ApiBearerAuth('JWT-auth')
@Controller('copper')
export class CopperController {
  constructor(private readonly svc: CopperService) {}

  @Get('board') board(@CurrentUser() u: Actor) { return this.svc.board(u); }
  @Post('orders/generate') @AuditLog('COPPER_WO_GENERATE') generate(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.generate(u, b as never); }
  @Get('orders/:id') detail(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.detail(u, id); }
  @Post('orders/:id/check-drawing') checkDrawing(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.checkDrawing(u, id); }
  @Post('orders/:id/request-material') requestMaterial(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.requestMaterial(u, id); }
  @Post('orders/:id/issue') issue(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.issueMaterial(u, id, b as never); }
  @Post('issues/:id/verify-heat') verifyHeat(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.verifyHeat(u, id, b as never); }
  @Post('ops/:id/start') startOp(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.startOp(u, id, b as never); }
  @Post('ops/:id/complete') completeOp(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.completeOp(u, id, b as never); }
  @Post('orders/:id/inspect') @AuditLog('COPPER_INSPECT') inspect(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.inspect(u, id, b as never); }
  @Post('orders/:id/rework') rework(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.rework(u, id, b as never); }
  @Post('orders/:id/pack') pack(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.pack(u, id); }
  @Post('orders/:id/transfer') transfer(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.transfer(u, id, b as never); }
  @Post('orders/:id/receive') receive(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.receive(u, id); }
  @Post('orders/:id/outsource') outsource(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.outsource(u, id, b as never); }
  @Post('outsourcing/:id/approve') approveOutsource(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.approveOutsource(u, id); }
  @Post('outsourcing/:id/dispatch') dispatchOutsource(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.dispatchOutsource(u, id); }
  @Post('outsourcing/:id/return') returnOutsource(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.returnOutsource(u, id, b as never); }
  @Post('gate-passes') gatePass(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.gatePass(u, b as never); }
  @Post('gate-passes/:id') decideGatePass(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.decideGatePass(u, id, b as never); }
  @Post('scrap') scrap(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.requestScrap(u, b as never); }
  @Post('scrap/:id/decide') @AuditLog('SCRAP_DECISION') decideScrap(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.decideScrap(u, id, b as never); }
  @Post('scrap/:id/quality') @AuditLog('RETURN_QUALITY_CHECK') checkReturn(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.checkReturn(u, id, b as never); }
  @Post('waste') waste(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.requestWaste(u, b as never); }
  @Post('waste/:id/decide') decideWaste(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.decideWaste(u, id, b as never); }
}

@ApiTags('Equipment')
@ApiBearerAuth('JWT-auth')
@Controller('equipment')
export class EquipmentController {
  constructor(private readonly svc: CopperService) {}

  @Get() list(@CurrentUser() u: Actor) { return this.svc.equipment(u); }
  @Post('downtime') start(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.startDowntime(u, b as never); }
  @Post('downtime/:id/end') end(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.endDowntime(u, id); }
  @Post('machines/:id/maintenance') maintenance(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.maintenance(u, id, b as never); }
}

// ═════════════════════════════════════════════════════════ shop floor: OP, approvals, CT, nameplates, snags, handover, IQI

@ApiTags('Shop floor')
@ApiBearerAuth('JWT-auth')
@Controller('floor')
export class FloorController {
  constructor(private readonly svc: FloorService) {}

  @Get('precheck') @ApiOperation({ summary: 'OP-01..OP-05: what the operator must review, verify and acknowledge' })
  precheck(@CurrentUser() u: Actor, @Query() q: Record<string, string>) { return this.svc.precheck(u, q); }
  @Post('precheck/docs') docs(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.reviewDocs(u, b); }
  @Post('precheck/tools') tools(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.verifyTools(u, b as never); }
  @Post('precheck/safety') safety(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.acknowledge(u, b as never); }

  @Get('approvals') approvals(@CurrentUser() u: Actor) { return this.svc.approvals(u); }
  @Post('ops/:id/approve') @AuditLog('STAGE_APPROVAL') @ApiOperation({ summary: 'UC-016/017: approve a completed stage and release it to the next department' })
  approve(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.approve(u, id, b as never); }

  @Post('panels/:id/ct') ct(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.ct(u, id, b as never); }
  @Post('ct/:id/verify') verifyCt(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.verifyCt(u, id, b as never); }
  @Get('panels/:id/nameplates') nameplates(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.nameplatesOf(u, id); }
  @Post('nameplates') addNameplate(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.addNameplate(u, b as never); }
  @Post('nameplates/:id') nameplate(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.nameplate(u, id, b as never); }
  @Post('snags') snag(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.snag(u, b as never); }
  @Post('snags/:id/close') closeSnag(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.closeSnag(u, id); }
  @Get('handovers') handovers(@CurrentUser() u: Actor) { return this.svc.handovers(u); }
  @Post('handovers') handover(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.handover(u, b as never); }
  @Post('handovers/:id/ack') ack(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.ackHandover(u, id); }
  @Post('panels/:id/customer-tag') @AuditLog('CUSTOMER_TAG') tag(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.customerTag(u, id, b as never); }

  @Get('iqi') iqiQueue(@CurrentUser() u: Actor) { return this.svc.iqiQueue(u); }
  @Post('panels/:id/iqi') @ApiOperation({ summary: 'IQI-01/02: start the integrated quality inspection' })
  startIqi(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.startIqi(u, id); }
  @Get('iqi/:id') iqi(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.iqi(u, id); }
  @Post('iqi/:id/record') recordIqi(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.recordIqi(u, id, b as never); }
  @Post('iqi/:id/decide') @AuditLog('IQI_DECISION') decideIqi(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.decideIqi(u, id, b as never); }
  @Post('iqi/:id/approve') @AuditLog('IQI_APPROVAL') @ApiOperation({ summary: 'IQI-09: Quality Supervisor approves for FAT, or the NCR is issued' })
  approveIqi(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.approveIqi(u, id, b as never); }
}

// ═════════════════════════════════════════════════════════ FAT-1 / FAT-2

@ApiTags('Test')
@ApiBearerAuth('JWT-auth')
@Controller('fat')
export class FatController {
  constructor(private readonly svc: TestService) {}

  @Get('board') board(@CurrentUser() u: Actor) { return this.svc.fatBoard(u); }
  @Post() @AuditLog('FAT_SCHEDULE') schedule(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.scheduleFat(u, b as never); }
  @Post(':id/start') start(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.startFat(u, id); }
  @Post(':id/fat2') @AuditLog('FAT2_SCHEDULE') fat2(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.scheduleFat2(u, id, b as never); }
  @Post('findings/:id/action') action(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.findingAction(u, id, b as never); }
  @Post('findings/:id/verify') verify(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.verifyFinding(u, id, b as never); }
}

// ═════════════════════════════════════════════════════════ SH-01..SH-04

@ApiTags('Shipping preparation')
@ApiBearerAuth('JWT-auth')
@Controller('shipping')
export class ShippingController {
  constructor(private readonly svc: ShippingService) {}

  @Get('board') board(@CurrentUser() u: Actor) { return this.svc.board(u); }
  @Post('panels/:id/open') open(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.open(u, id, b as never); }
  @Post(':id/remove-temporary') remove(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.removeTemporary(u, id); }
  @Post(':id/tags') tag(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.tag(u, id, b as never); }
  @Post('kit/:id') kit(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.kitItem(u, id, b as never); }
  @Post(':id/packing/start') startPacking(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.startPacking(u, id); }
  @Post(':id/packing/complete') completePacking(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.completePacking(u, id, b as never); }
  @Post(':id/damage/verify') verifyDamage(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.verifyDamage(u, id); }
  @Post(':id/ready') @AuditLog('SHIP_READY') ready(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.ready(u, id); }
  @Post('panels/:id/archive') @AuditLog('RECORD_ARCHIVE') @ApiOperation({ summary: 'SH-04: archive the Manufacturing Record and close the work order' })
  archive(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.archive(u, id); }
}

// ═════════════════════════════════════════════════════════ KPIs, dashboards, reports, insights

@ApiTags('Analytics')
@ApiBearerAuth('JWT-auth')
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly svc: AnalyticsService, private readonly watchdog: WatchdogService, private readonly ai: AiService) {}

  @Get('kpis') @ApiOperation({ summary: "The client's KPI catalogue with current values, targets and trend" })
  kpis(@CurrentUser() u: Actor, @Query() q: Record<string, string>) { return this.svc.kpis(u, q); }
  @Post('kpis/snapshot') snapshot(@CurrentUser() u: Actor) { requirePermission(u, 'config:write'); return this.svc.snapshot(factoryOf(u)); }
  @Get('dashboards/:kind') @ApiOperation({ summary: 'Executive, shop-floor, supervisor and quality dashboards (SOR §15)' })
  dashboard(@CurrentUser() u: Actor, @Param('kind') kind: string) { return this.svc.dashboard(u, kind); }
  @Get('reports') reports() { return this.svc.catalogue(); }
  @Get('reports/:code') report(@CurrentUser() u: Actor, @Param('code') code: string, @Query() q: Record<string, string>) { return this.svc.report(u, code, q); }
  @Get('reports/:code/csv') @Header('Content-Type', 'text/csv; charset=utf-8')
  async csv(@CurrentUser() u: Actor, @Param('code') code: string, @Query() q: Record<string, string>, @Res() res: Response) {
    const r = await this.svc.reportCsv(u, code, q);
    res.setHeader('Content-Disposition', `attachment; filename="${r.filename}"`);
    res.send(r.csv);
  }
  @Post('reports/:code/xlsx') @HttpCode(200)
  @ApiOperation({ summary: 'A report as a formatted Excel workbook: brand band, period, opening figures, typed cells, totals, filter, A4 print set-up; reads right to left in Arabic' })
  async xlsx(@CurrentUser() u: Actor, @Param('code') code: string, @Body() b: Record<string, unknown>, @Res() res: Response) {
    const r = await this.svc.reportXlsx(u, code, b as never);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${r.filename}"`);
    res.send(r.buffer);
  }
  @Get('insights') @ApiOperation({ summary: 'Phase 2 (UC-093..UC-099): delay, shortage, quality, torque and maintenance risk; schedule suggestion' })
  insights(@CurrentUser() u: Actor) { return this.svc.insights(u); }
  @Get('ai') @ApiOperation({ summary: 'AI centre (MES-06, EL-26): the briefing of the plant, ranked recommendations with their evidence, the delivery forecast, the loading sequence, quality risk per unit and step, each with the accuracy measured on the plant\'s own history' })
  aiCentre(@CurrentUser() u: Actor) { return this.ai.centre(u); }
  @Post('watchdog/run') runWatchdog(@CurrentUser() u: Actor) { requirePermission(u, 'config:write'); return this.watchdog.check(factoryOf(u)); }
  @Get('alert-settings') @ApiOperation({ summary: 'SOR §14: alert thresholds of this plant (downtime, andon, slow operation, scrap, shortage, late start, PM)' })
  alertSettings(@CurrentUser() u: Actor) { return this.watchdog.getSettings(u); }
  @Post('alert-settings') @AuditLog('ALERT_SETTINGS') saveAlertSettings(@CurrentUser() u: Actor, @Body() b: Body_) { return this.watchdog.saveSettings(u, b as never); }
}

// ═════════════════════════════════════════════════════════ INT-001

@ApiTags('ERP integration')
@ApiBearerAuth('JWT-auth')
@Controller('erp')
export class ErpController {
  constructor(private readonly svc: ErpService) {}

  @Post('inbound/work-orders') @AuditLog('ERP_INBOUND') @ApiOperation({ summary: 'INT-001: released job + PRIF from Oracle creates work orders and starts preparation' })
  inbound(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.inbound(u, b as never); }
  @Get('sample') sample(@CurrentUser() u: Actor, @Query('project') project?: string, @Query('family') family?: string) { return this.svc.sample(u, project, family); }
  @Get('log') log(@CurrentUser() u: Actor) { return this.svc.log(u); }
}
