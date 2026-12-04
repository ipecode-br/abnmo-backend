import { SendMessageCommand } from '@aws-sdk/client-sqs';

import type { MessageEnvelope } from '@/shared/queue/envelope';
import type {
  InboundWhatsAppMessage,
  SendWhatsAppJob,
} from '@/shared/queue/schemas/whatsapp';
import { createSqsClient } from '@/shared/queue/sqs-client';
import { generateQueueIdempotencyKey } from '@/shared/queue/utils';

import { env } from './env';

const sqs = createSqsClient(env.WHATSAPP_QUEUE_URL);

export async function enqueueAutoReply(
  to: string,
  inboundMessage: InboundWhatsAppMessage,
): Promise<string | undefined> {
  const message: MessageEnvelope<SendWhatsAppJob> = {
    version: 1,
    type: 'whatsapp',
    payload: { template: 'autoReply', to, inboundMessage },
    idempotencyKey: generateQueueIdempotencyKey(),
  };

  const response = await sqs.send(
    new SendMessageCommand({
      QueueUrl: env.WHATSAPP_QUEUE_URL,
      MessageBody: JSON.stringify(message),
    }),
  );

  return response.MessageId;
}
