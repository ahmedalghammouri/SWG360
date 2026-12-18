import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import * as QRCode from 'qrcode';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { AuditLog } from '../../common/decorators/audit-log.decorator';
import { type Actor, factoryOf } from './common';
import { ProductionService } from './production.service';
import { QualityService } from './quality.service';
import { TestService } from './test.service';
import { TraceService } from './trace.service';
import { DossierService } from './dossier.service';
import { SafetyService } from './safety.service';
import { KpiService } from './kpi.service';
import { IntegrationService } from './integration.service';

type Body_ = Record<string, any>;

@ApiTags('Cockpit')
@ApiBearerAuth('JWT-auth')
@Controller('cockpit')
export class CockpitController {
  constructor(private readonly kpi: KpiService) {}

  @Get()
  @ApiOperation({ summary: 'Plant KPIs, WIP by stage, error-proofing, quality, safety, integration' })
  cockpit(@CurrentUser() u: Actor) { return this.kpi.cockpit(factoryOf(u)); }

  @Get('wip')
  @ApiOperation({ summary: 'Every panel in the building with stage, location, progress and holds' })
  wip(@CurrentUser() u: Actor) { return this.kpi.wipBoard(factoryOf(u)); }

  @Get('labour')
  labour(@CurrentUser() u: Actor, @Query('from') from?: string, @Query('to') to?: string) {
    const t = to ? new Date(to) : new Date(Date.now() + 86400000);
    const f = from ? new Date(from) : new Date(Date.now() - 7 * 86400000);
    return this.kpi.labour(factoryOf(u), f, t);
  }

  @Get('capacity')
  capacity(@CurrentUser() u: Actor) { return this.kpi.capacity(factoryOf(u)); }
}

@ApiTags('Production')
@ApiBearerAuth('JWT-auth')
@Controller('production')
export class ProductionController {
  constructor(private readonly svc: ProductionService) {}

  @Get('orders') orders(@CurrentUser() u: Actor) { return this.svc.orders(u); }

  @Get('orders/:id/gate')
  @ApiOperation({ summary: 'Evaluate the release gate (drawings, BOM, routing, ITP, test plan, materials, holds)' })
  gate(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.gate(u, id); }

  @Post('orders/:id/release') @AuditLog('ORDER_RELEASE')
  @ApiOperation({ summary: 'Release: create panels and their electronic traveler' })
  release(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.release(u, id); }

  @Get('traveler/:panel')
  @ApiOperation({ summary: 'Electronic traveler of a panel (id, serial or QR)' })
  traveler(@CurrentUser() u: Actor, @Param('panel') panel: string) { return this.svc.traveler(u, panel); }

  @Get('stations/:id/queue') queue(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.stationQueue(u, id); }

  @Post('operations/:id/start') @AuditLog('OP_START') start(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.start(u, id, b); }
  @Post('operations/:id/pause') @AuditLog('OP_PAUSE') pause(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.pause(u, id, b); }
  @Post('operations/:id/verify') @AuditLog('OP_VERIFY') verify(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.verify(u, id, b); }
  @Post('operations/:id/complete') @AuditLog('OP_COMPLETE') complete(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.complete(u, id); }

  @Post('operations/:id/scan') @AuditLog('SCAN_VERIFY')
  @ApiOperation({ summary: 'Scan-to-verify a serial or lot against the design BOM' })
  scan(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.scan(u, id, b as never); }

  @Post('operations/:id/torque') @AuditLog('TORQUE')
  torque(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.torque(u, id, b as never); }

  @Post('operations/:id/checkpoint') @AuditLog('CHECKPOINT')
  checkpoint(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.recordCheckpoint(u, id, b as never); }

  @Post('operations/:id/wiring') wiring(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.wiringCheck(u, id, b as never); }

  @Post('checkpoint-results/:id/verify') verifyCp(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.verifyCheckpoint(u, id, b); }

  @Get('andon/mine') myAndon(@CurrentUser() u: Actor) { return this.svc.myAndon(u); }
  @Get('operations/:id/left') @ApiOperation({ summary: 'What is still left before the step can be completed (nothing is changed)' }) left(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.completionLeft(u, id); }
  @Post('andon') andon(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.andon(u, b as never); }
  @Post('andon/:id/:action') andonAction(@CurrentUser() u: Actor, @Param('id') id: string, @Param('action') a: 'acknowledge' | 'resolve') { return this.svc.andonAction(u, id, a); }
}

@ApiTags('Quality')
@ApiBearerAuth('JWT-auth')
@Controller('quality')
export class QualityController {
  constructor(private readonly svc: QualityService) {}

  @Post('ncr') @AuditLog('NCR_OPEN') open(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.openNcr(u, b as never); }
  @Get('ncr/:id') detail(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.ncrDetail(u, id); }
  @Post('ncr/:id/disposition') @AuditLog('NCR_DISPOSITION') disposition(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.disposition(u, id, b as never); }
  @Post('ncr/:id/close') @AuditLog('NCR_CLOSE') close(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.closeNcr(u, id, b); }
  @Post('rework/:id/complete') rework(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.completeRework(u, id, b); }
  @Post('holds') @AuditLog('HOLD_PLACE') hold(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.placeHold(u, b as never); }
  @Post('holds/trace') @AuditLog('HOLD_TRACE')
  @ApiOperation({ summary: 'Hold a lot or serial and everything built from it (forward trace)' })
  holdTrace(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.holdWithTrace(u, b as never); }
  @Post('holds/:id/release') @AuditLog('HOLD_RELEASE') release(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.releaseHold(u, id, b.note, b.pin); }
  @Post('iqc/:unitId') @AuditLog('IQC') iqc(@CurrentUser() u: Actor, @Param('unitId') id: string, @Body() b: Body_) { return this.svc.iqc(u, id, b as never); }
}

