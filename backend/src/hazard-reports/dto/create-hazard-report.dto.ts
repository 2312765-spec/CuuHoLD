import { Transform, Type, plainToInstance } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { HazardType } from '../../hazards/hazard.types';
import { HAZARD_TYPES } from '../../hazards/hazard.types';
import { MAX_PHOTOS, MIN_PHOTOS } from '../verification/capture-set';

// Dữ liệu đo của MỘT ảnh, do trình duyệt báo lúc bấm chụp. Mọi trường đều tuỳ chọn: máy không có
// la bàn/GPS (hoặc người dùng từ chối quyền) vẫn gửi được, chỉ bị gắn cờ cho người duyệt. null được
// chấp nhận như "không có".
export class PhotoMetaDto {
  @ApiPropertyOptional({ example: '2026-12-13T08:00:00.000Z' })
  @IsOptional()
  @IsISO8601()
  capturedAt?: string | null;

  @ApiPropertyOptional({
    example: 90,
    description: 'Hướng la bàn 0–359° (0 = Bắc)',
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(359.999)
  headingDeg?: number | null;

  @ApiPropertyOptional({ example: 11.9465 })
  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat?: number | null;

  @ApiPropertyOptional({ example: 108.4419 })
  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng?: number | null;

  @ApiPropertyOptional({ example: 8 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1000000)
  accuracyM?: number | null;
}

// multipart/form-data không có kiểu mảng-đối-tượng nên photosMeta tới dưới dạng CHUỖI JSON. Phải tự
// biến từng phần tử thành PhotoMetaDto: ValidationPipe có whitelist, phần tử là object thường thì
// không có metadata và mọi trường sẽ bị xoá/từ chối. Không parse được thì trả nguyên giá trị để
// @IsArray báo 400 thay vì ném 500.
function parsePhotosMeta(value: unknown): unknown {
  let parsed: unknown = value;
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value);
    } catch {
      return value;
    }
  }
  return Array.isArray(parsed) ? plainToInstance(PhotoMetaDto, parsed) : parsed;
}

// Gửi dạng multipart/form-data (có kèm file ảnh) nên MỌI field tới đây đều là chuỗi — cần
// @Type/@Transform để ép về number/boolean trước khi validate.
export class CreateHazardReportDto {
  @ApiProperty({ enum: HAZARD_TYPES, example: 'landslide' })
  @IsIn(HAZARD_TYPES)
  type: HazardType;

  @ApiPropertyOptional({ example: 'Đá lăn xuống chắn nửa đường' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiProperty({ example: 11.9465 })
  @Type(() => Number)
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat: number;

  @ApiProperty({ example: 108.4419 })
  @Type(() => Number)
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng: number;

  @ApiPropertyOptional({
    example: 12,
    description: 'Sai số GPS (mét) do trình duyệt báo',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(0)
  @Max(1000000)
  accuracyMeters?: number;

  @ApiPropertyOptional({
    description: 'true nếu toạ độ chỉ là ước tính (GPS thất bại/kém)',
  })
  @IsOptional()
  @Transform(
    ({ value }: { value: unknown }) => value === true || value === 'true',
  )
  @IsBoolean()
  locationEstimated?: boolean;

  @ApiProperty({
    type: String,
    description: `Chuỗi JSON mảng ${MIN_PHOTOS}–${MAX_PHOTOS} phần tử, THEO ĐÚNG THỨ TỰ các file trong trường "images": [{capturedAt, headingDeg, lat, lng, accuracyM}, ...]`,
    example:
      '[{"capturedAt":"2026-12-13T08:00:00.000Z","headingDeg":0,"lat":11.9465,"lng":108.4419,"accuracyM":8}]',
  })
  @Transform(({ value }: { value: unknown }) => parsePhotosMeta(value))
  @IsArray()
  @ArrayMinSize(MIN_PHOTOS)
  @ArrayMaxSize(MAX_PHOTOS)
  @ValidateNested({ each: true })
  photosMeta: PhotoMetaDto[];
}
