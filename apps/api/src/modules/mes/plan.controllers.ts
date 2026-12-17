import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { Actor } from './common';
import { ScheduleService } from './schedule.service';
import { ShopFloorService } from './shop-floor.service';
import { GenealogyService } from './genealogy.service';
import { DashboardService } from './dashboard.service';
import { TwinService } from './twin.service';

type Body_ = Record<string, unknown>;

@ApiTags('Planning')
@ApiBearerAuth('JWT-auth')
@Controller('schedule')
export class ScheduleController {
  constructor(private readonly svc: ScheduleService) {}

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
}

@ApiTags('Shop floor')
@ApiBearerAuth('JWT-auth')
@Controller('shop-floor')
export class ShopFloorController {
  constructor(private readonly svc: ShopFloorService) {}

  @Get('me')
  @ApiOperation({ summary: "The signed-in person's current step, today's tasks given to them, hours booked and clock-in (operator tablet)" })
  me(@CurrentUser() u: Actor) { return this.svc.me(u); }

  @Get('timeline')
  @ApiOperation({ summary: 'One day of labour per person: direct, rework, waiting and indirect bookings with the step, against clock-in (date=YYYY-MM-DD)' })
  timeline(@CurrentUser() u: Actor, @Query('date') date?: string) { return this.svc.timeline(u, date); }

  @Get()
  @ApiOperation({ summary: 'Live shop floor: stations with the unit and step in work, crew on shift, today\'s dispatch list' })
  board(@CurrentUser() u: Actor) { return this.svc.board(u); }

  @Post('tasks/:operationId/assign')
  @ApiOperation({ summary: 'Give a task to a person, or take it back (employeeId null)' })
  assign(@CurrentUser() u: Actor, @Param('operationId') id: string, @Body() b: Body_) { return this.svc.assign(u, id, b as never); }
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
  constructor(private readonly svc: TwinService) {}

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
  replay(@CurrentUser() u: Actor, @Query('date') date?: string) { return this.svc.replay(u, date); }
}
