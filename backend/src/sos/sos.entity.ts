import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  Index,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

export const SOS_TYPES = [
  'flood',
  'landslide',
  'accident',
  'medical',
  'fire',
  'lost',
  'drowning',
  'agricultural',
  'adventure',
  'other',
] as const;
export type SosType = (typeof SOS_TYPES)[number];

export const SOS_STATUSES = [
  'pending',
  'assigned',
  'in_progress',
  'arrived',
  'resolved',
  'cancelled',
  'false_alarm',
] as const;
export type SosStatus = (typeof SOS_STATUSES)[number];

// Các trạng thái coi như ĐÃ KẾT THÚC — phần bù của chúng là "đang hoạt động".
// Dùng chung cho findMyActive() và phép chặn "chỉ 1 SOS active/user" trong create()
// (SRS F-SOS-01). Trước đây danh sách này gõ tay trong findMyActive(); thêm chỗ dùng
// thứ hai mà copy lại là tạo đúng kiểu lệch âm thầm khi sau này có thêm trạng thái mới.
export const SOS_TERMINAL_STATUSES: readonly SosStatus[] = [
  'resolved',
  'cancelled',
  'false_alarm',
];

export interface GeoPoint {
  type: 'Point';
  coordinates: [number, number]; // [longitude, latitude]
}

@Entity('sos_requests')
export class SosRequest {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ name: 'victim_id' }) victimId: string;

  @Index({ spatial: true })
  @Column({ type: 'geometry', spatialFeatureType: 'Point', srid: 4326 })
  location: GeoPoint;

  @Column() type: SosType;
  @Column({ default: 'pending' }) status: SosStatus;
  @Column({ nullable: true }) description: string;
  @Column({ name: 'image_url', nullable: true }) imageUrl: string;
  @Column({ name: 'assigned_team_id', nullable: true }) assignedTeamId: string;
  @Column({ name: 'ward_code', nullable: true }) wardCode: string;
  @Column({ name: 'false_alarm_count', default: 0 }) falseAlarmCount: number;
  @Column({ name: 'location_estimated', default: false })
  locationEstimated: boolean;
  // Mức độ khẩn cấp 1–4 (gis/15, CLAUDE.md Mục 15.37). NULL = SOS cũ chưa phân loại.
  @Column({ type: 'smallint', nullable: true }) severity: number | null;
  @Column({ name: 'severity_source', default: 'default' })
  severitySource: string;
  @Column({ name: 'people_count', type: 'smallint', nullable: true })
  peopleCount: number | null;
  @Column({ name: 'triage_answers', type: 'jsonb', nullable: true })
  triageAnswers: unknown;
  @Column({ name: 'cancel_deadline', nullable: true }) cancelDeadline: Date;
  @CreateDateColumn({ name: 'created_at' }) createdAt: Date;
  @UpdateDateColumn({ name: 'updated_at' }) updatedAt: Date;
  @Column({ name: 'resolved_at', type: 'timestamptz', nullable: true })
  resolvedAt: Date | null;
}
