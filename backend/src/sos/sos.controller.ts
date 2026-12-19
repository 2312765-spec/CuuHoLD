import {
  Controller,
  Post,
  Get,
  Patch,
  Body,
  Param,
  Query,
  UseGuards,
  Req,
  Res,
  ParseUUIDPipe,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  StreamableFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiConsumes,
  ApiBody,
} from '@nestjs/swagger';
import { Throttle, hours, minutes } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { SosService } from './sos.service';
import { SosImagesService, SOS_IMAGE_MAX_BYTES } from './sos-images.service';
import type { UploadedImage } from './sos-images.service';
import type {
  CreateSosResult,
  SosListRow,
  CancelSosResult,
  SosDetailResult,
  AssignSosResult,
  ReassignSosResult,
  UpdateSosStatusResult,
  SosHistoryPage,
  SosSeverityResult,
} from './sos.service';
import { CreateSosDto } from './dto/create-sos.dto';
import { CancelSosDto } from './dto/cancel-sos.dto';
import { SosHistoryQueryDto } from './dto/sos-history-query.dto';
import { AssignSosDto } from './dto/assign-sos.dto';
import { ReassignSosDto } from './dto/reassign-sos.dto';
import { UpdateSosStatusDto } from './dto/update-sos-status.dto';
import { TriageSosDto } from './dto/triage-sos.dto';
import { SetSeverityDto } from './dto/set-severity.dto';
import type { User } from '../users/user.entity';
import type { RouteResult } from '../routing/routing.service';

interface AuthenticatedRequest extends Request {
  user: User;
}

interface CreateSosResponse {
  success: true;
  data: CreateSosResult;
  message: string;
}

interface ApiResponse<T> {
  success: true;
  data: T;
  message: string;
}

@ApiTags('SOS')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('sos')
export class SosController {
  constructor(
    private readonly sosService: SosService,
    private readonly sosImages: SosImagesService,
  ) {}