@ApiTags('Test')
@ApiBearerAuth('JWT-auth')
@Controller('test')
export class TestController {
  constructor(private readonly svc: TestService) {}

  @Get('bay') bay(@CurrentUser() u: Actor) { return this.svc.bay(u); }
  @Post('runs') @AuditLog('TEST_START') start(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.startRun(u, b as never); }
  @Get('runs/:id') run(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.run(u, id); }
  @Post('results/:id') @AuditLog('TEST_RESULT') record(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.record(u, id, b); }
  @Post('runs/:id/complete') @AuditLog('TEST_COMPLETE') complete(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.complete(u, id, b); }
  @Post('fat/:id/result') fat(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.fatResult(u, id, b as never); }
  @Post('fat/:id/punch') punch(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.punch(u, id, b as never); }
  @Post('punch/:id/close') closePunch(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.closePunch(u, id); }
  @Post('fat/:id/close') @AuditLog('FAT_CLOSE') closeFat(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.closeFat(u, id, b); }
}

@ApiTags('Traceability')
@ApiBearerAuth('JWT-auth')
@Controller('trace')
export class TraceController {
  constructor(private readonly svc: TraceService) {}

  @Get('resolve') resolve(@CurrentUser() u: Actor, @Query('code') code: string) { return this.svc.resolve(u, code ?? ''); }

  @Get('qr')
  @ApiOperation({ summary: 'QR code (SVG) for a label or passport link' })
  async qr(@Query('text') text: string) {
    return { svg: await QRCode.toString(String(text ?? '').slice(0, 512), { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }) };
  }
  @Post('tags') @AuditLog('UNIT_TAGS_PRINTED') @ApiOperation({ summary: 'Print unique tags; a serial-tracked lot is split into one unit per device (client answer 9)' })
  tags(@CurrentUser() u: Actor, @Body() b: { unitId: string }) { return this.svc.printTags(u, b); }
  @Get('panel/:id') @ApiOperation({ summary: 'Backward trace of a panel' }) back(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.backward(u, id); }
  @Get('unit/:id') @ApiOperation({ summary: 'Forward trace of a serial or lot' }) fwd(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.forward(u, id); }
}

@ApiTags('Data book')
@ApiBearerAuth('JWT-auth')
@Controller('databook')
export class DossierController {
  constructor(private readonly svc: DossierService) {}

  @Get(':panelId') view(@CurrentUser() u: Actor, @Param('panelId') id: string) { return this.svc.view(u, id); }
  @Post(':panelId/compile') compile(@CurrentUser() u: Actor, @Param('panelId') id: string) { return this.svc.compile(u, id); }
  @Post(':panelId/release') @AuditLog('DOSSIER_RELEASE') release(@CurrentUser() u: Actor, @Param('panelId') id: string, @Body() b: Body_) { return this.svc.release(u, id, b); }
}

@ApiTags('Data book')
@Controller('passport')
export class PassportController {
  constructor(private readonly svc: DossierService) {}

  @Public()
  @Get(':token')
  @ApiOperation({ summary: 'Public digital passport behind the nameplate QR' })
  passport(@Param('token') token: string) { return this.svc.passport(token); }
}

@ApiTags('Dispatch')
@ApiBearerAuth('JWT-auth')
@Controller('dispatch')
export class DispatchController {
  constructor(private readonly svc: DossierService) {}

  @Post('shipments') create(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.newShipment(u, b as never); }
  @Get('shipments/:id') view(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.shipmentView(u, id); }
  @Post('shipments/:id/scan') @AuditLog('DISPATCH_SCAN') scan(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.dispatchScan(u, id, b as never); }
  @Post('shipments/:id/dispatch') @AuditLog('DISPATCH') dispatch(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.dispatch(u, id, b); }
}

@ApiTags('Safety')
@ApiBearerAuth('JWT-auth')
@Controller('safety')
export class SafetyController {
  constructor(private readonly svc: SafetyService) {}

  @Post('permits') @AuditLog('PERMIT_REQUEST') request(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.requestPermit(u, b as never); }
  @Post('permits/:id/decide') @AuditLog('PERMIT_DECISION') decide(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.decidePermit(u, id, b as never); }
  @Post('permits/:id/activate') @AuditLog('PERMIT_ACTIVATE') activate(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.activatePermit(u, id, b); }
  @Post('permits/:id/close') @AuditLog('PERMIT_CLOSE') close(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.closePermit(u, id, 'close'); }
  @Post('permits/:id/suspend') suspend(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.closePermit(u, id, 'suspend'); }
  @Post('permits/:id/isolation') @AuditLog('LOTO') iso(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.isolation(u, id, b as never); }
  @Post('alerts/ingest') @ApiOperation({ summary: 'Safety event from the vision edge' }) ingest(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.ingestAlert(u, b as never); }
  @Post('alerts/:id/action') alert(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.alertAction(u, id, b as never); }
  @Post('vision/ingest') @ApiOperation({ summary: 'AI vision inspection result from a station camera' }) vision(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.ingestVision(u, b as never); }
  @Post('vision/findings/:id/review') review(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.reviewFinding(u, id, b as never); }
}

@ApiTags('Integration')
@ApiBearerAuth('JWT-auth')
@Controller('integration')
export class IntegrationController {
  constructor(private readonly svc: IntegrationService) {}

  @Get('monitor') monitor(@CurrentUser() u: Actor) { return this.svc.monitor(u); }
  @Post('process') process() { return this.svc.process(); }
  @Post('messages/:id/retry') retry(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.retry(u, id); }
}
