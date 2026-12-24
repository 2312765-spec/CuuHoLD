import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
  StreamableFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiConsumes,
} from '@nestjs/swagger';
import { Throttle, hours } from '@nestjs/throttler';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import type { User } from '../users/user.entity';
import { HazardReportsService } from './hazard-reports.service';
import type {
  CreateReportResult,
  HazardReportAdminRow,
  HazardReportRow,
  ReviewOutcome,
} from './hazard-reports.service';
import type { HazardResult } from '../hazards/hazards.service';
import { CreateHazardReportDto } from './dto/create-hazard-report.dto';
import {
  ApproveHazardReportDto,
  RejectHazardReportDto,
} from './dto/review-hazard-report.dto';
import { ListHazardReportsQueryDto } from './dto/list-hazard-reports-query.dto';
import { MAX_IMAGE_BYTES } from '../common/image-validation';
import { MAX_PHOTOS, MIN_PHOTOS } from './verification/capture-set';

interface AuthenticatedRequest extends Request {
  user: User;
}

// Không dùng @types/multer (chưa cài) — chỉ khai báo đúng phần dùng tới của file memoryStorage.
interface UploadedImage {
  buffer: Buffer;
  size: number;
}

interface Wrapped<T> {
  success: true;
  data: T;
  message: string;
}

@ApiTags('Hazard reports (community)')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('hazard-reports')
export class HazardReportsController {
  constructor(private readonly reportsService: HazardReportsService) {}

  // Mọi vai trò đã đăng nhập (người dân, tình nguyện viên/cứu hộ, chỉ huy) đều gửi được báo cáo.
  @Post()
  @Throttle({ default: { limit: 10, ttl: hours(1) } })
  @ApiOperation({
    summary: `Gửi báo cáo cộng đồng về sạt lở/chặn đường: ${MIN_PHOTOS}–${MAX_PHOTOS} ảnh (trường "images") chụp trực tiếp bằng camera điện thoại từ các góc khác nhau, kèm photosMeta (hướng la bàn/GPS/giờ chụp từng ảnh). Vào trạng thái chờ duyệt, báo ngay cho quản trị viên; báo cáo trùng điểm tự gộp. Kết quả đối chiếu chỉ để quản trị viên tham khảo, không tự duyệt/từ chối.`,
  })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FilesInterceptor('images', MAX_PHOTOS, {
      limits: { fileSize: MAX_IMAGE_BYTES, files: MAX_PHOTOS },
    }),
  )
  async create(
    @Body() dto: CreateHazardReportDto,
    @UploadedFiles() files: UploadedImage[] | undefined,
    @Headers('user-agent') userAgent: string | undefined,
    @Req() req: AuthenticatedRequest,
  ): Promise<Wrapped<CreateReportResult>> {
    const data = await this.reportsService.create(
      {
        ...dto,
        photos: (files ?? []).map((f) => ({
          buffer: f.buffer,
          size: f.size,
        })),
        userAgent,
      },
      req.user,
    );
    return {
      success: true,
      data,
      message: 'Đã gửi báo cáo, đang chờ quản trị viên xác minh',
    };
  }

  @Get('mine')
  @ApiOperation({ summary: 'Báo cáo do chính tôi gửi (kèm trạng thái duyệt)' })
  async mine(
    @Req() req: AuthenticatedRequest,
  ): Promise<Wrapped<HazardReportRow[]>> {
    return {
      success: true,
      data: await this.reportsService.findMine(req.user.id),
      message: 'OK',
    };
  }

  @Get()
  @Roles('commander')
  @ApiOperation({
    summary:
      'Hàng đợi kiểm duyệt (status=pending, mặc định) hoặc lịch sử đã duyệt/từ chối, có phân trang — chỉ commander',
  })
  async list(
    @Query() query: ListHazardReportsQueryDto,
  ): Promise<Wrapped<HazardReportAdminRow[]>> {
    return {
      success: true,
      data: await this.reportsService.findForModeration(
        query.status ?? 'pending',
        { limit: query.limit, offset: query.offset },
      ),
      message: 'OK',
    };
  }

  @Get(':id/image')
  @ApiOperation({
    summary:
      'Ảnh đầu tiên của báo cáo (đường dẫn cũ — chỉ commander hoặc người gửi)',
  })
  async image(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    return this.stream(await this.reportsService.getImage(id, req.user), res);
  }

  @Get(':id/photos/:position')
  @ApiOperation({
    summary: `Ảnh số {position} (1–${MAX_PHOTOS}) của báo cáo (chỉ commander hoặc người gửi)`,
  })
  async photo(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('position', ParseIntPipe) position: number,
    @Req() req: AuthenticatedRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StreamableFile> {
    if (position < 1 || position > MAX_PHOTOS) {
      throw new BadRequestException(
        `Số thứ tự ảnh phải từ 1 đến ${MAX_PHOTOS}`,
      );
    }
    return this.stream(
      await this.reportsService.getPhoto(id, position, req.user),
      res,
    );
  }

  @Patch(':id/approve')
  @Roles('commander')
  @ApiOperation({
    summary:
      'Duyệt báo cáo → tạo cảnh báo thật hiện lên bản đồ chung (đỏ = chặn đường, vàng = cẩn trọng)',
  })
  async approve(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ApproveHazardReportDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<Wrapped<ReviewOutcome & { hazard: HazardResult }>> {
    return {
      success: true,
      data: await this.reportsService.approve(id, dto, req.user),
      message: 'Đã duyệt báo cáo và tạo cảnh báo',
    };
  }

  @Patch(':id/reject')
  @Roles('commander')
  @ApiOperation({
    summary: 'Từ chối báo cáo (không hiển thị lên bản đồ) — chỉ commander',
  })
  async reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectHazardReportDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<Wrapped<ReviewOutcome>> {
    return {
      success: true,
      data: await this.reportsService.reject(id, dto.note, req.user),
      message: 'Đã từ chối báo cáo',
    };
  }

  private stream(
    img: { data: Buffer; mime: string },
    res: Response,
  ): StreamableFile {
    res.set({
      'Content-Type': img.mime,
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
    });
    return new StreamableFile(img.data);
  }
}
