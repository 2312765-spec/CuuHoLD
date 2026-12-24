import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import type { AvoidPolygons, NormalizedRoute } from '../route.types';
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
// Đã gọi Stadia Maps thật ngày 2026-12-24 (CLAUDE.md Mục 15.44). Giới hạn đã biết của Stadia: tổng chu vi các vùng
// exclude_polygons ≤ 10.000 m (error_code 167 → 400 → ở đây thành 503 và RoutingService lùi về ORS xấp xỉ).

const TIMEOUT_MS = 8000;

// error_code của Valhalla nghĩa là "KHÔNG CÓ ĐƯỜNG" (không phải lỗi dịch vụ): 442 không tìm thấy đường, 441 vị trí
// không tới được, 170 hai vùng không thông nhau, 171 không có đường nào gần điểm đó.
const NO_ROUTE_ERROR_CODES: readonly number[] = [442, 441, 170, 171];

interface ValhallaManeuver extends ValhallaManeuverLike {
  length?: number;
  time?: number;
  begin_shape_index?: number;
}

interface ValhallaResponse {
  trip?: {
    summary?: { length?: number; time?: number };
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

function noRouteErrorCode(e: unknown): boolean {
  const data = (e as { response?: { status?: number; data?: unknown } })
    ?.response;
  if (data?.status !== 400) return false;
  const code = (data.data as { error_code?: unknown } | undefined)?.error_code;
  return typeof code === 'number' && NO_ROUTE_ERROR_CODES.includes(code);
}

@Injectable()
export class ValhallaClient {
  private readonly logger = new Logger(ValhallaClient.name);

  constructor(private config: ConfigService) {}

  isConfigured(): boolean {
    return !!this.config.get<string>('VALHALLA_ROUTE_URL');
  }

  // null = Valhalla xác nhận KHÔNG có đường; ném 503 = dịch vụ lỗi/hết hạn mức/phản hồi lạ (RoutingService lùi về ORS).
  async route(params: ValhallaRouteParams): Promise<NormalizedRoute | null> {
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
      units: 'kilometers',
    };
    if (params.avoidPolygons) {
      // Chỉ nhận vành ngoài của từng polygon ([lng, lat] như GeoJSON); bỏ lỗ (hole).
      body.exclude_polygons = params.avoidPolygons.coordinates.map(
        (polygon) => polygon[0],
      );
    }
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
      if (noRouteErrorCode(e)) return null;
      // Chỉ ghi mã HTTP/lỗi, KHÔNG ghi message gốc (axios có thể kèm URL chứa api_key).
      const status = (e as { response?: { status?: number } })?.response
        ?.status;
      this.logger.warn(
        `Valhalla lỗi${status ? ` (HTTP ${status})` : ' (không kết nối được/timeout)'}`,
      );
      throw new ServiceUnavailableException(
        'Không kết nối được dịch vụ tìm đường',
      );
    }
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
