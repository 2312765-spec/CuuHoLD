import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

export type UserRole = 'victim' | 'rescuer' | 'commander';

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true, length: 15 })
  phone: string;

  @Column({ length: 100 })
  name: string;

  @Column({ name: 'password_hash' })
  passwordHash: string;

  @Column({
    type: 'enum',
    enum: ['victim', 'rescuer', 'commander'],
    default: 'victim',
  })
  role: UserRole;

  @Column({ name: 'ward_code', type: 'varchar', nullable: true })
  wardCode: string | null;

  @Column({ name: 'is_active', default: true })
  isActive: boolean;

  @Column({ name: 'late_cancel_count', default: 0 })
  lateCancelCount: number;

  @Column({ name: 'is_flagged', default: false })
  isFlagged: boolean;

  // gis/14: false = số điện thoại chưa được xác minh là của người đăng ký (đăng ký công khai
  // chưa có OTP). Chỉ để chỉ huy biết nên gọi lại xác nhận — KHÔNG chặn gửi SOS.
  @Column({ name: 'phone_verified', default: false })
  phoneVerified: boolean;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
