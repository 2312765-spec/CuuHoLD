import {
  BadRequestException,
  Injectable,
  Logger,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios from 'axios';
import { GisService } from '../gis/gis.service';
import { HazardsService } from '../hazards/hazards.service';
import type { CrossedHazard } from '../hazards/hazards.service';
import {
  DEFAULT_ROUTE_PROFILE,
  ROUTE_PROFILE_SPECS,
  ROUTE_PROFILE_SPEED_KMH,
  isRouteProfile,
} from './route-profile';
import type { LandProfile, RouteProfile } from './route-profile';
import type {
  AvoidPolygons,
  NormalizedRoute,
  RouteInstruction,
} from './route.types';
import {
  ValhallaAvoidLimitError,
  ValhallaClient,
} from './valhalla/valhalla.client';
import { distanceMeters } from './waterway/water-graph';
import { WaterwayService } from './waterway/waterway.service';

export type { RouteInstruction };

export interface RouteResult {
  distance_meters: number;
  duration_seconds: number;
  // [lat, lng] — đã đảo từ GeoJSON [lng, lat] của ORS, sẵn sàng cho Leaflet.
  geometry: [number, number][];
  instructions: RouteInstruction[];
  // Tuyến thay thế (gợi ý, không có instructions riêng — chỉ để vẽ nhạt hơn trên bản đồ).
  // undefined khi ORS không tìm được tuyến thay thế nào đủ khác biệt trong ràng buộc đã đặt
  // (ordinaryFactor/shareFactor bên dưới) — KHÔNG phải lỗi, chỉ là không có lựa chọn khác.
  alternate_geometry?: [number, number][];
  // Khoảng cách tuyến thay thế — frontend tự trừ với distance_meters để hiện "dài/ngắn hơn
  // bao nhiêu km". Luôn đi kèm alternate_geometry (cùng có hoặc cùng không).
  alternate_distance_meters?: number;
  // true khi KHÔNG có đường nào tránh được các vùng cảnh báo "chặn đường" (ORS báo mã 2009 khi bắt né,
  // thử lại không né thì có đường) nên tuyến này đi XUYÊN qua chúng — giao diện vẽ màu cam kèm cảnh báo
  // thay vì bỏ trống/đường thẳng. undefined = tuyến đã tránh được mọi vùng cảnh báo.
  crosses_hazard?: boolean;
  // Các vùng cảnh báo bị tuyến cắt vào (chỉ có khi crosses_hazard). Có thể rỗng nếu tra DB lỗi.
  hazards_crossed?: CrossedHazard[];
  // Phương tiện tuyến này được tính cho (mặc định 'car').
  profile: RouteProfile;
  // true khi tuyến chỉ là XẤP XỈ phương tiện: xe máy mà CHƯA có Valhalla (hoặc Valhalla đang lỗi) nên phải dùng
  // đường ô tô tránh cao tốc của ORS — giao diện phải ghi rõ đây là tuyến/thời gian ƯỚC TÍNH. Vắng mặt = tuyến
  // đúng phương tiện (VD xe máy tính bằng Valhalla). Xuồng/ca nô LUÔN là ước tính: bản đồ không biết mực nước, dòng
  // chảy, ghềnh đá, cầu thấp.
  profile_approximate?: true;
  // Chỉ xuồng/ca nô: quãng đưa xuồng ra mặt nước và quãng từ chỗ cập bờ tới nạn nhân — đã tính trong
  // distance_meters/duration_seconds nhưng KHÔNG có trong geometry.
  access_start_meters?: number;
  access_end_meters?: number;
}

export interface FindRouteOptions {
  // true (mặc định): kèm hướng dẫn rẽ tiếng Việt + 1 tuyến thay thế — cho đội cứu hộ đang đi. false: chỉ
  // đường + thời gian (nạn nhân xem đội đang tới) — nhẹ hơn và đỡ tốn quota ORS.
  detailed?: boolean;
  // Phương tiện: car (mặc định) | motorcycle | foot | boat. Chỉ nhận giá trị trong ROUTE_PROFILES.
  profile?: RouteProfile;
}

export interface TravelEstimate {
  distance_meters: number;
  duration_seconds: number;
}

// Kết quả chọn đội theo đường bộ thật:
// - 'road': chọn theo thời gian đi thật (đã né vùng cảnh báo).
// - 'straight_line': không tính được đường (ORS lỗi/điểm không nằm trên đường...) → giữ thứ tự
//   đường chim bay như cũ, KHÔNG để SOS bị bỏ rơi chỉ vì dịch vụ dẫn đường trục trặc.
// - 'through_hazard': mọi đội ứng viên đều KHÔNG có đường tránh được cảnh báo chặn đường, nhưng có đường
//   nếu đi xuyên vùng cảnh báo → trả đội đi xuyên NHANH NHẤT (travel = thời gian đi xuyên). Nơi gọi nên coi
//   đây là phương án CUỐI (ưu tiên đội có đường sạch ở bán kính xa hơn) rồi ghi rõ vào dòng thời gian.
// - 'no_waterway': chỉ còn đội xuồng/ca nô mà không có đường thuỷ tới nạn nhân → phương án cuối cùng, sau cả
//   'through_hazard' (đội phải đổi phương tiện mới đi được).
// - 'blocked': không có ứng viên nào để chọn.
export type TeamPick<T> =
  | { mode: 'road'; team: T; travel: TravelEstimate; closerSkipped: number }
  | { mode: 'straight_line'; team: T; travel: null; closerSkipped: number }
  | {
      mode: 'through_hazard';
      team: T;
      travel: TravelEstimate;
      closerSkipped: number;
    }
  | { mode: 'no_waterway'; team: T; travel: null; closerSkipped: number }
  | { mode: 'blocked'; team: null; travel: null; closerSkipped: number };

export interface RoutableTeam {
  id: string;
  name: string;
  lat: number;
  lng: number;
  // Phương tiện của đội (rescue_teams.vehicle, gis/18). Vắng/không hợp lệ → ô tô. Chỉ được dùng sau khi qua
  // isRouteProfile — giá trị này đi vào đường dẫn URL gọi dịch vụ tìm đường nên không bao giờ tin chuỗi thô.
  vehicle?: string | null;
}

// Phương tiện dùng để tính đường cho 1 đội: giá trị trong danh sách trắng, còn lại coi là ô tô.
function vehicleOf(team: RoutableTeam): RouteProfile {
  return isRouteProfile(team.vehicle) ? team.vehicle : DEFAULT_ROUTE_PROFILE;
}

// Thời gian lạc quan nhất có thể: đi thẳng theo đường chim bay với tốc độ giả định của phương tiện.
function straightLineSeconds(
  team: RoutableTeam,
  toLat: number,
  toLng: number,
): number {
  const meters = distanceMeters(team.lat, team.lng, toLat, toLng);
  return (meters / 1000 / ROUTE_PROFILE_SPEED_KMH[vehicleOf(team)]) * 3600;
}

function isOrsNoRoute(e: unknown): boolean {
  // ORS trả 404 khi không có tuyến / điểm không gần đường nào (mã 2009/2010) — khác lỗi dịch vụ.
  return (
    typeof e === 'object' &&
    e !== null &&
    (e as { response?: { status?: number } }).response?.status === 404
  );
}

// ORS trả 400 mã 2003 khi một tham số có giá trị profile đó không nhận (đã gặp thật: "highways" với foot-walking).
function isOrsInvalidParameter(e: unknown): boolean {
  const response = (
    e as {
      response?: { status?: number; data?: { error?: { code?: unknown } } };
    }
  )?.response;
  return response?.status === 400 && response.data?.error?.code === 2003;
}

interface OrsStep {
  instruction: string;
  distance: number;
  way_points: [number, number];
}

interface OrsFeature {
  // Tuyến thật luôn có; chỉ các mock ước tính thời gian trong test không kèm geometry.
  geometry?: { coordinates: [number, number][] };
  properties: {
    summary: { distance: number; duration: number };
    // ORS chỉ trả segments/steps khi request có instructions=true — với instructions=false (nạn nhân xem
    // tuyến) cả `segments` VẮNG MẶT (đã gặp khi chạy thử với ORS thật), không phải mảng rỗng.
    segments?: { steps?: OrsStep[] }[];
  };
}

interface OrsResponse {
  features?: OrsFeature[];
}

// URL cố định — OpenRouteService (HeiGIT, Đại học Heidelberg) là dịch vụ định tuyến MIỄN PHÍ
// dựa trên OSM (CLAUDE.md Mục 15.13, đổi từ hướng tự host GraphHopper trên Oracle VM lúc đầu
// sang dịch vụ có sẵn vì không muốn quản lý VM). Đã xác nhận trực tiếp (không đoán, gọi thử
// endpoint thật ngày 2026-09-22): base URL "https://api.heigit.org/openrouteservice", auth
// qua header Authorization (không có "Bearer "), POST .../geojson trả GeoJSON FeatureCollection.
const ORS_BASE_URL = 'https://api.heigit.org/openrouteservice/v2/directions';
// Profile ORS KHÔNG còn là hằng số cố định: tra từ ROUTE_PROFILE_SPECS theo phương tiện (route-profile.ts).
// Chọn đội cứu hộ tự động (estimateTravel) tính theo phương tiện LƯU TRÊN TỪNG ĐỘI (rescue_teams.vehicle).

// Gộp options của ORS: vùng cảnh báo (nếu có) + loại đường phải tránh theo phương tiện. Trả undefined khi
// không có gì để gửi — bỏ hẳn field `options` thay vì gửi object/mảng rỗng (chưa xác nhận ORS xử lý thế nào).
function buildOrsOptions(
  avoidPolygons: AvoidPolygons | null,
  avoidFeatures: readonly string[],
): { avoid_polygons?: AvoidPolygons; avoid_features?: string[] } | undefined {
  const options: {
    avoid_polygons?: AvoidPolygons;
    avoid_features?: string[];
  } = {};
  if (avoidPolygons) options.avoid_polygons = avoidPolygons;
  if (avoidFeatures.length > 0) options.avoid_features = [...avoidFeatures];
  return Object.keys(options).length > 0 ? options : undefined;
}

// Không throw khi thiếu cấu hình lúc boot (khác JWT_SECRET/DATABASE_URL): ORS_API_KEY có thể
// điền sau — thiếu chỉ khiến đúng route này trả 503, phần còn lại của backend vẫn chạy bình
// thường (frontend tự lùi về đường chim bay, xem routingService.ts phía frontend).
@Injectable()
export class RoutingService {
  private readonly logger = new Logger(RoutingService.name);
  // Profile ORS đã từ chối tham số tránh phà — nhớ lại để không tốn 2 lượt gọi cho mỗi tuyến.
  private readonly ferryOptionRejected = new Set<string>();

  constructor(
    private config: ConfigService,
    private gisService: GisService,
    private hazardsService: HazardsService,
    // Xe máy đúng nghĩa (CLAUDE.md Mục 15.44). @Optional + mặc định để nơi dựng thủ công (test) không phải truyền;
    // trong Nest, RoutingModule cung cấp ValhallaClient thật.
    @Optional() private valhalla: ValhallaClient = new ValhallaClient(config),
    // Xuồng/ca nô (CLAUDE.md Mục 15.46).
    @Optional() private waterway: WaterwayService = new WaterwayService(),
  ) {}

  // Ước lượng thời gian/quãng đường THẬT theo phương tiện (đã né cảnh báo nếu truyền avoidPolygons). Trả null khi nhà
  // cung cấp xác nhận KHÔNG có tuyến (bị chặn / điểm không gần đường); ném 503 khi dịch vụ lỗi — hai trường hợp này
  // phải phân biệt được, nên không gộp chung như findRoute().
  async estimateTravel(
    fromLat: number,
    fromLng: number,
    toLat: number,
    toLng: number,
    avoidPolygons: AvoidPolygons | null,
    profile: RouteProfile = DEFAULT_ROUTE_PROFILE,
  ): Promise<TravelEstimate | null> {
    // Danh sách trắng — tên profile đi vào ĐƯỜNG DẪN URL gọi ORS nên không tin chuỗi thô (xem requestOrsRoute).
    const safe = isRouteProfile(profile) ? profile : DEFAULT_ROUTE_PROFILE;
    const from = { lat: fromLat, lng: fromLng };
    const to = { lat: toLat, lng: toLng };
    let route: NormalizedRoute | null;
    if (safe === 'boat') {
      route = await this.waterway.route({ from, to, detailed: false });
    } else {
      this.assertCanRoute(safe);
      const attempt = await this.requestRoute(
        { valhallaFailed: false },
        safe,
        from,
        to,
        avoidPolygons,
        false,
      );
      route = attempt.route;
    }
    return route
      ? {
          distance_meters: route.distance_meters,
          duration_seconds: route.duration_seconds,
        }
      : null;
  }

  // Chọn đội đến NHANH NHẤT theo đường thật trong số các ứng viên (đã xếp theo đường chim bay, gần → xa), mỗi đội
  // tính theo PHƯƠNG TIỆN CỦA CHÍNH ĐỘI ĐÓ (vehicle: ô tô / xe máy / đi bộ / xuồng).
  // Chỉ tốn lượt gọi ORS khi cần: đang có cảnh báo chặn đường, HOẶC có ≥2 ứng viên mà không phải đội nào cũng đi ô tô
  // (đội đi bộ gần nhất chim bay chưa chắc đến sớm nhất — thứ tự chim bay không còn đúng). Còn lại giữ nguyên đội đầu
  // danh sách (đường chim bay) như trước. Đội xuồng thì luôn phải tính (không tốn lượt gọi nào): nó có thể không có
  // đường thuỷ nào tới nạn nhân.
  async pickBestTeamByRoad<T extends RoutableTeam>(
    candidates: T[],
    toLat: number,
    toLng: number,
  ): Promise<TeamPick<T>> {
    if (candidates.length === 0) {
      return { mode: 'blocked', team: null, travel: null, closerSkipped: 0 };
    }
    const avoid = await this.hazardsService.findActiveAvoidPolygons();
    const mixedVehicles =
      candidates.length > 1 &&
      candidates.some((t) => vehicleOf(t) !== DEFAULT_ROUTE_PROFILE);
    const isBoat = (i: number): boolean => vehicleOf(candidates[i]) === 'boat';
    if (!avoid && !mixedVehicles && !isBoat(0)) {
      return {
        mode: 'straight_line',
        team: candidates[0],
        travel: null,
        closerSkipped: 0,
      };
    }

    const settled = await Promise.allSettled(
      candidates.map((t) =>
        this.estimateTravel(t.lat, t.lng, toLat, toLng, avoid, vehicleOf(t)),
      ),
    );

    let bestIdx = -1;
    settled.forEach((r, i) => {
      if (r.status !== 'fulfilled' || r.value === null) return;
      const best = bestIdx >= 0 ? settled[bestIdx] : null;
      const bestDur =
        best && best.status === 'fulfilled' && best.value
          ? best.value.duration_seconds
          : Infinity;
      if (r.value.duration_seconds < bestDur) bestIdx = i;
    });
    if (bestIdx >= 0) {
      const r = settled[bestIdx] as PromiseFulfilledResult<TravelEstimate>;
      // Xuồng tính tại chỗ nên không bao giờ lỗi mạng. Khi dịch vụ đường bộ hỏng, đừng để một chuyến xuồng vài giờ
      // thắng đội ô tô ở gần chỉ vì nó là đội duy nhất có con số: so tạm với thời gian theo đường chim bay.
      if (isBoat(bestIdx)) {
        const quicker = candidates.findIndex(
          (t, i) =>
            settled[i].status === 'rejected' &&
            straightLineSeconds(t, toLat, toLng) < r.value.duration_seconds,
        );
        if (quicker >= 0) {
          return {
            mode: 'straight_line',
            team: candidates[quicker],
            travel: null,
            closerSkipped: quicker,
          };
        }
      }
      return {
        mode: 'road',
        team: candidates[bestIdx],
        travel: r.value,
        closerSkipped: bestIdx,
      };
    }

    // Đội xuồng không có đường thuỷ tới nạn nhân thì chưa đi được (khác "chưa kết luận") → chỉ dùng khi không còn ai.
    const usable = candidates
      .map((_, i) => i)
      .filter((i) => !(isBoat(i) && settled[i].status === 'fulfilled'));
    if (usable.length === 0) {
      return {
        mode: 'no_waterway',
        team: candidates[0],
        travel: null,
        closerSkipped: 0,
      };
    }

    // Không có cảnh báo nào mà vẫn không tính được đường cho đội nào (ORS lỗi, hoặc điểm không nằm gần đường) →
    // không có gì để so sánh, giữ đội gần nhất chim bay thay vì bỏ rơi SOS.
    if (!avoid) {
      return {
        mode: 'straight_line',
        team: candidates[usable[0]],
        travel: null,
        closerSkipped: usable[0],
      };
    }

    // Không đội nào có tuyến khi né cảnh báo. Phải phân biệt: do CẢNH BÁO chặn (không có đường tránh,
    // chỉ có đường xuyên vùng cảnh báo) hay do điểm đó vốn không nằm gần đường nào (nạn nhân/đội ở giữa
    // rừng — không liên quan cảnh báo). Thử lại KHÔNG né cảnh báo: có tuyến → bị cảnh báo chặn thật.
    const unknown: number[] = []; // chưa kết luận được → vẫn đủ điều kiện (xếp theo chim bay)
    const throughHazard: { idx: number; travel: TravelEstimate }[] = [];
    for (const i of usable) {
      const r = settled[i];
      if (r.status === 'rejected') {
        unknown.push(i);
        continue;
      }
      try {
        const t = candidates[i];
        const free = await this.estimateTravel(
          t.lat,
          t.lng,
          toLat,
          toLng,
          null,
          vehicleOf(t),
        );
        if (free === null) {
          unknown.push(i); // không có đường dù không có cảnh báo
        } else {
          throughHazard.push({ idx: i, travel: free }); // có đường, nhưng phải xuyên vùng cảnh báo
        }
      } catch {
        unknown.push(i);
      }
    }
    if (unknown.length > 0) {
      return {
        mode: 'straight_line',
        team: candidates[unknown[0]],
        travel: null,
        closerSkipped: unknown[0],
      };
    }
    if (throughHazard.length > 0) {
      const fastest = throughHazard.reduce((a, b) =>
        b.travel.duration_seconds < a.travel.duration_seconds ? b : a,
      );
      return {
        mode: 'through_hazard',
        team: candidates[fastest.idx],
        travel: fastest.travel,
        closerSkipped: fastest.idx,
      };
    }
    return {
      mode: 'blocked',
      team: null,
      travel: null,
      closerSkipped: candidates.length,
    };
  }

  // Xe máy chỉ dùng Valhalla khi đã cấu hình; ô tô/đi bộ luôn dùng ORS.
  private valhallaUsable(profile: LandProfile): boolean {
    return profile === 'motorcycle' && this.valhalla.isConfigured();
  }

  // Thiếu ORS_API_KEY chỉ là lỗi khi lượt tính phụ thuộc ORS — xe máy qua Valhalla thì không cần. (Nếu Valhalla lỗi
  // giữa chừng mà cũng thiếu ORS_API_KEY thì requestOrsRoute tự ném 503.)
  private assertCanRoute(profile: LandProfile): void {
    if (this.valhallaUsable(profile)) return;
    if (!this.config.get<string>('ORS_API_KEY')) {
      throw new ServiceUnavailableException(
        'Dịch vụ tìm đường chưa được cấu hình (thiếu ORS_API_KEY)',
      );
    }
  }

  // Một lượt tính tuyến bằng nhà cung cấp phù hợp phương tiện. route=null: nhà cung cấp xác nhận KHÔNG có đường. Ném
  // 503 khi dịch vụ lỗi. Xe máy: Valhalla lỗi → lùi về ORS xấp xỉ (approximate=true) thay vì để rescuer mất đường, và
  // nhớ trong `state` để các lượt thử lại sau đó không chờ timeout Valhalla lần nữa.
  private async requestRoute(
    state: { valhallaFailed: boolean },
    profile: LandProfile,
    from: { lat: number; lng: number },
    to: { lat: number; lng: number },
    avoidPolygons: AvoidPolygons | null,
    detailed: boolean,
  ): Promise<{ route: NormalizedRoute | null; approximate: boolean }> {
    if (this.valhallaUsable(profile) && !state.valhallaFailed) {
      try {
        const route = await this.valhalla.route({
          from,
          to,
          avoidPolygons,
          detailed,
        });
        return { route, approximate: false };
      } catch (e: unknown) {
        // Vượt giới hạn vùng cảnh báo ≠ dịch vụ hỏng: lượt thử lại KHÔNG né vẫn dùng được Valhalla.
        state.valhallaFailed = !(e instanceof ValhallaAvoidLimitError);
        const message = e instanceof Error ? e.message : String(e);
        this.logger.warn(
          `Valhalla lỗi — lùi về OpenRouteService (xe máy xấp xỉ): ${message}`,
        );
      }
    }
    const data = await this.requestOrsRoute(
      from,
      to,
      avoidPolygons,
      detailed,
      profile,
    );
    return {
      route: this.orsToNormalized(data, detailed),
      approximate: ROUTE_PROFILE_SPECS[profile].approximate,
    };
  }

  // Một lượt gọi ORS. Trả null khi ORS xác nhận KHÔNG có tuyến (404 mã 2009/2010 hoặc features rỗng);
  // ném 503 khi dịch vụ lỗi/timeout — hai trường hợp này phải phân biệt được để biết có nên thử lại
  // không né cảnh báo hay không (chỉ thử lại khi "không có đường", không thử lại khi dịch vụ hỏng).
  private async requestOrsRoute(
    from: { lat: number; lng: number },
    to: { lat: number; lng: number },
    avoidPolygons: AvoidPolygons | null,
    detailed: boolean,
    profile: LandProfile,
    skipFerryOption = false,
  ): Promise<OrsResponse | null> {
    const apiKey = this.config.get<string>('ORS_API_KEY');
    if (!apiKey) {
      throw new ServiceUnavailableException(
        'Dịch vụ tìm đường chưa được cấu hình (thiếu ORS_API_KEY)',
      );
    }
    // Tra từ danh sách trắng — profile (tên ORS) đi vào ĐƯỜNG DẪN URL nên không bao giờ lấy từ chuỗi client gửi.
    const spec = ROUTE_PROFILE_SPECS[profile];
    const avoidFeatures =
      skipFerryOption || this.ferryOptionRejected.has(spec.orsProfile)
        ? spec.avoidFeatures.filter((f) => f !== 'ferries')
        : spec.avoidFeatures;
    const options = buildOrsOptions(avoidPolygons, avoidFeatures);
    try {
      const res = await axios.post<OrsResponse>(
        `${ORS_BASE_URL}/${spec.orsProfile}/geojson`,
        {
          // ORS nhận toạ độ theo chuẩn GeoJSON [lng, lat] — CÙNG chiều với coordinates trả
          // về (khác GraphHopper, nơi request "lat,lng" nhưng response "lng,lat").
          coordinates: [
            [from.lng, from.lat],
            [to.lng, to.lat],
          ],
          instructions: detailed,
          ...(detailed
            ? {
                // Đã xác nhận hoạt động thật với API key thật: ORS trả hướng dẫn rẽ đúng tiếng Việt.
                language: 'vi',
                // Xin thêm 1 tuyến thay thế "gần gần" tuyến chính, để frontend vẽ nhạt hơn làm gợi
                // ý (theo yêu cầu Quang). Số liệu đã đo thật (không đoán, gọi thử endpoint thật):
                // - target_count PHẢI ≥ 2 — ORS lỗi 500 "Use normal algorithm..." nếu để 1.
                // - weight_factor: 2.0, share_factor: 0.9 → tuyến phụ dài hơn ~13% tuyến chính (khá
                //   gần); thử weight_factor thấp hơn (1.6) cho ra tuyến phụ CÁCH XA hơn (+38%) chứ
                //   không gần hơn — ORS không đảm bảo đơn điệu theo tham số, 2 số này là cặp đã đo
                //   thật cho kết quả "xa hơn 1 tí" đúng ý muốn, không phải suy luận lý thuyết.
                alternative_routes: {
                  target_count: 2,
                  share_factor: 0.9,
                  weight_factor: 2.0,
                },
              }
            : {}),
          // options.avoid_polygons nhận GeoJSON Polygon/MultiPolygon (đã xác nhận với ORS thật ngày
          // 2026-10-05, CLAUDE.md Mục 15.14). LƯU Ý: đây là ràng buộc CỨNG — nếu vùng cảnh báo cắt hết các
          // đường ra khỏi điểm xuất phát thì ORS trả 404 mã 2009 (đã gặp ở bản deploy 12/2026), nên
          // findRoute() phải có nhánh thử lại không né. options.avoid_features (xe máy: "highways") là
          // tham số khác, CHƯA xác nhận với ORS thật (CLAUDE.md Mục 15.43).
          ...(options ? { options } : {}),
        },
        {
          headers: {
            Authorization: apiKey,
            'Content-Type': 'application/json',
          },
          timeout: 8000,
        },
      );
      return res.data;
    } catch (e: unknown) {
      if (isOrsNoRoute(e)) return null;
      if (isOrsInvalidParameter(e) && avoidFeatures.includes('ferries')) {
        this.logger.warn(
          `ORS từ chối tham số tránh phà cho ${spec.orsProfile} — gọi lại không kèm`,
        );
        const retried = await this.requestOrsRoute(
          from,
          to,
          avoidPolygons,
          detailed,
          profile,
          true,
        );
        // Chỉ nhớ khi gọi lại THÀNH CÔNG: mã 2003 cũng có thể do tham số khác, đừng tắt oan việc tránh phà.
        this.ferryOptionRejected.add(spec.orsProfile);
        return retried;
      }
      const message = e instanceof Error ? e.message : String(e);
      this.logger.warn(`OpenRouteService error: ${message}`);
      throw new ServiceUnavailableException(
        'Không kết nối được dịch vụ tìm đường',
      );
    }
  }

  // ORS → tuyến chuẩn hoá. ⚠️ Bẫy toạ độ giống ST_MakePoint(lng, lat) ở PostGIS (CLAUDE.md Mục 15): geometry của
  // ORS là GeoJSON chuẩn [lng, lat], còn Leaflet (và mọi nơi khác trong app) dùng [lat, lng] — đảo NGAY ở đây,
  // đừng để frontend phải nhớ đảo lại.
  private orsToNormalized(
    data: OrsResponse | null,
    detailed: boolean,
  ): NormalizedRoute | null {
    const feature = data?.features?.[0];
    if (!feature) return null;

    const geometry: [number, number][] = (
      feature.geometry?.coordinates ?? []
    ).map(([lng, lat]) => [lat, lng]);

    const steps = detailed
      ? (feature.properties.segments ?? []).flatMap((s) => s.steps ?? [])
      : [];

    // features[1] (nếu có) là tuyến thay thế — chỉ lấy geometry để vẽ gợi ý, không cần
    // instructions riêng (frontend không dẫn đường theo tuyến này, chỉ hiển thị tham khảo).
    const altFeature = detailed ? data?.features?.[1] : undefined;
    const alternateGeometry: [number, number][] | undefined =
      altFeature?.geometry?.coordinates.map(([lng, lat]) => [lat, lng]);

    return {
      distance_meters: Math.round(feature.properties.summary.distance),
      duration_seconds: Math.round(feature.properties.summary.duration),
      geometry,
      instructions:
        geometry.length === 0
          ? []
          : steps.map((s) => {
              // way_points[0] là chỉ số vào geometry — geometry đã đảo [lat,lng] ở trên, dùng
              // thẳng luôn. Kẹp chỉ số trong khoảng hợp lệ phòng ORS trả lệch (chưa từng thấy
              // thật, nhưng rẻ để phòng hờ hơn là để frontend nhận lat/lng undefined).
              const idx = Math.min(
                Math.max(s.way_points[0], 0),
                geometry.length - 1,
              );
              const [lat, lng] = geometry[idx];
              return {
                text: s.instruction,
                distance_meters: Math.round(s.distance),
                lat,
                lng,
              };
            }),
      ...(alternateGeometry && altFeature
        ? {
            alternate_geometry: alternateGeometry,
            alternate_distance_meters: Math.round(
              altFeature.properties.summary.distance,
            ),
          }
        : {}),
    };
  }

  async findRoute(
    fromLat: number,
    fromLng: number,
    toLat: number,
    toLng: number,
    options: FindRouteOptions = {},
  ): Promise<RouteResult> {
    const detailed = options.detailed ?? true;
    const profile = options.profile ?? DEFAULT_ROUTE_PROFILE;
    // Chặn TRƯỚC khi làm bất cứ việc gì: profile chỉ được là 1 trong ROUTE_PROFILES (DTO đã kiểm, đây là lớp
    // phòng thủ thứ hai cho nơi gọi khác như SosService).
    if (!isRouteProfile(profile)) {
      throw new BadRequestException('Phương tiện không hợp lệ');
    }
    if (profile === 'boat') {
      return this.findWaterRoute(
        { lat: fromLat, lng: fromLng },
        { lat: toLat, lng: toLng },
        detailed,
      );
    }
    // Chặn TRƯỚC khi gọi nhà cung cấp tuyến (đỡ tốn quota free tier) — chỉ tìm đường trong phạm vi tỉnh Lâm
    // Đồng, dùng lại ranh giới 123 xã/phường sẵn có trong PostGIS (wards.boundary), không cần
    // file/bảng riêng nào khác.
    const [fromInside, toInside] = await Promise.all([
      this.gisService.isPointInProvince(fromLat, fromLng),
      this.gisService.isPointInProvince(toLat, toLng),
    ]);
    if (!fromInside || !toInside) {
      throw new BadRequestException(
        'Điểm xuất phát hoặc điểm đến nằm ngoài phạm vi tỉnh Lâm Đồng — không tìm đường',
      );
    }

    this.assertCanRoute(profile);

    // Cảnh báo/chặn đường do commander đánh dấu (sạt lở, cây đổ...) — buffer sẵn thành
    // MultiPolygon ở HazardsService, null khi không có cảnh báo active nào (bỏ hẳn field
    // avoid_polygons khỏi request thay vì gửi mảng rỗng — đỡ phải đoán ORS xử lý mảng rỗng
    // thế nào khi chưa verify được).
    const avoidPolygons = await this.hazardsService.findActiveAvoidPolygons();
    const from = { lat: fromLat, lng: fromLng };
    const to = { lat: toLat, lng: toLng };
    const state = { valhallaFailed: false };

    let attempt = await this.requestRoute(
      state,
      profile,
      from,
      to,
      avoidPolygons,
      detailed,
    );
    let crossesHazard = false;
    if (!attempt.route && avoidPolygons) {
      // Nhà cung cấp báo KHÔNG có đường khi bắt né mọi vùng cảnh báo (VD 1 vùng nằm ngay trên đường ra của đội).
      // Thay vì bỏ trống (frontend chỉ còn đường thẳng nét đứt — không dẫn đường được), thử lại KHÔNG né
      // và đánh dấu tuyến đi xuyên vùng cảnh báo để giao diện cảnh báo rõ ràng. Không thử lại khi dịch vụ
      // lỗi (requestRoute đã ném 503 trước đó): hỏng là hỏng, thử lại chỉ tốn quota.
      this.logger.warn(
        'Không có đường nào tránh được các vùng cảnh báo chặn đường — thử lại tuyến đi xuyên vùng cảnh báo',
      );
      attempt = await this.requestRoute(
        state,
        profile,
        from,
        to,
        null,
        detailed,
      );
      crossesHazard = true;
    }

    const route = attempt.route;
    if (!route) {
      throw new ServiceUnavailableException(
        'Không tìm được tuyến đường phù hợp',
      );
    }

    const result: RouteResult = {
      distance_meters: route.distance_meters,
      duration_seconds: route.duration_seconds,
      geometry: route.geometry,
      profile,
      ...(attempt.approximate ? { profile_approximate: true as const } : {}),
      instructions: route.instructions,
      ...(route.alternate_geometry &&
      route.alternate_distance_meters !== undefined
        ? {
            alternate_geometry: route.alternate_geometry,
            alternate_distance_meters: route.alternate_distance_meters,
          }
        : {}),
    };

    if (crossesHazard) {
      result.crosses_hazard = true;
      result.hazards_crossed = await this.findCrossedSafely(route.geometry);
    }
    return result;
  }

  // Xuồng/ca nô. Khác đường bộ ở 2 chỗ có chủ đích: không kiểm ranh giới tỉnh (nạn nhân có thể ở ngoài khơi, dữ liệu
  // mặt nước tự giới hạn phạm vi), và không né cảnh báo chặn đường (sạt lở, cây đổ, ngập là chuyện của đường bộ).
  private async findWaterRoute(
    from: { lat: number; lng: number },
    to: { lat: number; lng: number },
    detailed: boolean,
  ): Promise<RouteResult> {
    const route = await this.waterway.route({ from, to, detailed });
    if (!route) {
      throw new ServiceUnavailableException(
        'Không có đường thuỷ nối tới vị trí này (xa sông, hồ, biển hoặc bị đập, thác chặn)',
      );
    }
    return { ...route, profile: 'boat', profile_approximate: true };
  }

  // Tra vùng cảnh báo bị tuyến cắt chỉ để BÁO THÊM cho người đi — DB lỗi thì vẫn phải trả tuyến (đang
  // cứu hộ, có tuyến xuyên vùng vẫn hơn không có gì), chỉ thiếu danh sách chi tiết.
  private async findCrossedSafely(
    geometry: [number, number][],
  ): Promise<CrossedHazard[]> {
    try {
      return await this.hazardsService.findCrossedBy(geometry);
    } catch (e: unknown) {
      const message = e instanceof Error ? e.message : String(e);
      this.logger.warn(`Không tra được vùng cảnh báo bị tuyến cắt: ${message}`);
      return [];
    }
  }
}
