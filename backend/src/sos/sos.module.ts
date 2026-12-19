import { Module, forwardRef } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { SosController } from './sos.controller';
import { SosService } from './sos.service';
import { SosImagesService } from './sos-images.service';
import { SosGateway } from './sos.gateway';
import { SosRequest } from './sos.entity';
import { AuthModule } from '../auth/auth.module';
import { NotificationsModule } from '../notifications/notifications.module';
import { RescueTeamsModule } from '../rescue-teams/rescue-teams.module';
import { GisModule } from '../gis/gis.module';
import { PushModule } from '../push/push.module';
import { RoutingModule } from '../routing/routing.module';
import { UsersModule } from '../users/users.module';

@Module({
  imports: [
    TypeOrmModule.forFeature([SosRequest]),
    AuthModule,
    NotificationsModule,
    forwardRef(() => RescueTeamsModule),
    GisModule,
    // Chọn đội theo đường bộ thật, né vùng cảnh báo (xem SosService.tryAutoAssignNearestTeam).
    forwardRef(() => RoutingModule),
    // F-PWA-05: thông báo đẩy khi trạng thái SOS đổi.
    PushModule,
    // Ngắt socket khi tài khoản bị khoá/đổi vai trò (SosGateway.onModuleInit).
    UsersModule,
  ],
  controllers: [SosController],
  providers: [SosService, SosImagesService, SosGateway],
  exports: [SosGateway],
})
export class SosModule {}
