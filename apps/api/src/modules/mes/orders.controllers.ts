import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { Actor } from './common';
import { OrdersService } from './orders.service';

type Body_ = Record<string, unknown>;

/**
 * Order and schedule control. The routes sit beside the release gate under
 * /production; each change writes its own audit entry with the values before
 * and after, so none of them carries the generic audit decorator.
 */
@ApiTags('Planning')
@ApiBearerAuth('JWT-auth')
@Controller('production')
export class OrdersController {
  constructor(private readonly svc: OrdersService) {}

  @Get('planning')
  @ApiOperation({ summary: 'Planning board: orders in working sequence with holds, package state and what the caller may do (scope=open|done|cancelled)' })
  planning(@CurrentUser() u: Actor, @Query('scope') scope?: string) { return this.svc.planning(u, scope); }

  @Get('order-form')
  @ApiOperation({ summary: 'Choices for a job entered by hand: projects, product families with their routing, test plan and ITP, known jobs' })
  form(@CurrentUser() u: Actor) { return this.svc.form(u); }

  @Post('jobs')
  @ApiOperation({ summary: 'Enter a job by hand: PRIF, one work order per item, start of production preparation' })
  createJob(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.createJob(u, b as never); }

  @Get('orders/:id')
  @ApiOperation({ summary: 'One order as the planning board shows it' })
  one(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.one(u, id); }

  @Get('orders/:id/history')
  @ApiOperation({ summary: 'What was done to an order, by whom and when (audit trail entries that name it)' })
  history(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.history(u, id); }

  @Patch('orders/:id')
  @ApiOperation({ summary: 'Change the priority, planned start and due date; quantity and tag while nothing depends on them' })
  update(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.update(u, id, b); }

  @Post('orders/:id/hold') @HttpCode(200)
  @ApiOperation({ summary: 'Stop an order with a reason (customer, material or engineering hold)' })
  hold(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.hold(u, id, b as never); }

  @Post('orders/:id/resume') @HttpCode(200)
  @ApiOperation({ summary: 'Resume an order: planning holds are lifted, quality and safety holds stay with quality' })
  resume(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.resume(u, id, b as never); }

  @Post('orders/:id/cancel') @HttpCode(200)
  @ApiOperation({ summary: 'Cancel an order that has not reached the floor, with a reason' })
  cancel(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.cancel(u, id, b as never); }

  @Post('orders/:id/reopen') @HttpCode(200)
  @ApiOperation({ summary: 'Bring a cancelled order back into preparation' })
  reopen(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.reopen(u, id, b as never); }

  @Get('orders/:id/package')
  @ApiOperation({ summary: 'Engineering package of an order: BOM, wire marker table, documents with revisions, name plates, checklist' })
  pkg(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.packageOf(u, id); }

  @Get('orders/:id/package/copy')
  @ApiOperation({ summary: 'The package of an earlier order of the same family, renumbered for this one (nothing is saved)' })
  pkgCopy(@CurrentUser() u: Actor, @Param('id') id: string, @Query('from') from?: string) { return this.svc.packageCopy(u, id, from); }

  @Put('orders/:id/package')
  @ApiOperation({ summary: 'Save the engineering package while the order is in preparation; it waits for approval for construction' })
  savePkg(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.savePackage(u, id, b as never); }

  @Post('orders/:id/package/approve') @HttpCode(200)
  @ApiOperation({ summary: 'Engineering approves the package for construction, signed with the PIN' })
  approvePkg(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.approvePackage(u, id, b as never); }
}
