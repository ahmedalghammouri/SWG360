import { Module } from '@nestjs/common';

import { StorageModule } from '../storage/storage.module';
import { MesCore } from './core.service';
import { ProductionService } from './production.service';
import { QualityService } from './quality.service';
import { TestService } from './test.service';
import { TraceService } from './trace.service';
import { DossierService } from './dossier.service';
import { SafetyService } from './safety.service';
import { KpiService } from './kpi.service';
import { IntegrationService } from './integration.service';
import { PrepService } from './prep.service';
import { CopperService } from './copper.service';
import { FloorService } from './floor.service';
import { ShippingService } from './shipping.service';
import { AnalyticsService } from './analytics.service';
import { OeeService } from './oee.service';
import { OeeController } from './oee.controllers';
import { ErpService } from './erp.service';
import { WatchdogService } from './watchdog.service';
import { DemoFlowService } from './demo-flow.service';
import { ScheduleService } from './schedule.service';
import { CapacityService } from './capacity.service';
import { ShopFloorService } from './shop-floor.service';
import { DispatchService } from './dispatch.service';
import { GenealogyService } from './genealogy.service';
import { DashboardService } from './dashboard.service';
import { TwinService } from './twin.service';
import { TwinModelsService } from './twin-models.service';
import { ForecastService } from './forecast.service';
import { OrdersService } from './orders.service';
import { OrdersController } from './orders.controllers';
import { QualityAnalyticsService } from './quality-analytics.service';
import { AiService } from './ai.service';
import { QualityCentreService } from './quality-centre.service';
import { QualityCentreController } from './quality-centre.controllers';
import { InboxService } from './inbox.service';
import { JourneyService } from './journey.service';
import { InboxController, JourneyController } from './inbox.controllers';
import { EcnService } from './ecn.service';
import { EcnController } from './ecn.controllers';
import { ScreensService } from './screens.service';
import { ScreensController } from './screens.controllers';
import { GuideService } from './guide.service';
import { StepGuideAdminController, StepGuideController } from './guide.controllers';
import { ClipsService } from './clips.service';
import { ClipsController } from './clips.controllers';
import { AssistantModel } from './assistant.model';
import { AssistantService } from './assistant.service';
import { AssistantController } from './assistant.controllers';
import { ConnectionsService } from './integration/connections.service';
import { MasterDataService } from './integration/master-data.service';
import { MasterDataExcel } from './integration/master-data.excel';
import { ErpMasterDataController, IntegrationSetupController } from './integration/integration.controllers';
import { DashboardController, GenealogyController, ScheduleController, ShopFloorController, TwinController } from './plan.controllers';
import {
  PrepController, CopperController, EquipmentController, FloorController, FatController, ShippingController, AnalyticsController, ErpController,
} from './client.controllers';
import {
  CockpitController, ProductionController, QualityController, TestController, TraceController,
  DossierController, PassportController, DispatchController, SafetyController, IntegrationController,
} from './mes.controllers';

@Module({
  imports: [StorageModule],
  controllers: [
    CockpitController, ProductionController, QualityController, TestController, TraceController,
    DossierController, PassportController, DispatchController, SafetyController, IntegrationController,
    PrepController, CopperController, EquipmentController, FloorController, FatController, ShippingController, AnalyticsController, ErpController,
    ScheduleController, ShopFloorController, GenealogyController, DashboardController, TwinController, OrdersController, QualityCentreController, EcnController,
    ErpMasterDataController, IntegrationSetupController,
    InboxController, JourneyController, OeeController, ScreensController, StepGuideController, StepGuideAdminController, ClipsController, AssistantController,
  ],
  providers: [
    MesCore, ProductionService, QualityService, TestService, TraceService, DossierService, SafetyService, KpiService, IntegrationService,
    PrepService, CopperService, FloorService, ShippingService, AnalyticsService, OeeService, ErpService, WatchdogService, DemoFlowService,
    ScheduleService, CapacityService, ShopFloorService, DispatchService, GenealogyService, DashboardService, TwinService, TwinModelsService, ForecastService, OrdersService, QualityCentreService, QualityAnalyticsService, AiService, EcnService,
    MasterDataService, MasterDataExcel, ConnectionsService,
    InboxService, JourneyService, ScreensService, GuideService, ClipsService, AssistantModel, AssistantService,
  ],
  exports: [KpiService, MesCore, AnalyticsService, OeeService, ScheduleService],
})
export class MesModule {}
