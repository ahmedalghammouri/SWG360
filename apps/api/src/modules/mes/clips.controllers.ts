import { Controller, Delete, Get, Param, ParseUUIDPipe, Post, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { type Actor } from './common';
import { CLIP_MAX_BYTES } from './clips.rules';
import { ClipsService } from './clips.service';

interface Upload { originalname: string; mimetype: string; size: number; buffer: Buffer }

/** One file, and a little room above the limit so the service can say in words that the clip is too large. */
const ONE_CLIP = { limits: { fileSize: CLIP_MAX_BYTES + 1024 * 1024, files: 1 } };

/**
 * Camera clips of safety alerts and vision inspections. The audit trail of
 * each route is written by the service, against the alert or the inspection.
 */
@ApiTags('Safety')
@ApiBearerAuth('JWT-auth')
@Controller('safety')
export class ClipsController {
  constructor(private readonly svc: ClipsService) {}

  @Get('clips')
  @ApiOperation({ summary: 'The camera clips of the plant: which alert or inspection has one, and until when it is kept' })
  list(@CurrentUser() u: Actor) { return this.svc.list(u); }

  @Post('alerts/:id/clip')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Store the camera clip of a safety alert (vision edge, or by hand from the recorder)' })
  @UseInterceptors(FileInterceptor('file', ONE_CLIP))
  attachAlert(@CurrentUser() u: Actor, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: Upload) { return this.svc.attach(u, 'alert', id, file); }

  @Post('vision/:id/clip')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Store the camera clip of a vision inspection' })
  @UseInterceptors(FileInterceptor('file', ONE_CLIP))
  attachInspection(@CurrentUser() u: Actor, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() file: Upload) { return this.svc.attach(u, 'inspection', id, file); }

  @Post('alerts/:id/clip/sample')
  @ApiOperation({ summary: 'Demonstration plant: give an alert the sample clip of its kind' })
  sampleAlert(@CurrentUser() u: Actor, @Param('id', ParseUUIDPipe) id: string) { return this.svc.attachSample(u, 'alert', id); }

  @Post('vision/:id/clip/sample')
  @ApiOperation({ summary: 'Demonstration plant: give a vision inspection the sample clip' })
  sampleInspection(@CurrentUser() u: Actor, @Param('id', ParseUUIDPipe) id: string) { return this.svc.attachSample(u, 'inspection', id); }

  @Get('clips/:clipId/file')
  @ApiOperation({ summary: 'Watch a clip; the opening is written to the audit trail' })
  async file(@CurrentUser() u: Actor, @Param('clipId', ParseUUIDPipe) clipId: string, @Res() res: Response) {
    const { att, size, stream } = await this.svc.open(u, clipId);
    res.setHeader('Content-Type', att.mimeType);
    res.setHeader('Content-Length', String(size));
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(att.originalName)}`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', 'sandbox');
    // footage of people: no copy is left in a shared cache or in the browser's
    res.setHeader('Cache-Control', 'private, no-store');
    stream.pipe(res);
  }

  @Post('clips/:clipId/export')
  @ApiOperation({ summary: 'A clip leaves the system as a file: who and when, written to the audit trail and printed on the video' })
  exported(@CurrentUser() u: Actor, @Param('clipId', ParseUUIDPipe) clipId: string) { return this.svc.exported(u, clipId); }

  @Delete('clips/:clipId')
  @ApiOperation({ summary: 'Remove a clip before the end of its retention' })
  remove(@CurrentUser() u: Actor, @Param('clipId', ParseUUIDPipe) clipId: string) { return this.svc.remove(u, clipId); }
}
