import { Module } from '@nestjs/common';

import { PlantController, SetupController } from './setup.controller';
import { SetupService } from './setup.service';

@Module({
  controllers: [SetupController, PlantController],
  providers: [SetupService],
  exports: [SetupService],
})
export class SetupModule {}
