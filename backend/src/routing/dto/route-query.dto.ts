import { Type } from 'class-transformer';
import { IsIn, IsNumber, IsOptional, Min, Max } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ROUTE_PROFILES } from '../route-profile';
import type { RouteProfile } from '../route-profile';

export class RouteQueryDto {
  @ApiProperty({
    example: 11.9465,
    description: 'Vĩ độ điểm xuất phát (rescuer)',
  })
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  fromLat: number;

  @ApiProperty({
    example: 108.4419,
    description: 'Kinh độ điểm xuất phát (rescuer)',
  })
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  fromLng: number;

  @ApiProperty({ example: 11.94, description: 'Vĩ độ điểm đến (nạn nhân)' })
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  toLat: number;

  @ApiProperty({ example: 108.44, description: 'Kinh độ điểm đến (nạn nhân)' })
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  toLng: number;

  @ApiPropertyOptional({
    enum: ROUTE_PROFILES,
    default: 'car',
    description:
      'Phương tiện: car (ô tô), motorcycle (xe máy — xấp xỉ: đường ô tô tránh cao tốc), foot (đi bộ), boat (xuồng/ca nô — đường thuỷ trên sông, hồ, biển). Bỏ trống = car.',
  })
  @IsOptional()
  @IsIn(ROUTE_PROFILES)
  profile?: RouteProfile;
}
