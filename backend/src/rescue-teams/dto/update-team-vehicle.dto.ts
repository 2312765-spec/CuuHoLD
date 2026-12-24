import { IsIn } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';
import { ROUTE_PROFILES } from '../../routing/route-profile';
import type { RouteProfile } from '../../routing/route-profile';

// Chỉ nhận đúng danh sách trắng ROUTE_PROFILES — giá trị này về sau đi vào đường dẫn URL gọi ORS nên
// tuyệt đối không nhận chuỗi tự do (xem route-profile.ts).
export class UpdateTeamVehicleDto {
  @ApiProperty({
    enum: ROUTE_PROFILES,
    example: 'motorcycle',
    description:
      'Phương tiện của đội: car (ô tô) | motorcycle (xe máy) | foot (đi bộ)',
  })
  @IsIn(ROUTE_PROFILES)
  vehicle: RouteProfile;
}
