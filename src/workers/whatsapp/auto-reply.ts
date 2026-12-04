import type { DataSource } from 'typeorm';

import { WhatsAppAutoReply } from '@/domain/entities/whatsapp-auto-reply';
import type { AutoReplyJob } from '@/shared/queue/schemas/whatsapp';
import { anonymizePhoneE164 } from '@/utils/anonymize';

import { env } from './env';
import { logger } from './logger';

function parseReceivedAt(timestamp: string | undefined): Date {
  if (!timestamp) return new Date();

  const seconds = Number(timestamp);

  if (!Number.isFinite(seconds)) return new Date();

  return new Date(seconds * 1000);
}

export async function runAutoReplyWithCooldown(
  job: AutoReplyJob,
  dataSource: DataSource,
  send: () => Promise<void>,
): Promise<void> {
  const cooldownMs = env.WHATSAPP_AUTO_REPLY_COOLDOWN_HOURS * 60 * 60 * 1000;
  const sender = anonymizePhoneE164(job.to);

  await dataSource.transaction(async (manager) => {
    await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [job.to]);

    const repository = manager.getRepository(WhatsAppAutoReply);

    const duplicate = await repository.findOne({
      where: { messageId: job.inboundMessage.id },
      select: { id: true },
    });

    if (duplicate) {
      logger.info('WhatsApp auto-reply skipped (message already processed)', {
        wamid: job.inboundMessage.id,
        sender,
      });

      return;
    }

    const lastReply = await repository.findOne({
      where: { phone: job.to },
      order: { repliedAt: 'DESC' },
      select: { repliedAt: true },
    });

    if (lastReply && Date.now() - lastReply.repliedAt.getTime() < cooldownMs) {
      logger.info('WhatsApp auto-reply skipped (cooldown)', {
        wamid: job.inboundMessage.id,
        sender,
      });

      return;
    }

    await send();

    const autoReply = repository.create({
      phone: job.to,
      messageId: job.inboundMessage.id,
      messageType: job.inboundMessage.type,
      message: job.inboundMessage.payload,
      receivedAt: parseReceivedAt(job.inboundMessage.timestamp),
      repliedAt: new Date(),
    });

    const saved = await repository.save(autoReply);

    logger.info('WhatsApp auto-reply recorded', {
      wamid: job.inboundMessage.id,
      sender,
      replyId: saved.id,
    });
  });
}
