import { Body, Controller, Delete, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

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

@ApiTags('Digital twin')
@ApiBearerAuth('JWT-auth')
@Controller('twin')
export class TwinController {
  constructor(private readonly svc: TwinService) {}

  @Get()
  @ApiOperation({ summary: 'Live digital twin (T1): plant layout in metres, units in their positions with status, holds and crews, stations, machines and cranes' })
  state(@CurrentUser() u: Actor) { return this.svc.state(u); }
}
