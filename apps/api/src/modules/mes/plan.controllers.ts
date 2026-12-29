import { Body, Controller, Delete, Get, Headers, HttpCode, Param, Patch, Post, Put, Query, Res, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';

import { AuditLog } from '../../common/decorators/audit-log.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { type Actor, factoryOf, requirePermission } from './common';
import { ScheduleService } from './schedule.service';
import { CapacityService } from './capacity.service';
import { ShopFloorService } from './shop-floor.service';
import { type BulkBody, DispatchService } from './dispatch.service';
import { GenealogyService } from './genealogy.service';
import { DashboardService } from './dashboard.service';
import { TwinService } from './twin.service';
import { MAX_PART, TwinModelsService } from './twin-models.service';
import { ForecastService } from './forecast.service';

type Body_ = Record<string, unknown>;

@ApiTags('Planning')
@ApiBearerAuth('JWT-auth')
@Controller('schedule')
export class ScheduleController {
  constructor(private readonly svc: ScheduleService, private readonly cap: CapacityService) {}

  @Get('capacity')
  @ApiOperation({ summary: 'What the plan is built on: shifts by department, planned overtime, qualified people by shift, stopped stations and machines' })
  capacity(@CurrentUser() u: Actor) { return this.cap.capacity(u); }

  @Patch('capacity')
  @ApiOperation({ summary: 'Plan with the qualified people on shift, or with the stations alone ({ labour: boolean })' })
  setLabour(@CurrentUser() u: Actor, @Body() b: Body_) { return this.cap.setLabour(u, b as never); }

  @Post('overtime')
  @ApiOperation({ summary: 'Plan overtime: extra hours on each date of a range, for one department or the whole plant' })
  addOvertime(@CurrentUser() u: Actor, @Body() b: Body_) { return this.cap.addOvertime(u, b as never); }

  @Delete('overtime/:id')
  @ApiOperation({ summary: 'Take planned overtime off the plan' })
  removeOvertime(@CurrentUser() u: Actor, @Param('id') id: string) { return this.cap.removeOvertime(u, id); }

  @Patch('downtimes/:id')
  @ApiOperation({ summary: 'Say when a stopped machine or station is expected back; the plan keeps it closed until then' })
  expectBack(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.cap.expectBack(u, id, b as never); }

  @Get()
  @ApiOperation({ summary: 'Finite-capacity schedule of every open and planned unit on the stations and crews (Gantt)' })
  plan(@CurrentUser() u: Actor, @Query('from') from?: string, @Query('to') to?: string) { return this.svc.plan(u, { from, to }); }

  @Patch('operations/:id')
  @ApiOperation({ summary: 'Pin an operation to a start time and, optionally, a station (planner drag on the Gantt)' })
  move(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.move(u, id, b as never); }

  @Delete('operations/:id/pin')
  @ApiOperation({ summary: 'Give a pinned operation back to the scheduler' })
  unpin(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.unpin(u, id); }

  @Post('orders/:id/start')
  @ApiOperation({ summary: 'Move the planned start of an order that has no units yet' })
  moveOrder(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.moveOrder(u, id, b as never); }

  @Post('optimise') @HttpCode(200)
  @ApiOperation({ summary: 'Auto-schedule proposal: a better loading sequence of the open orders with the gain against the current plan; saves nothing' })
  optimise(@CurrentUser() u: Actor) { return this.svc.optimise(u); }

  @Put('sequence')
  @ApiOperation({ summary: 'Approve a loading sequence ({ orderIds: [...] }): the plan loads the orders in that sequence from now on' })
  applySequence(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.applySequence(u, b as never); }

  @Delete('sequence')
  @ApiOperation({ summary: 'Go back to the standard loading rule (work in hand, priority, due date)' })
  resetSequence(@CurrentUser() u: Actor) { return this.svc.resetSequence(u); }
}

@ApiTags('Shop floor')
@ApiBearerAuth('JWT-auth')
@Controller('shop-floor')
export class ShopFloorController {
  constructor(private readonly svc: ShopFloorService, private readonly dispatch: DispatchService) {}

  @Get('me')
  @ApiOperation({ summary: "The signed-in person's current step, today's tasks given to them, hours booked and clock-in (operator tablet)" })
  me(@CurrentUser() u: Actor) { return this.svc.me(u); }

  @Post('me/clock-in') @AuditLog('CLOCK_IN')
  @ApiOperation({ summary: 'Clock in at the tablet' })
  clockIn(@CurrentUser() u: Actor) { return this.svc.clockIn(u); }

  @Post('me/clock-out') @AuditLog('CLOCK_OUT')
  @ApiOperation({ summary: 'Clock out; refused while a step runs in the person\'s name' })
  clockOut(@CurrentUser() u: Actor) { return this.svc.clockOut(u); }

  @Get('timeline')
  @ApiOperation({ summary: 'One day of labour per person: direct, rework, waiting and indirect bookings with the step, against clock-in (date=YYYY-MM-DD)' })
  timeline(@CurrentUser() u: Actor, @Query('date') date?: string) { return this.svc.timeline(u, date); }

  @Get()
  @ApiOperation({ summary: 'Live shop floor: stations with the unit and step in work, crew on shift, today\'s dispatch list' })
  board(@CurrentUser() u: Actor) { return this.svc.board(u); }

  @Get('tasks/:operationId/candidates')
  @ApiOperation({ summary: 'Who may take a step: qualified people on shift, best first with the reason, the people left out and why, and the teams with a qualified member' })
  candidates(@CurrentUser() u: Actor, @Param('operationId') id: string) { return this.dispatch.candidates(u, id); }

  @Post('tasks/:operationId/assign')
  @ApiOperation({ summary: 'Give a task to a person (employeeId) or a team (teamId), or take it back (both null); an unqualified person is refused' })
  assign(@CurrentUser() u: Actor, @Param('operationId') id: string, @Body() b: Body_) { return this.dispatch.assign(u, id, b as never); }

  @Post('tasks/:operationId/take') @AuditLog('TASK_TAKE')
  @ApiOperation({ summary: "A team member takes a step given to their team (operator tablet)" })
  take(@CurrentUser() u: Actor, @Param('operationId') id: string) { return this.dispatch.take(u, id); }

  @Post('assign/bulk')
  @ApiOperation({ summary: 'Give many steps at once (a unit, a stage, a department, today\'s shift, or explicit pairs) to a person, a team or each to the best qualified person' })
  bulk(@CurrentUser() u: Actor, @Body() b: Body_) { return this.dispatch.bulk(u, b as BulkBody); }

  @Get('absence/:employeeId')
  @ApiOperation({ summary: "An absent person's open steps, each with suggested replacements" })
  absence(@CurrentUser() u: Actor, @Param('employeeId') id: string) { return this.dispatch.absence(u, id); }

  @Get('day-plan')
  @ApiOperation({ summary: "Whether the day's plan is approved (date=YYYY-MM-DD, default today)" })
  dayPlan(@CurrentUser() u: Actor, @Query('date') date?: string) { requirePermission(u, 'production:read'); return this.dispatch.dayPlan(factoryOf(u), Date.now(), date); }

  @Post('day-plan/approve')
  @ApiOperation({ summary: "Approve the day's plan: every step the schedule puts in the day is held at its station and start" })
  approveDay(@CurrentUser() u: Actor, @Body() b: Body_) { return this.dispatch.approveDay(u, b as never); }

  @Post('day-plan/release')
  @ApiOperation({ summary: "Release the day's plan: the steps it held go back to the scheduler" })
  releaseDay(@CurrentUser() u: Actor, @Body() b: Body_) { return this.dispatch.releaseDay(u, b as never); }
}

@ApiTags('Traceability')
@ApiBearerAuth('JWT-auth')
@Controller('genealogy')
export class GenealogyController {
  constructor(private readonly svc: GenealogyService) {}

  @Get()
  @ApiOperation({ summary: 'Genealogy tree: a unit backward to cells, devices, lots, copper heats, tests and people; a lot or heat forward to the units and shipments built from it' })
  view(@CurrentUser() u: Actor, @Query('code') code?: string) { return this.svc.view(u, code); }
}

@ApiTags('Cockpit')
@ApiBearerAuth('JWT-auth')
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly svc: DashboardService) {}

  @Get('trends')
  @ApiOperation({ summary: 'Daily output, earned hours, efficiency, first-pass yield, NCRs and andon for the main dashboard, with the change against the previous period' })
  trends(@CurrentUser() u: Actor, @Query('days') days?: string) { return this.svc.trends(u, days ? Number(days) : undefined); }
}

