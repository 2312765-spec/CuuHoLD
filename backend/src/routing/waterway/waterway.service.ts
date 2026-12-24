import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  ServiceUnavailableException,
} from '@nestjs/common';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROUTE_PROFILE_SPEED_KMH } from '../route-profile';
import type { NormalizedRoute, RouteInstruction } from '../route.types';
import { WaterGraph } from './water-graph';
import type { WaterLeg, WaterRoute, WaterwayData } from './water-graph';

// Sinh bằng `npm run build:waterways`; nest-cli.json chép sang dist lúc build.
const DATA_FILE = join(__dirname, 'data', 'lamdong-waterways.json');
// Chỗ cập bờ gần nạn nhân hơn mức này thì khỏi nhắc "đi bộ bao nhiêu mét".
const ARRIVED_METERS = 30;

export interface WaterRouteRequest {
  from: { lat: number; lng: number };
  to: { lat: number; lng: number };
  detailed: boolean;
}

// Tuyến đường thuỷ cho xuồng/ca nô (CLAUDE.md Mục 15.46). Tự tính trong tiến trình, không gọi dịch vụ ngoài.
@Injectable()
export class WaterwayService implements OnApplicationBootstrap {
  private readonly logger = new Logger(WaterwayService.name);
  private graph: Promise<WaterGraph> | null = null;

  // Dựng sẵn ở nền ngay khi khởi động: trên Render miễn phí mất ~10 giây, lâu hơn thời gian giao diện chịu chờ (8 giây).
  // Lỗi thì loadGraph đã ghi log; không được làm sập server, lần hỏi sau sẽ đọc lại.
  onApplicationBootstrap(): void {
    this.loadGraph().catch(() => undefined);
  }

  // null = không có đường thuỷ nối hai điểm. Ném 503 khi không đọc được dữ liệu.
  async route(request: WaterRouteRequest): Promise<NormalizedRoute | null> {
    const graph = await this.loadGraph();
    const found = graph.route(request.from, request.to);
    if (!found) return null;
    const access = found.accessStartMeters + found.accessEndMeters;
    return {
      distance_meters: Math.round(found.waterMeters + access),
      duration_seconds: Math.round(
        secondsAt(found.waterMeters, ROUTE_PROFILE_SPEED_KMH.boat) +
          secondsAt(access, ROUTE_PROFILE_SPEED_KMH.foot),
      ),
      geometry: found.points,
      instructions: request.detailed ? describe(found) : [],
      access_start_meters: Math.round(found.accessStartMeters),
      access_end_meters: Math.round(found.accessEndMeters),
    };
  }

  protected async readData(): Promise<WaterwayData> {
    return JSON.parse(await readFile(DATA_FILE, 'utf8')) as WaterwayData;
  }

  private async loadGraph(): Promise<WaterGraph> {
    this.graph ??= this.readData().then((data) => WaterGraph.create(data));
    try {
      return await this.graph;
    } catch (e: unknown) {
      this.graph = null;
      const message = e instanceof Error ? e.message : String(e);
      this.logger.error(`Không đọc được dữ liệu đường thuỷ: ${message}`);
      throw new ServiceUnavailableException(
        'Không đọc được dữ liệu đường thuỷ',
      );
    }
  }
}

function secondsAt(meters: number, kmh: number): number {
  return (meters / 1000 / kmh) * 3600;
}

// App đọc to từng câu KHI người lái đã tới gần điểm bắt đầu bước đó — câu chữ phải đúng ở thời điểm ấy.
function describe(route: WaterRoute): RouteInstruction[] {
  const at = (index: number): { lat: number; lng: number } => ({
    lat: route.points[index][0],
    lng: route.points[index][1],
  });
  const steps = route.legs.map((leg, i): RouteInstruction => ({
    text:
      i === 0
        ? `Xuống nước tại đây. ${legText(leg, true)}`
        : legText(leg, false),
    distance_meters: Math.round(leg.meters),
    ...at(leg.startIndex),
  }));
  steps.push({
    text:
      route.accessEndMeters < ARRIVED_METERS
        ? 'Đã tới vị trí nạn nhân'
        : `Cập bờ, đi bộ khoảng ${roundTen(route.accessEndMeters)} mét tới nạn nhân`,
    distance_meters: Math.round(route.accessEndMeters),
    ...at(route.points.length - 1),
  });
  return steps;
}

function legText(leg: WaterLeg, first: boolean): string {
  if (leg.name === null) {
    return first
      ? 'Đi theo tuyến trên bản đồ'
      : 'Đi tiếp theo tuyến trên bản đồ';
  }
  if (leg.name === 'Biển') return first ? 'Chạy trên biển' : 'Ra biển';
  if (/^(Hồ|Bàu|Đầm|Biển) /.test(leg.name)) {
    return first ? `Chạy trong ${leg.name}` : `Đi vào ${leg.name}`;
  }
  return first ? `Đi theo ${leg.name}` : `Rẽ vào ${leg.name}`;
}

const roundTen = (meters: number): number => Math.round(meters / 10) * 10;
