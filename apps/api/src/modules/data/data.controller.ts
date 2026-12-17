import {
  Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, StreamableFile, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';

import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { DataService, type Actor } from './data.service';
import { ExcelService, type ExcelOptions } from './excel.service';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MAX_UPLOAD = 5 * 1024 * 1024;

/**
 * Generic, registry-driven data API: every entity of the data model gets list,
 * read, create, update, delete, options (for pickers) and stats, with the
 * same tenant scoping, permission check, validation and audit trail.
 * Workflow evidence (scans, torque, test results, ledger) is read-only here.
 */
@ApiTags('Data')
@ApiBearerAuth('JWT-auth')
@Controller('data')
export class DataController {
  constructor(
    private readonly data: DataService,
    private readonly excel: ExcelService,
  ) {}

  @Get('meta')
  @ApiOperation({ summary: 'Data model catalogue: domains, enums, entities and fields' })
  meta() {
    return this.data.meta();
  }

  @Get(':resource')
  @ApiOperation({ summary: 'List records (q, page, pageSize, sort=field:dir, field=value, field__in, field__gte)' })
  list(@CurrentUser() user: Actor, @Param('resource') resource: string, @Query() query: Record<string, string>) {
    return this.data.list(user, resource, query);
  }

  @Get(':resource/options')
  @ApiOperation({ summary: 'Id and label pairs for a picker' })
  options(@CurrentUser() user: Actor, @Param('resource') resource: string, @Query('q') q?: string, @Query('ids') ids?: string) {
    return this.data.options(user, resource, q, ids);
  }

  @Get(':resource/stats')
  @ApiOperation({ summary: 'Counts grouped by an enum or boolean field' })
  stats(@CurrentUser() user: Actor, @Param('resource') resource: string, @Query('groupBy') groupBy: string) {
    return this.data.stats(user, resource, groupBy);
  }

  @Post(':resource/excel')
  @HttpCode(200)
  @ApiOperation({ summary: 'Excel workbook: import template (rows=none) or export of the records (rows=all, list filters apply)' })
  async workbook(@CurrentUser() user: Actor, @Param('resource') resource: string, @Body() body: ExcelOptions) {
    const { buffer, filename } = await this.excel.workbook(user, resource, body ?? {});
    return new StreamableFile(buffer, { type: XLSX, disposition: `attachment; filename="${filename}"`, length: buffer.length });
  }

  @Post(':resource/import')
  @HttpCode(200)
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Import an Excel file: commit=false checks every row and writes nothing; commit=true writes all rows in one transaction' })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD, files: 1 } }))
  import(
    @CurrentUser() user: Actor,
    @Param('resource') resource: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Query('commit') commit?: string,
  ) {
    return this.excel.importFile(user, resource, file?.buffer, commit === 'true', file?.originalname);
  }

  @Get(':resource/:id')
  get(@CurrentUser() user: Actor, @Param('resource') resource: string, @Param('id') id: string) {
    return this.data.get(user, resource, id);
  }

  @Post(':resource')
  create(@CurrentUser() user: Actor, @Param('resource') resource: string, @Body() body: Record<string, unknown>) {
    return this.data.create(user, resource, body);
  }

  @Patch(':resource/:id')
  update(@CurrentUser() user: Actor, @Param('resource') resource: string, @Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.data.update(user, resource, id, body);
  }

  @Delete(':resource/:id')
  remove(@CurrentUser() user: Actor, @Param('resource') resource: string, @Param('id') id: string) {
    return this.data.remove(user, resource, id);
  }
}