/** A layout drawing is a few megabytes at most; larger files are whole-site models, not the floor plan. */
const MAX_DRAWING = 20 * 1024 * 1024;

@ApiTags('Digital twin')
@ApiBearerAuth('JWT-auth')
@Controller('twin')
export class TwinController {
  constructor(private readonly svc: TwinService, private readonly models: TwinModelsService, private readonly forecasts: ForecastService) {}

  @Get()
  @ApiOperation({ summary: 'Live digital twin (T1) of the whole plant: areas with their live facts, units in their positions, terminals, machines with the job on them, people by task, cameras, restricted zones and the alerts' })
  state(@CurrentUser() u: Actor) { return this.svc.state(u); }

  @Get('layout')
  @ApiOperation({ summary: 'Plant layout in metres with the drawing underlay, for the viewer and the layout editor' })
  layout(@CurrentUser() u: Actor) { return this.svc.layout(u); }

  @Put('layout')
  @ApiOperation({ summary: 'Save the layout from the editor: area rectangles, how units stand in each area, machine and terminal positions' })
  saveLayout(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.saveLayout(u, b as never); }

  @Post('layout/preview')
  @HttpCode(200)
  @ApiOperation({ summary: 'What the layout would be with the editor\'s changes (unit positions of each area); nothing is saved' })
  previewLayout(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.previewLayout(u, b as never); }

