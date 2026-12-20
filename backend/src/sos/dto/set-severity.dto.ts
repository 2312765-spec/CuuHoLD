import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { SosSeverity } from '../triage/sos-triage';

const SEVERITIES: readonly SosSeverity[] = [1, 2, 3, 4];

export class SetSeverityDto {
  @ApiProperty({
    enum: SEVERITIES,
    description: '1 Thấp · 2 Trung bình · 3 Nghiêm trọng · 4 Nguy kịch',
  })
  @IsIn(SEVERITIES)
  severity: SosSeverity;

  @ApiPropertyOptional({
    description: 'Lý do chỉnh, ghi vào dòng thời gian SOS',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  note?: string;
}
