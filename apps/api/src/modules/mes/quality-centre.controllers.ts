import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { Actor } from './common';
import { QualityAnalyticsService } from './quality-analytics.service';
import { QualityCentreService } from './quality-centre.service';
import { QualityService } from './quality.service';

type Body_ = Record<string, unknown>;

/**
 * The quality control centre. The routes sit beside the NCR and hold routes
 * under /quality; each change writes its own audit entry with the values
 * before and after, so none of them carries the generic audit decorator.
 */
@ApiTags('Quality')
@ApiBearerAuth('JWT-auth')
@Controller('quality')
export class QualityCentreController {
  constructor(private readonly svc: QualityCentreService, private readonly quality: QualityService, private readonly analysis: QualityAnalyticsService) {}

  @Get('analytics')
  @ApiOperation({ summary: 'Quality analysis (QA-31..QA-33): yield, DPMO and sigma level, Pareto and trend, torque capability (Cp, Cpk), cost of poor quality (days=30|60|90|180)' })
  analytics(@CurrentUser() u: Actor, @Query('days') days?: string) { return this.analysis.analytics(u, { days }); }

  @Put('cost-rates')
  @ApiOperation({ summary: 'The two rates the cost of poor quality is counted with: an hour of rework, a kilogram of scrapped copper' })
  costRates(@CurrentUser() u: Actor, @Body() b: Body_) { return this.analysis.saveRates(u, b); }

  @Get('centre')
  @ApiOperation({ summary: 'Quality control centre: what waits and for whom, NCRs, holds, hold points, IQC, rework, CAPA, defects (scope=open|closed)' })
  centre(@CurrentUser() u: Actor, @Query('scope') scope?: string) { return this.svc.centre(u, scope); }

  @Get('form')
  @ApiOperation({ summary: 'Choices of the quality forms: defect codes, people, suppliers, and what the caller may do' })
  form(@CurrentUser() u: Actor) { return this.svc.form(u); }

  @Get('targets')
  @ApiOperation({ summary: 'Find a unit, an order, a lot or serial, or an item by what is typed or scanned (this plant only)' })
  targets(@CurrentUser() u: Actor, @Query('q') q?: string) { return this.svc.targets(u, q); }

  @Patch('ncr/:id')
  @ApiOperation({ summary: 'Classify an NCR again while it waits for its disposition: title, description, severity, defect code' })
  updateNcr(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.quality.updateNcr(u, id, b); }

  @Post('ncr/:id/cancel') @HttpCode(200)
  @ApiOperation({ summary: 'Cancel an NCR raised in error, before its disposition; its holds are lifted' })
  cancelNcr(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.quality.cancelNcr(u, id, b); }

  @Post('capa')
  @ApiOperation({ summary: 'Open a CAPA, alone or for NCRs that share a cause' })
  createCapa(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.createCapa(u, b); }

  @Get('capa/:id')
  @ApiOperation({ summary: 'One CAPA with its NCRs, actions, signatures and history' })
  capa(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.capaDetail(u, id); }

  @Patch('capa/:id')
  @ApiOperation({ summary: 'Title, problem, root cause, owner and due date of an open CAPA' })
  updateCapa(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.updateCapa(u, id, b); }

  @Post('capa/:id/ncrs') @HttpCode(200)
  @ApiOperation({ summary: 'Link an NCR to the CAPA, or unlink it (unlink: true)' })
  link(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.linkNcr(u, id, b); }

  @Post('capa/:id/actions')
  @ApiOperation({ summary: 'Add a corrective or preventive action, with an owner and a due date' })
  addAction(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.addAction(u, id, b); }

  @Post('actions/:id/done') @HttpCode(200)
  @ApiOperation({ summary: 'The owner or quality reports an action done' })
  actionDone(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.settleAction(u, id, { note: b?.note }); }

  @Post('actions/:id/cancel') @HttpCode(200)
  @ApiOperation({ summary: 'Quality cancels an action with a reason' })
  actionCancel(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.settleAction(u, id, { cancel: true, note: b?.note }); }

  @Post('capa/:id/close') @HttpCode(200)
  @ApiOperation({ summary: 'Quality checks the actions worked and closes the CAPA, signed with the PIN' })
  close(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.closeCapa(u, id, b as never); }
}