  @Delete('layout')
  @ApiOperation({ summary: 'Back to the default layout built from the bay areas' })
  resetLayout(@CurrentUser() u: Actor) { return this.svc.resetLayout(u); }

  @Post('layout/import')
  @HttpCode(200)
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Import the layout drawing as DXF: commit=false shows what the drawing gives and writes nothing; commit=true saves it as the plant layout and keeps the file' })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_DRAWING, files: 1 } }))
  importLayout(@CurrentUser() u: Actor, @UploadedFile() file: Express.Multer.File | undefined, @Query('commit') commit?: string, @Query('units') units?: string) {
    return this.svc.importLayout(u, file, commit === 'true', units);
  }

  @Get('layout/export')
  @ApiOperation({ summary: 'The current layout as a DXF drawing in metres (edit in CAD and import again)' })
  async exportLayout(@CurrentUser() u: Actor) {
    const { buffer, filename } = await this.svc.exportLayout(u);
    return new StreamableFile(buffer, { type: 'application/dxf', disposition: `attachment; filename="${filename}"`, length: buffer.length });
  }

  @Post('units/:id/move')
  @HttpCode(200)
  @ApiOperation({ summary: 'Record that a unit was moved to another area (location history) or to another position in its area' })
  move(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.moveUnit(u, id, b as never); }

  @Get('replay')
  @ApiOperation({ summary: 'One day of the plant for playback: unit positions and moves, steps and crews, machine runs and stops, events' })
  replay(@CurrentUser() u: Actor, @Query('date') date?: string, @Query('days') days?: string) { return this.svc.replay(u, date, days); }

  // ── the days ahead: forecast (T3) and scenarios (T2)

  @Get('forecast')
  @ApiOperation({ summary: 'Forecast of the plant (T3): expected, early and safe finish of every order and unit, the bottleneck, where work waits, FAT dates at risk and what the forecast took for granted. play=1 adds the days ahead for the 3D scene' })
  forecast(@CurrentUser() u: Actor, @Query('play') play?: string, @Query('fresh') fresh?: string) { return this.svc.forecast(u, { play: play === '1' || play === 'true', fresh: fresh === '1' || fresh === 'true' }); }

  @Post('forecast')
  @HttpCode(200)
  @ApiOperation({ summary: 'What-if scenario (T2): the forecast with changes (one more crew, overtime, a station or machine stopped, late material, a hold kept or released, another priority, a new order), compared with the forecast as things stand. Nothing is saved' })
  scenario(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.forecast(u, { changes: (b?.changes ?? []) as never, play: b?.play === true || b?.play === '1' }); }

  @Get('forecast/accuracy')
  @ApiOperation({ summary: 'How right the forecast is: the record of forecasts kept day by day against the real finish, and the backtest of past moments beside the plan at standard times' })
  accuracy(@CurrentUser() u: Actor, @Query('rerun') rerun?: string) { return this.forecasts.accuracy(u, rerun === '1' || rerun === 'true'); }

  @Get('scenarios')
  @ApiOperation({ summary: 'The scenarios kept for this plant, with the key figures each gave when it was saved' })
  scenarios(@CurrentUser() u: Actor) { return this.forecasts.scenarios(u); }