  @Post()
  @Roles('victim')
  @Throttle({ default: { limit: 5, ttl: hours(1) } })
  @ApiOperation({ summary: 'Gửi tín hiệu SOS khẩn cấp' })
  async create(
    @Body() dto: CreateSosDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<CreateSosResponse> {
    const data = await this.sosService.create(dto, req.user);
    return { success: true, data, message: 'Đã gửi tín hiệu SOS' };
  }

  @Get()
  @Roles('rescuer', 'commander')
  @ApiOperation({ summary: 'Danh sách SOS theo role' })
  async findAll(
    @Query('status') status: string | undefined,
    @Req() req: AuthenticatedRequest,
  ): Promise<ApiResponse<SosListRow[]>> {
    const data = await this.sosService.findAll(req.user, { status });
    return { success: true, data, message: 'OK' };
  }

  // Đặt TRƯỚC @Get(':id') dù không bắt buộc (path 2 đoạn 'mine/active' không khớp pattern
  // ':id' 1 đoạn) — tránh rủi ro nếu sau này ai đó đổi ':id' thành wildcard nuốt hết.
  @Get('mine/active')
  @Roles('victim')
  @ApiOperation({
    summary:
      'SOS đang hoạt động của victim hiện tại (khôi phục UI sau khi F5 mất state RAM)',
  })
  async findMyActive(
    @Req() req: AuthenticatedRequest,
  ): Promise<ApiResponse<SosDetailResult | null>> {
    const data = await this.sosService.findMyActive(req.user);
    // data:null có chủ đích khi success:true — ngoại lệ so với quy ước chung ở
    // docs/api-contract.md Mục 0 (nơi đó ghi data không bao giờ null khi success:true),
    // vì "không có SOS active" là kết quả hợp lệ, không phải lỗi — không nên ép về 404
    // (404 sẽ bị interceptor http.ts phía FE hiện toast lỗi cho một trạng thái bình thường).
    return {
      success: true,
      data,
      message: data ? 'OK' : 'Không có SOS nào đang hoạt động',
    };
  }

  // F-UI-02 — lịch sử SOS cá nhân. Đặt cạnh mine/active, trước ':id' (cùng lý do ở trên).
  @Get('mine/history')
  @Roles('victim')
  @ApiOperation({
    summary: 'Lịch sử SOS của victim hiện tại (mọi trạng thái, mới nhất trước)',
  })
  async findMyHistory(
    @Query() query: SosHistoryQueryDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<ApiResponse<SosHistoryPage>> {
    const data = await this.sosService.findMyHistory(
      req.user,
      query.page ?? 1,
      query.limit ?? 10,
    );
    return { success: true, data, message: 'OK' };
  }

  @Patch(':id/cancel')
  @Roles('victim')
  @ApiOperation({ summary: 'Victim hủy SOS' })
  async cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelSosDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<ApiResponse<CancelSosResult>> {
    const data = await this.sosService.cancel(id, req.user);
    const message = data.accountFlagged
      ? 'Đã hủy SOS. Cảnh báo: tài khoản đã huỷ trễ nhiều lần và bị đánh dấu.'
      : 'Đã hủy SOS';
    return { success: true, data, message };
  }

  // F-SOS-06 — ảnh gửi SAU khi SOS đã tạo (POST /api/sos không nhận ảnh), để tải ảnh chậm/
  // lỗi không bao giờ làm chậm hay làm hỏng tín hiệu cứu hộ. Xem CLAUDE.md Mục 15.21.
  @Post(':id/image')
  @Roles('victim')
  @Throttle({ default: { limit: 10, ttl: hours(1) } })
  @UseInterceptors(
    FileInterceptor('image', {
      limits: { fileSize: SOS_IMAGE_MAX_BYTES, files: 1 },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { image: { type: 'string', format: 'binary' } },
      required: ['image'],
    },
  })
  @ApiOperation({ summary: 'Đính kèm ảnh hiện trường vào SOS của mình' })
  async attachImage(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: UploadedImage | undefined,
    @Req() req: AuthenticatedRequest,
  ): Promise<ApiResponse<{ imageUrl: string }>> {
    if (!file) throw new BadRequestException('Thiếu file ảnh (field "image")');
    const data = await this.sosImages.attach(id, file, req.user);
    return { success: true, data, message: 'Đã đính kèm ảnh hiện trường' };
  }

  @Get(':id/image')
  @ApiOperation({
    summary: 'Xem ảnh hiện trường (cùng quyền với chi tiết SOS)',
  })
  async readImage(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    const anh = await this.sosImages.read(id, req.user);
    // private: ảnh nạn nhân là dữ liệu cá nhân — không cho proxy/CDN dùng chung lưu lại.
    res.set('Cache-Control', 'private, max-age=3600');
    return new StreamableFile(anh.data, {
      type: anh.mimeType,
      length: anh.data.length,
      disposition: 'inline',
    });
  }

  // Nạn nhân xem đường đi + thời gian đến của đội được giao (kiểu Grab). Đặt TRƯỚC @Get(':id') cho rõ ràng,
  // cùng lý do ở mine/active. data:null (200) = chưa có tuyến để vẽ (chưa giao đội, đội chưa gửi GPS, đã tới
  // nơi, ORS lỗi...) — trạng thái bình thường, không ép về lỗi để frontend khỏi toast.
  @Get(':id/team-route')
  @Roles('victim')
  // 30/phút/user: frontend gọi ~3 lần/phút; còn lại nhớ 25 giây ở service nên không dội quota ORS.
  @Throttle({ default: { limit: 30, ttl: minutes(1) } })
  @ApiOperation({
    summary:
      'Đường đi + thời gian đến của đội cứu hộ được giao tới nạn nhân (chỉ chủ SOS; data:null nếu chưa có tuyến)',
  })
  async findTeamRoute(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<ApiResponse<RouteResult | null>> {
    const data = await this.sosService.findTeamRoute(id, req.user);
    return {
      success: true,
      data,
      message: data ? 'OK' : 'Chưa có tuyến đường của đội cứu hộ',
    };
  }

  @Get(':id')
  @ApiOperation({ summary: 'Chi tiết SOS + timeline' })
  async findById(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
  ): Promise<ApiResponse<SosDetailResult>> {
    const data = await this.sosService.findById(id, req.user);
    return { success: true, data, message: 'OK' };
  }

  // Mức độ khẩn cấp (docs/phan-loai-muc-do-sos.md, CLAUDE.md Mục 15.37).
  @Patch(':id/triage')
  @Roles('victim')
  @Throttle({ default: { limit: 10, ttl: hours(1) } })
  @ApiOperation({
    summary:
      'Nạn nhân trả lời câu hỏi phân loại mức độ (sau khi đã gửi SOS) → hệ thống tính cấp 1–4',
  })
  async submitTriage(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: TriageSosDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<ApiResponse<SosSeverityResult>> {
    const data = await this.sosService.submitTriage(id, dto, req.user);
    return { success: true, data, message: 'Đã ghi nhận thông tin tình huống' };
  }

  @Patch(':id/severity')
  @Roles('commander')
  @ApiOperation({ summary: 'Điều phối chỉnh mức độ khẩn cấp của SOS' })
  async setSeverity(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetSeverityDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<ApiResponse<SosSeverityResult>> {
    const data = await this.sosService.setSeverity(
      id,
      dto.severity,
      dto.note,
      req.user,
    );
    return { success: true, data, message: 'Đã cập nhật mức độ khẩn cấp' };
  }

  @Patch(':id/assign')
  @Roles('commander')
  @ApiOperation({ summary: 'Commander phân công đội cứu hộ' })
  async assign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignSosDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<ApiResponse<AssignSosResult>> {
    const data = await this.sosService.assign(id, dto.teamId, req.user);
    return { success: true, data, message: 'Đã phân công đội cứu hộ' };
  }

  @Patch(':id/reassign')
  @Roles('commander')
  @ApiOperation({
    summary:
      'Commander đổi đội cho SOS đã giao (đội cũ chưa tới nơi) — đội cũ trả về rảnh',
  })
  async reassign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReassignSosDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<ApiResponse<ReassignSosResult>> {
    const data = await this.sosService.reassign(
      id,
      dto.teamId,
      dto.reason ?? null,
      req.user,
    );
    return { success: true, data, message: 'Đã đổi đội cứu hộ' };
  }

  @Patch(':id/status')
  @Roles('rescuer')
  @ApiOperation({ summary: 'Rescuer cập nhật tiến độ SOS' })
  async updateStatus(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSosStatusDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<ApiResponse<UpdateSosStatusResult>> {
    const data = await this.sosService.updateStatus(
      id,
      dto.status,
      dto.note ?? null,
      req.user,
    );
    return { success: true, data, message: 'Đã cập nhật tiến độ' };
  }
}
