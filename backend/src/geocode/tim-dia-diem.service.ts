import {
  BadRequestException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { GisService } from '../gis/gis.service';
import { LAMDONG_BBOX } from '../tiles/tile-bounds';

// Tìm địa điểm theo tên (forward geocode) — DỰ PHÒNG cho ô "Tìm địa điểm" trên /map. Trình
// duyệt tìm trước trong file địa điểm đóng gói sẵn (public/data/lamdong-places.json, tìm khi
// đang gõ, chạy cả lúc mất mạng); chỉ khi người dùng bấm Enter mà không có kết quả mới gọi
// tới đây. Dùng Pelias của OpenRouteService (cùng ORS_API_KEY với tìm đường, gói miễn phí
// 3.000 lượt/ngày — đo header x-ratelimit-limit 2026-12-16) thay vì Nominatim: Nominatim cấm
// dùng cho ô tìm kiếm kiểu gõ-tới-đâu-tìm-tới-đó, và DNS Viettel chặn openstreetmap.org.
const URL_PELIAS = 'https://api.heigit.org/pelias/v1/search';
const TIMEOUT_MS = 8000;
export const SO_KET_QUA_TOI_DA = 5;
// Xin dư vì một phần sẽ bị bỏ do nằm ngoài tỉnh (Pelias không giới hạn đúng theo ranh giới).
const SO_XIN_ORS = 10;
const DO_DAI_TOI_THIEU = 2;
// Tên địa điểm hầu như không đổi; giữ 1 ngày để không tốn hạn mức ORS cho từ khoá phổ biến.
const CACHE_TTL_MS = 24 * 3600_000;
const CACHE_TOI_DA = 2000;

export interface DiaDiemTimDuoc {
  ten: string;
  lat: number;
  lng: number;
  maXa: string;
}

interface PeliasFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: { name?: string; label?: string };
}

@Injectable()
export class TimDiaDiemService {
  private readonly logger = new Logger(TimDiaDiemService.name);
  private readonly cache = new Map<
    string,
    { ketQua: DiaDiemTimDuoc[]; hetHan: number }
  >();

  constructor(
    private readonly config: ConfigService,
    private readonly gisService: GisService,
  ) {}

  async tim(tuKhoaGoc: string): Promise<DiaDiemTimDuoc[]> {
    const tuKhoa = tuKhoaGoc.trim().replace(/\s+/g, ' ');
    if (tuKhoa.length < DO_DAI_TOI_THIEU) {
      throw new BadRequestException('Từ khoá tìm kiếm quá ngắn');
    }
    const khoa = tuKhoa.toLowerCase();
    const daCo = this.cache.get(khoa);
    if (daCo && daCo.hetHan > Date.now()) return daCo.ketQua;

    const apiKey = this.config.get<string>('ORS_API_KEY');
    if (!apiKey) {
      throw new ServiceUnavailableException(
        'Dịch vụ tìm địa điểm chưa được cấu hình (thiếu ORS_API_KEY)',
      );
    }

    const features = await this.goiPelias(tuKhoa, apiKey);
    const diem = features
      .map((f) => {
        const c = f.geometry?.coordinates;
        const ten = f.properties?.name ?? f.properties?.label;
        // Pelias trả [lng, lat] (chuẩn GeoJSON) — đảo lại thành lat/lng.
        return c && ten ? { ten, lng: c[0], lat: c[1] } : null;
      })
      .filter((d): d is { ten: string; lat: number; lng: number } => !!d);

    const maXa = await this.gisService.findWardCodes(
      diem.map(({ lat, lng }) => ({ lat, lng })),
    );
    const ketQua: DiaDiemTimDuoc[] = [];
    diem.forEach((d, i) => {
      const ma = maXa[i];
      if (ma && ketQua.length < SO_KET_QUA_TOI_DA)
        ketQua.push({ ...d, maXa: ma });
    });

    this.ghiCache(khoa, ketQua);
    return ketQua;
  }

  private async goiPelias(
    tuKhoa: string,
    apiKey: string,
  ): Promise<PeliasFeature[]> {
    const b = LAMDONG_BBOX;
    try {
      const { data } = await axios.get<{ features?: PeliasFeature[] }>(
        URL_PELIAS,
        {
          params: {
            text: tuKhoa,
            size: SO_XIN_ORS,
            lang: 'vi',
            'boundary.rect.min_lat': b.minLat,
            'boundary.rect.max_lat': b.maxLat,
            'boundary.rect.min_lon': b.minLng,
            'boundary.rect.max_lon': b.maxLng,
          },
          headers: { Authorization: apiKey },
          timeout: TIMEOUT_MS,
        },
      );
      return data?.features ?? [];
    } catch (err) {
      this.logger.warn(
        `Tìm địa điểm (ORS) lỗi: ${err instanceof Error ? err.message : String(err)}`,
      );
      throw new ServiceUnavailableException('Không tìm được địa điểm lúc này');
    }
  }

  private ghiCache(khoa: string, ketQua: DiaDiemTimDuoc[]): void {
    this.cache.delete(khoa);
    this.cache.set(khoa, { ketQua, hetHan: Date.now() + CACHE_TTL_MS });
    for (const cuNhat of this.cache.keys()) {
      if (this.cache.size <= CACHE_TOI_DA) break;
      this.cache.delete(cuNhat);
    }
  }
}
