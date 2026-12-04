import * as Sentry from '@sentry/node';

import { checkIsProcessed, markProcessed } from '@/shared/queue/utils';
import { anonymizePhoneE164 } from '@/utils/anonymize';

import { enqueueAutoReply } from '../enqueue-auto-reply';
import { logger } from '../logger';
import type {
  EventContext,
  WhatsAppEvent,
  WhatsAppInboundMessage,
  WhatsAppStatus,
  WhatsAppWebhookEntry,
} from '../types';

const IGNORED_INBOUND_MESSAGE_TYPES = new Set(['reaction']);
const BRAZIL_E164_REGEX = /^\+55\d{10,11}$/;

function normalizeInboundPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  const phone = `+${digits}`;

  return BRAZIL_E164_REGEX.test(phone) ? phone : null;
}

function reportStatus(
  status: WhatsAppStatus,
  event: WhatsAppEvent,
  context: EventContext,
): void {
  const recipient = status.recipient_id
    ? anonymizePhoneE164(status.recipient_id)
    : undefined;
  const userId = status.biz_opaque_callback_data;

  if (!status.status.toLowerCase().includes('failed')) {
    logger.info('WhatsApp message status received', {
      wamid: status.id,
      status: status.status,
      recipient,
      userId,
      statusTimestamp: status.timestamp,
      awsMessageId: event.messageId,
      snsMessageId: context.sns.MessageId,
    });

    return;
  }

  const failure = status.errors?.[0];

  logger.error('WhatsApp message delivery failed', {
    wamid: status.id,
    status: status.status,
    recipient,
    userId,
    statusTimestamp: status.timestamp,
    awsMessageId: event.messageId,
    snsMessageId: context.sns.MessageId,
    metaErrorCode: failure?.code,
    metaErrorTitle: failure?.title,
    metaErrorMessage: failure?.message,
    metaErrorDetails: failure?.error_data?.details,
  });

  Sentry.captureMessage(
    `WhatsApp message delivery failed${failure?.code ? ` (Meta ${failure.code})` : ''}`,
    {
      level: 'error',
      tags: {
        worker: 'events',
        source: 'whatsapp',
      },
      extra: {
        wamid: status.id,
        status: status.status,
        recipient,
        userId,
        awsMessageId: event.messageId,
        snsMessageId: context.sns.MessageId,
        metaErrorCode: failure?.code,
        metaErrorTitle: failure?.title,
        metaErrorMessage: failure?.message,
        metaErrorDetails: failure?.error_data?.details,
      },
    },
  );
}

function reportStatuses(
  statuses: WhatsAppStatus[],
  event: WhatsAppEvent,
  context: EventContext,
): void {
  for (const status of statuses) {
    const dedupKey = `${status.id}:${status.status}`;

    if (checkIsProcessed(dedupKey, context.processedKeys)) {
      continue;
    }

    reportStatus(status, event, context);

    markProcessed(dedupKey, context.processedKeys);
  }
}

async function processInboundMessages(
  messages: WhatsAppInboundMessage[],
  event: WhatsAppEvent,
  context: EventContext,
): Promise<void> {
  for (const message of messages) {
    const wamid = typeof message.id === 'string' ? message.id : '';
    const rawFrom = typeof message.from === 'string' ? message.from : '';
    const messageType =
      typeof message.type === 'string' && message.type !== ''
        ? message.type
        : 'unknown';

    if (!wamid || !rawFrom) {
      logger.error('WhatsApp inbound message missing required fields', {
        wamid: wamid || undefined,
        awsMessageId: event.messageId,
        snsMessageId: context.sns.MessageId,
      });

      continue;
    }

    if (IGNORED_INBOUND_MESSAGE_TYPES.has(messageType)) {
      logger.info('WhatsApp inbound message ignored', {
        wamid,
        type: messageType,
        awsMessageId: event.messageId,
        snsMessageId: context.sns.MessageId,
      });

      continue;
    }

    const phone = normalizeInboundPhone(rawFrom);

    if (!phone) {
      logger.info('WhatsApp inbound message from unsupported sender skipped', {
        wamid,
        type: messageType,
        awsMessageId: event.messageId,
        snsMessageId: context.sns.MessageId,
      });

      continue;
    }

    const dedupKey = `message:${wamid}`;

    if (checkIsProcessed(dedupKey, context.processedKeys)) {
      continue;
    }

    const sender = anonymizePhoneE164(phone);

    logger.info('WhatsApp inbound message received', {
      wamid,
      sender,
      type: messageType,
      awsMessageId: event.messageId,
      snsMessageId: context.sns.MessageId,
    });

    const sqsMessageId = await enqueueAutoReply(phone, {
      id: wamid,
      type: messageType,
      timestamp:
        typeof message.timestamp === 'string' ? message.timestamp : undefined,
      payload: message,
    });

    logger.info('WhatsApp auto-reply enqueued', {
      wamid,
      sender,
      sqsMessageId,
      awsMessageId: event.messageId,
      snsMessageId: context.sns.MessageId,
    });

    markProcessed(dedupKey, context.processedKeys);
  }
}

export async function handleWhatsAppEvent(
  payload: Record<string, unknown>,
  context: EventContext,
): Promise<void> {
  const event = payload as unknown as WhatsAppEvent;

  const webhookEntry =
    typeof event.whatsAppWebhookEntry === 'string'
      ? (JSON.parse(event.whatsAppWebhookEntry) as WhatsAppWebhookEntry)
      : event.whatsAppWebhookEntry;

  const statuses = webhookEntry.changes.flatMap(
    (change) => change.value.statuses ?? [],
  );
  const messages = webhookEntry.changes.flatMap(
    (change) => change.value.messages ?? [],
  );

  reportStatuses(statuses, event, context);

  await processInboundMessages(messages, event, context);
}
