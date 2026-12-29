import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { Actor } from './common';
import { InboxService } from './inbox.service';
import { JourneyService } from './journey.service';

/** What waits for the caller now, read from the records of every flow. */
@ApiTags('Inbox')
@ApiBearerAuth('JWT-auth')
@Controller('me')
export class InboxController {
  constructor(private readonly svc: InboxService) {}

  @Get('inbox')
  @ApiOperation({ summary: 'Items waiting for the caller: their role may act on them, or they are assigned to them (package review, material, shortages, readiness, tasks, stage approvals, hold points, NCRs, IQI, FAT findings, data books, shipping, permits)' })
  inbox(@CurrentUser() u: Actor) { return this.svc.inbox(u); }
}

/** One Job end to end: PRIF, work orders, units, stages, the gate each order stands at and who it waits on. */
@ApiTags('Planning')
@ApiBearerAuth('JWT-auth')
@Controller('jobs')
export class JourneyController {
  constructor(private readonly svc: JourneyService) {}

  @Get()
  @ApiOperation({ summary: 'Jobs of the plant with how far each has gone (q = job, order, project, tag or title; scope=open|all)' })
  jobs(@CurrentUser() u: Actor, @Query('q') q?: string, @Query('scope') scope?: string) { return this.svc.jobs(u, q, scope); }

  @Get('cycle')
  @ApiOperation({ summary: 'The work cycle of the plant from the production package to the archived record: what stands at each phase now (orders before release, units after it), who each one waits on, and how long shipped units took through each part' })
  cycle(@CurrentUser() u: Actor) { return this.svc.cycle(u); }

  @Get(':jobNo')
  @ApiOperation({ summary: 'The journey of one Job: PRIF, work orders, units and stages, the current gate of each order and who it waits on, planned against forecast finish' })
  journey(@CurrentUser() u: Actor, @Param('jobNo') jobNo: string) { return this.svc.journey(u, jobNo); }
}
