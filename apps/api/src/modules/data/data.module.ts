import { Global, Module } from '@nestjs/common';
import { DataController } from './data.controller';
import { DataService } from './data.service';
import { ExcelService } from './excel.service';

@Global()
@Module({
  controllers: [DataController],
  providers: [DataService, ExcelService],
  exports: [DataService, ExcelService],
})
export class DataModule {}
