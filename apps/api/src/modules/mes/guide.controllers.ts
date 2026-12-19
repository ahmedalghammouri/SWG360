import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import type { Actor } from './common';
import { GuideService } from './guide.service';

type Body_ = Record<string, unknown>;
type Upload = Express.Multer.File;

/** The step guide and its evidence, on the step of a unit (operator tablet, traveler, review). */
@ApiTags('Production')
@ApiBearerAuth('JWT-auth')
@Controller('production')
export class StepGuideController {
  constructor(private readonly svc: GuideService) {}

  @Get('operations/:id/guide')
  @ApiOperation({ summary: 'Work instruction of the step: instructions, inputs and outputs, drawings and pictures, unit documents, the photos asked for and those taken' })
  guide(@CurrentUser() u: Actor, @Param('id', ParseUUIDPipe) id: string) { return this.svc.forOperation(u, id); }

  @Post('operations/:id/evidence')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 16 * 1024 * 1024, files: 1 } }))
  @ApiOperation({ summary: 'Photo taken on the step (ME-16, AS-17, EL-17), for one of the photos the step asks for (ruleId) or as an extra' })
  addEvidence(@CurrentUser() u: Actor, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: Upload, @Body() b: Body_) {
    return this.svc.addEvidence(u, id, file, { ruleId: typeof b.ruleId === 'string' ? b.ruleId : undefined, note: typeof b.note === 'string' ? b.note : undefined });
  }

  @Delete('operations/:id/evidence/:attachmentId')
  @ApiOperation({ summary: 'Take back a photo while the step is open' })
  removeEvidence(@CurrentUser() u: Actor, @Param('id', ParseUUIDPipe) id: string, @Param('attachmentId', ParseUUIDPipe) att: string) { return this.svc.removeEvidence(u, id, att); }

  @Post('documents/revisions/:revisionId/file')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 61 * 1024 * 1024, files: 1 } }))
  @ApiOperation({ summary: 'Attach the drawing file (PDF, picture or CAD) to a revision of a unit document, which the steps of the unit open' })
  attachRevisionFile(@CurrentUser() u: Actor, @Param('revisionId', ParseUUIDPipe) rev: string, @UploadedFile() file: Upload) { return this.svc.attachRevisionFile(u, rev, file); }

  @Get('operations/:id/documents/:revisionId/file')
  @ApiOperation({ summary: 'Open a unit document from the step (AFC only); the opening is logged against the step (BR-10)' })
  async document(@CurrentUser() u: Actor, @Param('id', ParseUUIDPipe) id: string, @Param('revisionId', ParseUUIDPipe) rev: string, @Res() res: Response) {
    const { att, stream } = await this.svc.openDocument(u, id, rev);
    res.setHeader('Content-Type', att.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(att.originalName)}`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', 'sandbox');
    res.setHeader('Cache-Control', 'private, max-age=60');
    stream.pipe(res);
  }

  @Get('units/:id/evidence')
  @ApiOperation({ summary: 'Every step of a unit with the expected picture and the photos taken (supervisor, quality, data book)' })
  unit(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.forUnit(u, id); }
}

/** Writing the step guides (process engineering). */
@ApiTags('Process')
@ApiBearerAuth('JWT-auth')
@Controller('process/step-guides')
export class StepGuideAdminController {
  constructor(private readonly svc: GuideService) {}

  @Get()
  @ApiOperation({ summary: 'The steps of a routing and how complete their guides are' })
  list(@CurrentUser() u: Actor, @Query('routingId') routingId?: string) { return this.svc.routingOverview(u, routingId); }

  @Get('steps/:routingOperationId')
  @ApiOperation({ summary: 'The guide of one routing step, its files and the photos it asks for' })
  one(@CurrentUser() u: Actor, @Param('routingOperationId', ParseUUIDPipe) id: string) { return this.svc.getForEdit(u, id); }

  @Put('steps/:routingOperationId')
  @ApiOperation({ summary: 'Create or change the guide; a change to an approved guide opens the next revision' })
  save(@CurrentUser() u: Actor, @Param('routingOperationId', ParseUUIDPipe) id: string, @Body() b: Body_) { return this.svc.save(u, id, b); }

  @Post('steps/:routingOperationId/approve') @HttpCode(200)
  @ApiOperation({ summary: 'Approve the current revision of the guide for the floor' })
  approve(@CurrentUser() u: Actor, @Param('routingOperationId', ParseUUIDPipe) id: string) { return this.svc.approve(u, id); }

  @Put('steps/:routingOperationId/evidence')
  @ApiOperation({ summary: 'The photos the step asks for before it can be completed' })
  rules(@CurrentUser() u: Actor, @Param('routingOperationId', ParseUUIDPipe) id: string, @Body() b: Body_) { return this.svc.saveRules(u, id, b as never); }

  @Post('steps/:routingOperationId/media')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 61 * 1024 * 1024, files: 1 } }))
  @ApiOperation({ summary: 'Add a drawing, picture, video, PDF or CAD file to the guide' })
  addMedia(@CurrentUser() u: Actor, @Param('routingOperationId', ParseUUIDPipe) id: string, @UploadedFile() file: Upload, @Body() b: Body_) { return this.svc.addMedia(u, id, file, b); }

  @Patch('media/:attachmentId')
  @ApiOperation({ summary: 'Rename, re-classify or re-order a file of a guide' })
  updateMedia(@CurrentUser() u: Actor, @Param('attachmentId', ParseUUIDPipe) id: string, @Body() b: Body_) { return this.svc.updateMedia(u, id, b); }

  @Delete('media/:attachmentId')
  @ApiOperation({ summary: 'Remove a file from a guide' })
  removeMedia(@CurrentUser() u: Actor, @Param('attachmentId', ParseUUIDPipe) id: string) { return this.svc.removeMedia(u, id); }
}
