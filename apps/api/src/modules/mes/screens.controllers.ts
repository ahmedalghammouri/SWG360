import { Controller, Get, Param } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { Actor } from './common';
import { ScreensService } from './screens.service';

/** The floor screens: the fixed HMI at a station and the tablet a team carries. */
@ApiTags('Shop floor')
@ApiBearerAuth('JWT-auth')
@Controller('screens')
export class ScreensController {
  constructor(private readonly svc: ScreensService) {}

  @Get('stations/:key')
  @ApiOperation({ summary: 'Station HMI: every unit the station holds (one position per unit of its capacity), its steps and people, what comes next, help calls, tools and the day so far (key = station id or code)' })
  station(@CurrentUser() u: Actor, @Param('key') key: string) { return this.svc.stationHmi(u, key); }

  @Get('teams')
  @ApiOperation({ summary: 'Teams of the plant, for the team tablet' })
  teams(@CurrentUser() u: Actor) { return this.svc.teams(u); }

  @Get('teams/:key')
  @ApiOperation({ summary: 'Team tablet: the crew and what each is on, the work given to the team or its members, its units and help calls (key = team id or code)' })
  team(@CurrentUser() u: Actor, @Param('key') key: string) { return this.svc.teamBoard(u, key); }
}
