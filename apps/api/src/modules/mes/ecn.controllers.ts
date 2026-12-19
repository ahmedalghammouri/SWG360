import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { Actor } from './common';
import { EcnService } from './ecn.service';

type Body_ = Record<string, unknown>;

/**
 * Engineering change control. Each change writes its own audit entry with the
 * values before and after, so none of the routes carries the generic audit
 * decorator. Approval, implementation and the cancel of an approved change are
 * signed with the PIN.
 */
@ApiTags('Engineering')
@ApiBearerAuth('JWT-auth')
@Controller('engineering/ecn')
export class EcnController {
  constructor(private readonly svc: EcnService) {}

  @Get()
  @ApiOperation({ summary: 'Engineering changes (scope=open|closed) with the units they hold and what the caller may do' })
  list(@CurrentUser() u: Actor, @Query('scope') scope?: string) { return this.svc.list(u, scope); }

  @Get('form')
  @ApiOperation({ summary: 'What the raise form needs: the panel type the order, unit or document names, or the open orders to pick from' })
  form(@CurrentUser() u: Actor, @Query('orderId') orderId?: string, @Query('panelId') panelId?: string, @Query('documentId') documentId?: string) {
    return this.svc.form(u, { orderId, panelId, documentId });
  }

  @Post()
  @ApiOperation({ summary: 'Raise an engineering change from an order, a unit or a document; it opens in its impact review' })
  raise(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.raise(u, b); }

  @Get(':id')
  @ApiOperation({ summary: 'One change: affected orders and units with the step they reached, what happens to each, holds, rework, the new revision' })
  one(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.one(u, id); }

  @Put(':id/impact')
  @ApiOperation({ summary: 'Impact review: what happens to each unit (built to the new revision, rework, use as is, scrap and replace), title, reason, instruction' })
  review(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.review(u, id, b); }

  @Post(':id/approve') @HttpCode(200)
  @ApiOperation({ summary: 'Approve with the PIN: engineering holds, rework orders, package opened for the new revision' })
  approve(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.approve(u, id, b as never); }

  @Post(':id/implement') @HttpCode(200)
  @ApiOperation({ summary: 'Implement with the PIN once the new revision is approved for construction: holds lifted, ERP told (ECN_IMPLEMENTED)' })
  implement(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.implement(u, id, b as never); }

  @Post(':id/cancel') @HttpCode(200)
  @ApiOperation({ summary: 'Cancel a change with a reason; an approved one only by an approver, signed, and its holds are lifted' })
  cancel(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.cancel(u, id, b as never); }
}
