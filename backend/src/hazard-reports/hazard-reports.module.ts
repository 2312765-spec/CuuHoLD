import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HazardReportsController } from './hazard-reports.controller';
import { HazardReportsService } from './hazard-reports.service';
import { GisModule } from '../gis/gis.module';
import { HazardsModule } from '../hazards/hazards.module';
import { SosModule } from '../sos/sos.module';
import {
  AiImageDetector,
  AI_SCORE_THRESHOLD,
} from './verification/ai-detection';
import { createAiDetector, readAiThreshold } from './verification/ai-config';

@Module({
  imports: [GisModule, HazardsModule, SosModule],
  controllers: [HazardReportsController],
  providers: [
    HazardReportsService,
    // Bộ phát hiện ảnh AI: chưa đặt AI_IMAGE_DETECTOR_URL thì là bản "không làm gì" — không ảnh nào
    // rời khỏi máy chủ. Đổi nhà cung cấp chỉ cần thêm một lớp AiImageDetector, không sửa service.
    {
      provide: AiImageDetector,
      useFactory: createAiDetector,
      inject: [ConfigService],
    },
    {
      provide: AI_SCORE_THRESHOLD,
      useFactory: readAiThreshold,
      inject: [ConfigService],
    },
  ],
})
export class HazardReportsModule {}