  @Post('scenarios')
  @AuditLog('TWIN_SCENARIO_SAVE')
  @ApiOperation({ summary: 'Keep a scenario under a name: it is checked and run first' })
  saveScenario(@CurrentUser() u: Actor, @Body() b: Body_) { return this.forecasts.saveScenario(u, b as never); }

  @Delete('scenarios/:id')
  @AuditLog('TWIN_SCENARIO_DELETE')
  @ApiOperation({ summary: 'Remove a saved scenario' })
  deleteScenario(@CurrentUser() u: Actor, @Param('id') id: string) { return this.forecasts.deleteScenario(u, id); }

  // ── real 3D models and the site scan

  @Get('models')
  @ApiOperation({ summary: 'The 3D models of the twin (building, equipment, objects as GLB; the site scan as Gaussian splats) with their placement on the plan, and the largest file the plant accepts' })
  listModels(@CurrentUser() u: Actor) { return this.models.list(u); }

  @Post('models/uploads')
  @ApiOperation({ summary: 'Start the upload of a model: give the file name and its length in bytes; the file then arrives in parts' })
  beginModel(@CurrentUser() u: Actor, @Body() b: Body_) { return this.models.begin(u, b as never); }

  @Post('models/uploads/:upload/parts')
  @HttpCode(200)
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'One part of the file (field "chunk"); offset is the byte it starts at. The answer says how many bytes have arrived, so a part that was sent twice does no harm' })
  @UseInterceptors(FileInterceptor('chunk', { limits: { fileSize: MAX_PART, files: 1 } }))
  modelPart(@CurrentUser() u: Actor, @Param('upload') id: string, @UploadedFile() chunk: Express.Multer.File | undefined, @Query('offset') offset?: string) {
    return this.models.part(u, id, /^\d+$/.test(offset ?? '') ? Number(offset) : NaN, chunk?.buffer);
  }

  @Post('models/uploads/:upload/complete')
  @AuditLog('TWIN_MODEL_UPLOAD')
  @ApiOperation({ summary: 'The last part is in: the file is checked (GLB 2.0, or a Gaussian splat file), kept, and added to the twin as the building, as equipment, as an object or as the site scan' })
  completeModel(@CurrentUser() u: Actor, @Param('upload') id: string, @Body() b: Body_) { return this.models.complete(u, id, b as never); }

  @Delete('models/uploads/:upload')
  @ApiOperation({ summary: 'Give up an upload: the parts that arrived are removed' })
  abortModel(@CurrentUser() u: Actor, @Param('upload') id: string) { return this.models.abort(u, id); }

  @Patch('models/:id')
  @AuditLog('TWIN_MODEL_UPDATE')
  @ApiOperation({ summary: 'Place a model on the plan (position in metres, rotation in degrees, scale), name it, tie it to a machine, show or hide it, or have it shown in place of what the system draws' })
  updateModel(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.models.update(u, id, b as never); }

  @Delete('models/:id')
  @AuditLog('TWIN_MODEL_DELETE')
  @ApiOperation({ summary: 'Remove a model and its file from the twin' })
  removeModel(@CurrentUser() u: Actor, @Param('id') id: string) { return this.models.remove(u, id); }

  @Get('models/:id/file')
  @ApiOperation({ summary: 'The file of a model. Honours Range, so a large scan can be read in pieces; the file never changes under one address (?v=), so browsers keep it' })
  async modelFile(@CurrentUser() u: Actor, @Param('id') id: string, @Res() res: Response, @Headers('range') range?: string, @Headers('if-none-match') seen?: string) {
    const f = await this.models.file(u, id, range);
    // no-transform: the file must arrive byte for byte with its length, never recompressed on the way
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable, no-transform');
    res.setHeader('ETag', f.etag);
    res.setHeader('Accept-Ranges', 'bytes');
    if (seen && seen === f.etag && !f.partial) { f.stream.destroy(); res.status(304).end(); return; }
    res.setHeader('Content-Type', f.mime);
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(f.name)}`);
    res.setHeader('Content-Length', String(f.end - f.start + 1));
    if (f.partial) res.setHeader('Content-Range', `bytes ${f.start}-${f.end}/${f.total}`);
    res.status(f.partial ? 206 : 200);
    f.stream.on('error', () => res.destroy()).pipe(res);
  }
}
