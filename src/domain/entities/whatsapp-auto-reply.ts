import { Column, Entity, Index } from 'typeorm';

import type { WhatsAppAutoReplySchema } from '../schemas/whatsapp';
import { BaseEntity } from './base';

@Entity('whatsapp_auto_replies')
@Index('IDX_whatsapp_auto_replies_phone_replied_at', ['phone', 'repliedAt'])
export class WhatsAppAutoReply
  extends BaseEntity
  implements WhatsAppAutoReplySchema
{
  @Column({ type: 'varchar', length: 16 })
  phone: string;

  @Column({ type: 'varchar', length: 256, unique: true })
  messageId: string;

  @Column({ type: 'varchar', length: 64 })
  messageType: string;

  @Column({ type: 'jsonb' })
  message: Record<string, unknown>;

  @Column({ type: 'timestamp' })
  receivedAt: Date;

  @Column({ type: 'timestamp' })
  repliedAt: Date;
}
