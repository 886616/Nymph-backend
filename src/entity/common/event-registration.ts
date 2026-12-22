import { Entity, PrimaryGeneratedColumn, Column, Index } from 'typeorm';
import { decimalTransformer } from '../../utils/decimalTransformer';

export const PAYMENT_STATUS = {
  CREATED: 'created',
  PAID: 'paid',
  FAILED: 'failed',
  ORDER_FAILED: 'order_failed',
} as const;

@Entity('event_registrations')
export class EventRegistration {
  @PrimaryGeneratedColumn({ unsigned: true })
  id: number;

  @Index('IDX_registration_event')
  @Column({ type: 'varchar', length: 120 })
  eventId: string;

  @Column({ type: 'varchar', length: 100 })
  fullName: string;

  @Column({ type: 'varchar', length: 254 })
  email: string;

  @Column({ type: 'varchar', length: 30 })
  phone: string;

  @Column({ type: 'varchar', length: 150, nullable: true })
  organisation: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  designation: string | null;

  @Column({ type: 'varchar', length: 100 })
  city: string;

  @Column({ type: 'smallint', unsigned: true })
  participants: number;

  @Column({ type: 'text', nullable: true })
  additionalParticipants: string | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @Column({ type: 'boolean', default: false })
  acceptedTerms: boolean;

  @Column({ type: 'varchar', length: 3, nullable: true })
  currency: string | null;

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true, transformer: decimalTransformer })
  unitPrice: number | null;

  @Column({ type: 'int', unsigned: true, nullable: true })
  amountMinor: number | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  pricingTier: string | null;

  @Column({ type: 'varchar', length: 20, default: PAYMENT_STATUS.CREATED })
  paymentStatus: string;

  @Index('UQ_registration_order', { unique: true })
  @Column({ type: 'varchar', length: 40, nullable: true })
  razorpayOrderId: string | null;

  @Index('UQ_registration_payment', { unique: true })
  @Column({ type: 'varchar', length: 40, nullable: true })
  razorpayPaymentId: string | null;

  @Column({ type: 'datetime', nullable: true })
  paidOn: Date | null;

  @Column({ type: 'varchar', length: 20, default: 'pending' })
  emailStatus: string;

  @Column({ type: 'datetime' })
  createdOn: Date;
}

export const toReferenceCode = (id: number): string => `NYMPH-${String(id).padStart(5, '0')}`;
