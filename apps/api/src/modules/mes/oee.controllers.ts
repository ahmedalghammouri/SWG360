import { Controller, Get, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { Actor } from './common';
import { OeeService } from './oee.service';

@ApiTags('OEE')
@ApiBearerAuth('JWT-auth')
@Controller('oee')
export class OeeController {
  constructor(private readonly svc: OeeService) {}

  @Get() @ApiOperation({ summary: 'OEE of a period by department (MECH-OEE, ELEC-OEE, CU-OEE): A × P × Q, time model, losses, trend, stations and machines' })
  period(@CurrentUser() u: Actor, @Query() q: Record<string, string>) { return this.svc.period(u, q); }

  @Get('live') @ApiOperation({ summary: 'OEE today so far and over its KPI period, by department, and of each copper machine and workstation today' })
  live(@CurrentUser() u: Actor) { return this.svc.live(u); }

  @Get('resource') @ApiOperation({ summary: 'OEE of one copper machine (kind=machine) or one mechanical or electrical workstation (kind=station): A × P × Q, time model, losses, trend, stops' })
  resource(@CurrentUser() u: Actor, @Query() q: Record<string, string>) { return this.svc.resource(u, q); }
}
