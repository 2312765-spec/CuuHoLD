import { Module } from '@nestjs/common';
import { GisModule } from '../gis/gis.module';
import { GeocodeController } from './geocode.controller';
import { GeocodeService } from './geocode.service';
import { TimDiaDiemService } from './tim-dia-diem.service';

@Module({
  imports: [GisModule],
  controllers: [GeocodeController],
  providers: [GeocodeService, TimDiaDiemService],
})
export class GeocodeModule {}
