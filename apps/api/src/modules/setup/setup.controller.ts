import { Body, Controller, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { SetupService, type SetupInput } from './setup.service';

interface Actor { id: string; role: string; factoryId: string | null; permissions?: string[] }
type Body_ = Record<string, unknown>;

/** First-run setup. Public by necessity: there is nobody to sign in yet. */
@ApiTags('Setup')
@Controller('setup')
export class SetupController {
  constructor(private readonly svc: SetupService) {}

  @Public()
  @Get('status')
  @ApiOperation({ summary: 'Does this installation still need its first-run setup?' })
  status() {
    return this.svc.status();
  }

  @Public()
  @Post()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({ summary: 'Create the company, the plant and its first administrator. Works only while no user exists.' })
  run(@Body() body: Body_) {
    return this.svc.run(body as SetupInput);
  }
}

/** The plant's own settings: profile, working hours, modules, starter library and readiness. */
@ApiTags('Setup')
@ApiBearerAuth('JWT-auth')
@Controller('plant')
export class PlantController {
  constructor(private readonly svc: SetupService) {}

  @Get('settings')
  @ApiOperation({ summary: 'Plant profile, working hours and which modules are on' })
  settings(@CurrentUser() u: Actor) {
    return this.svc.settings(u);
  }

  @Patch('settings')
  @ApiOperation({ summary: 'Edit the plant profile, working hours or module switches (admin:write)' })
  update(@CurrentUser() u: Actor, @Body() body: Body_) {
    return this.svc.updateSettings(u, body as never);
  }

  @Post('library')
  @HttpCode(200)
  @ApiOperation({ summary: 'Load a starter pack (base, layout, process); existing codes are kept' })
  library(@CurrentUser() u: Actor, @Body() body: Body_) {
    return this.svc.loadLibrary(u, body as never);
  }

  @Get('readiness')
  @ApiOperation({ summary: 'What the plant still needs before it can run a real order' })
  readiness(@CurrentUser() u: Actor) {
    return this.svc.readiness(u);
  }
}
