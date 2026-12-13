import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { FIRE_LOCATIONS } from '../triage/sos-triage';
import type { FireLocation } from '../triage/sos-triage';

// Câu trả lời phân loại mức độ của nạn nhân (docs/phan-loai-muc-do-sos.md mục 5). Mã câu hỏi
// (`items`) được kiểm theo đúng nhóm câu hỏi của loại SOS ở SosService — DTO chỉ kiểm hình dạng.
export class TriageSosDto {
  @ApiPropertyOptional({
    enum: FIRE_LOCATIONS,
    description: 'Chỉ cho SOS loại cháy: cháy nhà/công trình hay cháy rừng',
  })
  @IsOptional()
  @IsIn(FIRE_LOCATIONS)
  fireLocation?: FireLocation;

  @ApiProperty({
    type: [String],
    description: 'Mã các câu đúng với tình huống (có thể rỗng)',
  })
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  items: string[];

  @ApiPropertyOptional({ minimum: 1, maximum: 500 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  peopleCount?: number;
}
