import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { Throttle, minutes } from '@nestjs/throttler';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { GeocodeService } from './geocode.service';
import { ReverseQueryDto } from './dto/reverse-query.dto';
import { SearchQueryDto } from './dto/search-query.dto';
import { DiaDiemTimDuoc, TimDiaDiemService } from './tim-dia-diem.service';

interface ReverseResponse {
  success: true;
  data: { tenDuong: string | null };
  message: string;
}

interface SearchResponse {
  success: true;
  data: DiaDiemTimDuoc[];
  message: string;
}

@ApiTags('Geocode')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('geocode')
export class GeocodeController {
  constructor(
    private readonly geocodeService: GeocodeService,
    private readonly timDiaDiemService: TimDiaDiemService,
  ) {}

  @Get('reverse')
  @Roles('commander')
  @ApiOperation({
    summary:
      'Tên đường gần toạ độ (Nominatim qua backend, có cache) — chỉ toạ độ trong tỉnh',
  })
  async reverse(@Query() query: ReverseQueryDto): Promise<ReverseResponse> {
    const tenDuong = await this.geocodeService.reverse(query.lat, query.lng);
    return { success: true, data: { tenDuong }, message: 'OK' };
  }

  // Dự phòng cho ô "Tìm địa điểm" trên /map — chỉ gọi khi bấm Enter mà file địa điểm đóng gói
  // sẵn không có kết quả. Giới hạn theo user để một người không tiêu hết hạn mức ORS chung.
  @Get('search')
  @Roles('victim', 'rescuer', 'commander')
  @Throttle({ default: { limit: 20, ttl: minutes(1) } })
  @ApiOperation({
    summary:
      'Tìm địa điểm theo tên (OpenRouteService qua backend, có cache) — chỉ trả địa điểm trong tỉnh',
  })
  async search(@Query() query: SearchQueryDto): Promise<SearchResponse> {
    const data = await this.timDiaDiemService.tim(query.q);
    return { success: true, data, message: 'OK' };
  }
}
