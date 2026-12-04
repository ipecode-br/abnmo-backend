import type { DataSource } from 'typeorm';

import { SendWhatsAppJob } from '@/shared/queue/schemas/whatsapp';

import { runAutoReplyWithCooldown } from './auto-reply';
import { logger } from './logger';
import { sendViaSocialMessaging } from './providers/social-messaging';
import { buildAutoReplyTemplate } from './templates/auto-reply';
import { buildCompleteSurveyTemplate } from './templates/complete-survey';
import { buildDeclineSurveyTemplate } from './templates/decline-survey';
import { WhatsAppTemplateMessage } from './types';

function resolveTemplate(job: SendWhatsAppJob): WhatsAppTemplateMessage {
  switch (job.template) {
    case 'autoReply':
      return buildAutoReplyTemplate();
    case 'completeSurvey':
      return buildCompleteSurveyTemplate(job);
    case 'declineSurvey':
      return buildDeclineSurveyTemplate(job);
    default: {
      const _exhaustive: never = job;
      throw new Error(
        `Unhandled WhatsApp template: ${(_exhaustive as unknown as { template: string }).template}`,
      );
    }
  }
}

async function sendTemplate(
  job: SendWhatsAppJob,
  template: WhatsAppTemplateMessage,
): Promise<void> {
  const payload = {
    messaging_product: 'whatsapp',
    to: job.to,
    type: 'template',
    template: {
      name: template.name,
      language: { code: template.language },
      components: template.components,
    },
    ...(job.userId && { biz_opaque_callback_data: job.userId }),
  };

  try {
    await sendViaSocialMessaging({
      message: new TextEncoder().encode(JSON.stringify(payload)),
    });

    logger.info('WhatsApp message sent', {
      userId: job.userId,
      template: job.template,
    });
  } catch (err) {
    logger.error('WhatsApp message send failed', {
      userId: job.userId,
      template: job.template,
      error: err instanceof Error ? err.message : String(err),
    });

    throw err;
  }
}

export async function sendWhatsApp(
  job: SendWhatsAppJob,
  dataSource?: DataSource,
): Promise<void> {
  const template = resolveTemplate(job);

  if (job.template !== 'autoReply') {
    await sendTemplate(job, template);
    return;
  }

  if (!dataSource) {
    throw new TypeError('DataSource is required to send an auto-reply');
  }

  await runAutoReplyWithCooldown(job, dataSource, () =>
    sendTemplate(job, template),
  );
}
