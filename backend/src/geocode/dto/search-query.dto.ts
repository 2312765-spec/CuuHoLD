import { IsString, MaxLength, MinLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class SearchQueryDto {
  @ApiProperty({ example: 'Chợ Đà Lạt', description: 'Tên địa điểm cần tìm' })
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  q: string;
}
