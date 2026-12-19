import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, StreamableFile, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';

import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { AuditLog } from '../../../common/decorators/audit-log.decorator';
import type { Actor } from '../common';
import { ConnectionsService } from './connections.service';
import { MasterDataExcel } from './master-data.excel';
import { MasterDataService, type Envelope } from './master-data.service';

type Body_ = Record<string, any>;
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MAX_UPLOAD = 5 * 1024 * 1024;

/** Master data from the ERP or HR, in the neutral shape whichever ERP sends it (gap 4). */
@ApiTags('ERP integration')
@ApiBearerAuth('JWT-auth')
@Controller('erp')
export class ErpMasterDataController {
  constructor(private readonly master: MasterDataService) {}

  @Get('master-data')
  @ApiOperation({ summary: 'The master-data kinds the MES takes, with their fields (the neutral message format)' })
  kinds() { return this.master.kinds(); }

  @Post('master-data/:kind')
  @HttpCode(200)
  @ApiOperation({ summary: 'Item classes, items, customers, projects, stock, skills or employees from the ERP / HR: { messageId?, system?, asOf?, mode?, records: [...] }. check=true validates and writes nothing; an exact resend is answered from the sync log.' })
  receive(@CurrentUser() u: Actor, @Param('kind') kind: string, @Body() b: Body_, @Query('check') check?: string) {
    return this.master.receive(u, kind, b as Envelope, check === 'true');
  }
}

/** Connections, readiness and Excel master data for the integration page. */
@ApiTags('Integration')
@ApiBearerAuth('JWT-auth')
@Controller('integration')
export class IntegrationSetupController {
  constructor(private readonly svc: ConnectionsService, private readonly excel: MasterDataExcel) {}

  @Get('connections') @ApiOperation({ summary: 'ERP profile, adapters, endpoints with their mode, last test and polling' })
  overview(@CurrentUser() u: Actor) { return this.svc.overview(u); }

  @Patch('profile') @AuditLog('ERP_PROFILE') @ApiOperation({ summary: 'Choose the ERP the plant posts to (ORACLE_EBS, ORACLE_FUSION or GENERIC_ERP)' })
  profile(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.setProfile(u, b as never); }

  @Post('endpoints') @AuditLog('INTEGRATION_ENDPOINT') @ApiOperation({ summary: 'Add a connection; it starts simulated' })
  create(@CurrentUser() u: Actor, @Body() b: Body_) { return this.svc.createEndpoint(u, b as never); }

  @Patch('endpoints/:id') @AuditLog('INTEGRATION_ENDPOINT') @ApiOperation({ summary: 'Address, on/off, live/simulate switch (live needs a passing test) and polling schedule' })
  update(@CurrentUser() u: Actor, @Param('id') id: string, @Body() b: Body_) { return this.svc.updateEndpoint(u, id, b as never); }

  @Post('endpoints/:id/test') @HttpCode(200) @ApiOperation({ summary: 'Connection test: can the MES reach the address?' })
  test(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.test(u, id); }

  @Post('endpoints/:id/poll') @HttpCode(200) @ApiOperation({ summary: 'Poll the endpoint for master data now' })
  poll(@CurrentUser() u: Actor, @Param('id') id: string) { return this.svc.pollNow(u, id); }

  @Get('readiness') @ApiOperation({ summary: 'Integration readiness checklist: ERP chosen and mapped, endpoint, test, live, outbox, master data' })
  readiness(@CurrentUser() u: Actor) { return this.svc.readiness(u); }

  @Get('sync-log') @ApiOperation({ summary: 'Master data received, newest first, with what each message changed' })
  syncLog(@CurrentUser() u: Actor, @Query('kind') kind?: string) { return this.svc.syncLog(u, kind); }

  @Post('master-data/:kind/template')
  @HttpCode(200)
  @ApiOperation({ summary: 'Excel template for one kind of master data (lang=en|ar)' })
  async template(@CurrentUser() u: Actor, @Param('kind') kind: string, @Body() b: Body_) {
    const { buffer, filename } = await this.excel.template(u, kind, b?.lang);
    return new StreamableFile(buffer, { type: XLSX, disposition: `attachment; filename="${filename}"`, length: buffer.length });
  }

  @Post('master-data/:kind/import')
  @HttpCode(200)
  @AuditLog('MASTER_DATA_IMPORT')
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Upload master data from Excel: commit=false checks every row and saves nothing; commit=true loads the clean file' })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD, files: 1 } }))
  import(@CurrentUser() u: Actor, @Param('kind') kind: string, @UploadedFile() file: Express.Multer.File | undefined, @Query('commit') commit?: string, @Body() b?: Body_) {
    return this.excel.import(u, kind, file?.buffer, { commit: commit === 'true', fileName: file?.originalname, asOf: b?.asOf, mode: b?.mode, system: b?.system });
  }
}
