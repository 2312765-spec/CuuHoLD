import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import type { AvoidPolygons, NormalizedRoute } from '../route.types';
import { routeCrossesRing, selectExcludeRings } from './exclude-polygons';
import { decodePolyline } from './polyline';
import { vietnameseInstruction } from './vietnamese-instructions';
import type { ValhallaManeuverLike } from './vietnamese-instructions';

// Client Valhalla — dùng cho XE MÁY đúng nghĩa (costing "motorcycle"; OpenRouteService bản miễn phí không có profile
// xe máy). Máy chủ Valhalla có thể là dịch vụ có key (VD Stadia Maps) hoặc máy chủ công cộng — chỉ cần đặt
// VALHALLA_ROUTE_URL là URL đầy đủ của action "route" (VD https://api.stadiamaps.com/route/v1) và, nếu cần,
// VALHALLA_API_KEY (gửi qua query `api_key`). Chưa đặt URL → isConfigured() = false và RoutingService dùng ORS xấp xỉ.
//
// Hợp đồng với tài liệu API Valhalla (đã đối chiếu): request {locations:[{lat,lon}], costing, exclude_polygons,
// units, directions_type}; response trip.summary{length km, time s}, trip.legs[0].shape (polyline precision 6),
// legs[0].maneuvers[]{type, street_names, length km, begin_shape_index}; lỗi HTTP 400 kèm error_code.
// Đã gọi Stadia Maps thật ngày 2026-12-24 (CLAUDE.md Mục 15.44) — từ đó mới biết 2 điều tài liệu không nói rõ: tổng chu
// vi các vùng exclude_polygons ≤ 10.000 m (error_code 167), và tuyến có thể đi PHÀ (summary.has_ferry).

const TIMEOUT_MS = 8000;

// error_code của Valhalla nghĩa là "KHÔNG CÓ ĐƯỜNG" (không phải lỗi dịch vụ): 442 không tìm thấy đường, 441 vị trí
// không tới được, 170 hai vùng không thông nhau, 171 không có đường nào gần điểm đó.
const NO_ROUTE_ERROR_CODES: readonly number[] = [442, 441, 170, 171];
// Tổng chu vi exclude_polygons vượt giới hạn của máy chủ.
const EXCLUDE_LIMIT_ERROR_CODE = 167;

// Không thể né hết vùng cảnh báo trong giới hạn của Valhalla. Dịch vụ KHÔNG hỏng — RoutingService chỉ dùng ORS (né được
// tất cả) cho đúng lượt này, không loại Valhalla khỏi các lượt sau.
export class ValhallaAvoidLimitError extends ServiceUnavailableException {
  constructor() {
    super('Không né hết được các vùng cảnh báo trong giới hạn của Valhalla');
  }
}

interface ValhallaManeuver extends ValhallaManeuverLike {
  length?: number;
  time?: number;
  begin_shape_index?: number;
}

interface ValhallaResponse {
  trip?: {
    summary?: { length?: number; time?: number; has_ferry?: boolean };
    legs?: { shape?: string; maneuvers?: ValhallaManeuver[] }[];
  };
}

export interface ValhallaRouteParams {
  from: { lat: number; lng: number };
  to: { lat: number; lng: number };
  avoidPolygons: AvoidPolygons | null;
  // true: kèm chỉ dẫn rẽ (rescuer đang đi). false: chỉ đường + thời gian (ước tính / nạn nhân xem).
  detailed: boolean;
}

// error_code của phản hồi HTTP 400; undefined khi lỗi loại khác (mạng, 5xx, 400 không theo dạng của Valhalla).
function valhallaErrorCode(e: unknown): number | undefined {
  const response = (e as { response?: { status?: number; data?: unknown } })
    ?.response;
  if (response?.status !== 400) return undefined;
  const code = (response.data as { error_code?: unknown } | undefined)
    ?.error_code;
  return typeof code === 'number' ? code : undefined;
}

@Injectable()
export class ValhallaClient {
  private readonly logger = new Logger(ValhallaClient.name);

  constructor(private config: ConfigService) {}

  isConfigured(): boolean {
    return !!this.config.get<string>('VALHALLA_ROUTE_URL');
  }

  // null = Valhalla xác nhận KHÔNG có đường BỘ; ném 503 = dịch vụ lỗi/hết hạn mức/phản hồi lạ (RoutingService lùi về ORS).
  // Bảo đảm: tuyến trả về không bao giờ cắt một vùng trong avoidPolygons — vùng nào không gửi được (giới hạn chu vi)
  // thì tự kiểm lại trên tuyến; né không nổi thì ném ValhallaAvoidLimitError chứ không im lặng trả tuyến xuyên sạt lở.
  async route(params: ValhallaRouteParams): Promise<NormalizedRoute | null> {
    const { avoidPolygons, from, to } = params;
    if (!avoidPolygons) return this.request(params, []);

    const first = selectExcludeRings(avoidPolygons, from, to);
    const route = await this.request(params, first.included);
    const crossed = this.crossedRings(route, first.omitted);
    if (crossed.length === 0) return route;

    const second = selectExcludeRings(avoidPolygons, from, to, crossed);
    // Vùng bị cắt lớn hơn cả hạn mức thì ưu tiên cũng không gửi được — gọi lại chỉ ra đúng tuyến cũ.
    if (!crossed.every((ring) => second.omitted.includes(ring))) {
      const retried = await this.request(params, second.included);
      if (this.crossedRings(retried, second.omitted).length === 0) {
        return retried;
      }
    }

    this.logger.warn(
      `Valhalla: ${second.omitted.length} vùng cảnh báo không gửi được (giới hạn chu vi) và tuyến vẫn cắt vào`,
    );
    throw new ValhallaAvoidLimitError();
  }

