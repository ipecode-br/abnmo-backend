import { z } from 'zod';

import { uuidSchema } from '@/domain/schemas/shared';

const phoneSchema = z.string().startsWith('+55');

export const inboundWhatsAppMessageSchema = z.object({
  id: z.string().min(1).max(256),
  type: z.string().min(1).max(64),
  timestamp: z.string().max(64).optional(),
  payload: z.record(z.string(), z.unknown()),
});

export type InboundWhatsAppMessage = z.infer<
  typeof inboundWhatsAppMessageSchema
>;

const sendWhatsAppJobSchema = z.discriminatedUnion('template', [
  z.object({
    template: z.literal('autoReply'),
    to: phoneSchema,
    userId: uuidSchema.optional(),
    inboundMessage: inboundWhatsAppMessageSchema,
  }),
  z.object({
    template: z.literal('completeSurvey'),
    to: phoneSchema,
    name: z.string().min(1),
    token: z.string().min(1),
    userId: uuidSchema.optional(),
  }),
  z.object({
    template: z.literal('declineSurvey'),
    to: phoneSchema,
    name: z.string().min(1),
    reason: z.string().min(1).max(500),
    userId: uuidSchema.optional(),
  }),
]);

export type SendWhatsAppJob = z.infer<typeof sendWhatsAppJobSchema>;

export type AutoReplyJob = Extract<SendWhatsAppJob, { template: 'autoReply' }>;

export function parseWhatsAppMessage(message: unknown): SendWhatsAppJob {
  return sendWhatsAppJobSchema.parse(message);
}
