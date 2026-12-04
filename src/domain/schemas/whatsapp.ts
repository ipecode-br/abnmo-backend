import { z } from 'zod';

import { baseEntitySchema } from './base';
import { datetimeSchema } from './shared';

export const whatsAppAutoReplySchema = z.strictObject({
  ...baseEntitySchema.shape,
  phone: z.string().startsWith('+55').max(16),
  messageId: z.string().min(1).max(256),
  messageType: z.string().min(1).max(64),
  message: z.record(z.string(), z.unknown()),
  receivedAt: datetimeSchema,
  repliedAt: datetimeSchema,
});
export type WhatsAppAutoReplySchema = z.infer<typeof whatsAppAutoReplySchema>;