  private crossedRings(
    route: NormalizedRoute | null,
    rings: number[][][],
  ): number[][][] {
    if (!route) return [];
    return rings.filter((ring) => routeCrossesRing(route.geometry, ring));
  }

  private async request(
    params: ValhallaRouteParams,
    excludeRings: number[][][],
  ): Promise<NormalizedRoute | null> {
    const url = this.config.get<string>('VALHALLA_ROUTE_URL');
    if (!url) {
      throw new ServiceUnavailableException('Chưa cấu hình dịch vụ Valhalla');
    }
    const apiKey = this.config.get<string>('VALHALLA_API_KEY');

    const body: Record<string, unknown> = {
      // Valhalla dùng {lat, lon} (KHÔNG phải lng như GeoJSON).
      locations: [
        { lat: params.from.lat, lon: params.from.lng },
        { lat: params.to.lat, lon: params.to.lng },
      ],
      costing: 'motorcycle',
      // Hạn chế phà khi còn đường bộ khác; không còn đường nào khác thì Valhalla vẫn đi phà → has_ferry bên dưới.
      costing_options: { motorcycle: { use_ferry: 0 } },
      units: 'kilometers',
      // Bỏ hẳn field khi rỗng. Vành ngoài của từng polygon, [lng, lat] như GeoJSON.
      ...(excludeRings.length > 0 ? { exclude_polygons: excludeRings } : {}),
    };
    if (!params.detailed) body.directions_type = 'none';
    // KHÔNG gửi `language`: Valhalla không có tiếng Việt — chỉ dẫn tự sinh ở vietnamese-instructions.ts.

    let data: ValhallaResponse;
    try {
      const res = await axios.post<ValhallaResponse>(url, body, {
        timeout: TIMEOUT_MS,
        ...(apiKey ? { params: { api_key: apiKey } } : {}),
      });
      data = res.data;
    } catch (e: unknown) {
      const code = valhallaErrorCode(e);
      if (code !== undefined && NO_ROUTE_ERROR_CODES.includes(code)) {
        return null;
      }
      // Chỉ ghi mã HTTP/lỗi, KHÔNG ghi message gốc (axios có thể kèm URL chứa api_key).
      const status = (e as { response?: { status?: number } })?.response
        ?.status;
      const detail = code === undefined ? '' : `, mã ${code}`;
      this.logger.warn(
        `Valhalla lỗi${status ? ` (HTTP ${status}${detail})` : ' (không kết nối được/timeout)'}`,
      );
      if (code === EXCLUDE_LIMIT_ERROR_CODE)
        throw new ValhallaAvoidLimitError();
      throw new ServiceUnavailableException(
        'Không kết nối được dịch vụ tìm đường',
      );
    }
    // Phà phụ thuộc lịch chạy và thời tiết — không phải đường bộ mà đội cứu hộ đi được ngay (VD đảo Phú Quý).
    if (data?.trip?.summary?.has_ferry === true) return null;
    return this.normalize(data, params.detailed);
  }

  private normalize(
    data: ValhallaResponse,
    detailed: boolean,
  ): NormalizedRoute {
    const summary = data?.trip?.summary;
    const leg = data?.trip?.legs?.[0];
    const geometry = leg?.shape ? decodePolyline(leg.shape) : [];
    if (
      !leg ||
      geometry.length === 0 ||
      typeof summary?.length !== 'number' ||
      typeof summary?.time !== 'number'
    ) {
      this.logger.warn('Valhalla trả phản hồi không đúng cấu trúc');
      throw new ServiceUnavailableException(
        'Không kết nối được dịch vụ tìm đường',
      );
    }

    const last = geometry.length - 1;
    const instructions = detailed
      ? (leg.maneuvers ?? []).map((m) => {
          // Kẹp chỉ số vào khoảng hợp lệ — rẻ hơn để frontend nhận lat/lng undefined nếu máy chủ trả lệch.
          const idx = Math.min(Math.max(m.begin_shape_index ?? 0, 0), last);
          const [lat, lng] = geometry[idx];
          return {
            text: vietnameseInstruction(m),
            distance_meters: Math.round((m.length ?? 0) * 1000),
            lat,
            lng,
          };
        })
      : [];

    return {
      distance_meters: Math.round(summary.length * 1000),
      duration_seconds: Math.round(summary.time),
      geometry,
      instructions,
    };
  }
}
