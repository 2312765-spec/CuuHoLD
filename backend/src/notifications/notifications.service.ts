import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import type { SosType } from '../common/socket-events.types';

interface SosSmsData {
  id: string;
  lat: number;
  lng: number;
  type: SosType;
  victimName: string;
  victimPhone: string;
}

// Bỏ dấu tiếng Việt: gửi IsUnicode=0 (tin không dấu, 160 ký tự/tin). Có dấu thì eSMS tính
// 70 ký tự/tin — cùng nội dung tốn 2–3 tin. Tên nạn nhân là phần duy nhất có dấu.
function boDau(chuoi: string): string {
  return chuoi
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^\x20-\x7E]/g, '');
}

// Gợi ý cho các mã lỗi hay gặp (developers.esms.vn → Bảng mã lỗi). Không chứa dữ liệu nạn nhân.
const GOI_Y_LOI: Record<string, string> = {
  '99': 'Yêu cầu không hợp lệ hoặc số bị chặn — kiểm tra lại thông tin kết nối',
  '101': 'Sai ESMS_API_KEY hoặc ESMS_SECRET_KEY',
  '103': 'Tài khoản eSMS không đủ số dư',
  '104':
    'Brandname không tồn tại — loại 8 (đầu số cố định) thì để trống ESMS_BRANDNAME',
  '108': 'RESCUE_CENTER_PHONE sai định dạng',
  '118':
    'Loại tin nhắn không hỗ trợ cho tài khoản này — kiểm tra ESMS_SMS_TYPE',
  '124': 'Trùng RequestId — SOS này đã được gửi SMS trong 24 giờ qua',
  '140': 'IP máy chủ chưa được whitelist trên eSMS',
  '143': 'Tài khoản eSMS chưa kích hoạt hoặc bị khoá',
};

interface EsmsResponse {
  CodeResult: string;
  SMSID?: string;
  ErrorMessage?: string;
}

@Injectable()
export class NotificationsService {
  private readonly logger = new Logger(NotificationsService.name);
  private readonly URL =
    'https://rest.esms.vn/MainService.svc/json/SendMultipleMessage_V4_post_json/';

  // SMS_DRY_RUN=true — chạy thử: KHÔNG gọi eSMS (mỗi SOS là 1 tin thật, tốn tiền), chỉ ghi log.
  // Chỉ đúng chuỗi 'true' mới bật; env.validation.ts từ chối giá trị lạ ngay lúc khởi động.
  private readonly chayThu: boolean;

  constructor(private config: ConfigService) {
    this.chayThu = this.config.get<string>('SMS_DRY_RUN') === 'true';
    if (this.chayThu) {
      this.logger.warn(
        'SMS_DRY_RUN=true — KHÔNG gửi SMS thật cho SOS (chỉ ghi log). Tắt trước khi dùng thật.',
      );
    }
  }

  async sendSosSms(sos: SosSmsData): Promise<void> {
    if (this.chayThu) {
      // Chỉ mã SOS + loại sự cố — KHÔNG ghi tên, SĐT, toạ độ nạn nhân vào log.
      this.logger.log(
        `[SMS DRY RUN] Bỏ qua gửi SMS cho SOS ${sos.id} (${sos.type})`,
      );
      return;
    }
    const apiKey = this.config.get<string>('ESMS_API_KEY');
    const secretKey = this.config.get<string>('ESMS_SECRET_KEY');
    if (!apiKey || !secretKey) {
      // Trước đây vẫn gọi eSMS với khoá rỗng rồi nhận lỗi — giờ bỏ qua luôn, nói rõ lý do.
      this.logger.warn(
        `Chưa cấu hình ESMS_API_KEY/ESMS_SECRET_KEY — không gửi SMS cho SOS ${sos.id}`,
      );
      return;
    }

    const content =
      `[CUU HO LAM DONG] SOS KHAN CAP!\n` +
      `Vi tri: ${sos.lat}, ${sos.lng}\n` +
      `Loai: ${sos.type}\n` +
      `Nan nhan: ${boDau(sos.victimName)} - ${sos.victimPhone}\n` +
      `Ban do: https://maps.google.com/?q=${sos.lat},${sos.lng}`;

    // Mặc định loại 8 (đầu số cố định 10 số) — không cần đăng ký Brandname. Loại 2 (CSKH) cần
    // Brandname đã đăng ký với eSMS. Brandname trống thì KHÔNG gửi trường này (ví dụ loại 8 trong
    // tài liệu eSMS không có trường Brandname).
    const brandname = this.config.get<string>('ESMS_BRANDNAME');
    const payload: Record<string, string | undefined> = {
      ApiKey: apiKey,
      SecretKey: secretKey,
      Phone: this.config.get<string>('RESCUE_CENTER_PHONE'),
      Content: content,
      SmsType: this.config.get<string>('ESMS_SMS_TYPE') || '8',
      IsUnicode: '0',
      // eSMS chặn RequestId trùng trong 24 giờ (mã 124) — gửi lại cùng SOS không tốn thêm tin.
      RequestId: sos.id,
      // ESMS_SANDBOX=true: eSMS nhận và kiểm yêu cầu nhưng không gửi, không trừ tiền.
      Sandbox: this.config.get<string>('ESMS_SANDBOX') === 'true' ? '1' : '0',
      ...(brandname ? { Brandname: brandname } : {}),
    };

    try {
      const res = await axios.post<EsmsResponse>(this.URL, payload, {
        headers: { 'Content-Type': 'application/json' },
        timeout: 5000,
      });
      if (res.data?.CodeResult === '100') {
        this.logger.log(`SMS sent. SMSID: ${res.data.SMSID}`);
      } else {
        const goiY = GOI_Y_LOI[res.data?.CodeResult ?? ''];
        this.logger.warn(
          `SMS failed: ${JSON.stringify(res.data)}${goiY ? ` — ${goiY}` : ''}`,
        );
      }
    } catch (e: unknown) {
      // KHÔNG throw — lỗi SMS không được làm hỏng flow SOS
      const message = e instanceof Error ? e.message : String(e);
      this.logger.error(`SMS error: ${message}`);
    }
  }
}
