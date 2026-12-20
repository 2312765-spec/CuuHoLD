import {
  IsUUID,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

// Commander đổi đội cho SOS đã giao (CLAUDE.md Mục 15.40).
export class ReassignSosDto {
  @ApiProperty({ description: 'ID đội cứu hộ mới (phải đang rảnh)' })
  @IsUUID()
  @IsNotEmpty()
  teamId: string;

  @ApiPropertyOptional({
    description: 'Lý do đổi đội — ghi vào dòng thời gian SOS',
    maxLength: 300,
  })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}
