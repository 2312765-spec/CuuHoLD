import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  Index,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

import type { RescueTeamStatus } from '../common/socket-events.types';
import type { RouteProfile } from '../routing/route-profile';

export const RESCUE_TEAM_STATUSES: readonly RescueTeamStatus[] = [
  'available',
  'busy',
  'offline',
] as const;
export type { RescueTeamStatus };

export interface GeoPoint {
  type: 'Point';
  coordinates: [number, number]; // [longitude, latitude]
}

@Entity('rescue_teams')
export class RescueTeam {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ length: 100 }) name: string;
  @Column({ name: 'leader_id' }) leaderId: string;
  @Column({ name: 'ward_code' }) wardCode: string;
  @Column('text', { array: true, default: '{}' }) specialties: string[];

  @Index({ spatial: true })
  @Column({
    type: 'geometry',
    spatialFeatureType: 'Point',
    srid: 4326,
    nullable: true,
  })
  currentLocation: GeoPoint | null;

  @Column({ default: 'offline' }) status: RescueTeamStatus;

  // Phương tiện của đội (gis/15): quyết định đường/thời gian đến khi chọn đội tự động và khi nạn nhân xem đội đang tới.
  @Column({ type: 'varchar', length: 12, default: 'car' })
  vehicle: RouteProfile;

  @CreateDateColumn({ name: 'created_at' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at' }) updatedAt: Date;
}
