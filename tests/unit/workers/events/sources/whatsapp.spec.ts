const mockLogInfo = jest.fn();
const mockLogError = jest.fn();
const mockSentryCaptureMessage = jest.fn();
const mockEnqueueAutoReply = jest.fn();

jest.mock('@/workers/events/logger', () => ({
  logger: { info: mockLogInfo, error: mockLogError },
}));

jest.mock('@/workers/events/enqueue-auto-reply', () => ({
  enqueueAutoReply: mockEnqueueAutoReply,
}));

jest.mock('@sentry/node', () => ({
  captureMessage: mockSentryCaptureMessage,
}));

import type { QueueProcessedKeys } from '@/shared/queue/utils';
import { handleWhatsAppEvent } from '@/workers/events/sources/whatsapp';
import type { EventContext } from '@/workers/events/types';

function makeContext(
  processedKeys: QueueProcessedKeys = new Map(),
): EventContext {
  return {
    sns: {
      Type: 'Notification',
      MessageId: 'sns-message-1',
      TopicArn: 'arn:aws:sns:us-east-1:123456789012:whatsapp-events',
      Message: '{}',
      Timestamp: '2026-11-18T12:00:00.000Z',
    },
    processedKeys,
  };
}

function makePayload(
  statuses: Record<string, unknown>[],
  messages: Record<string, unknown>[] = [],
): Record<string, unknown> {
  return {
    whatsAppWebhookEntry: JSON.stringify({
      id: 'waba-id',
      changes: [
        {
          field: 'messages',
          value: {
            messaging_product: 'whatsapp',
            metadata: {
              display_phone_number: '5511999999999',
              phone_number_id: 'phone-number-id',
            },
            statuses,
            ...(messages.length > 0 && { messages }),
          },
        },
      ],
    }),
    messageId: 'aws-message-1',
    message_timestamp: '2026-11-18T12:00:00.000Z',
  };
}

function makeInboundMessage(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    from: '5511999999999',
    id: 'wamid.inbound',
    timestamp: '1736379042',
    type: 'text',
    text: { body: 'Olá, preciso de ajuda.' },
    ...overrides,
  };
}

const metaParameterError = {
  code: 132000,
  title: 'Something went wrong',
  message:
    'Number of parameters does not match the number of params expected by the template',
  error_data: {
    details: 'Template survey_declined expects 2 params but 4 were sent.',
  },
};

const USER_ID = '01900000-0000-7000-8000-000000000001';
const MASKED_RECIPIENT = '+551199***99';

describe('handleWhatsAppEvent()', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockEnqueueAutoReply.mockResolvedValue('sqs-message-1');
  });

  it('logs and captures a failed delivery with Meta error details', async () => {
    const payload = makePayload([
      {
        id: 'wamid.failed',
        status: 'failed',
        timestamp: '1736379042',
        recipient_id: '+5511999999999',
        biz_opaque_callback_data: USER_ID,
        errors: [metaParameterError],
      },
    ]);

    await handleWhatsAppEvent(payload, makeContext());

    expect(mockLogError).toHaveBeenCalledWith(
      'WhatsApp message delivery failed',
      expect.objectContaining({
        wamid: 'wamid.failed',
        status: 'failed',
        recipient: MASKED_RECIPIENT,
        userId: USER_ID,
        awsMessageId: 'aws-message-1',
        metaErrorCode: 132000,
        metaErrorTitle: 'Something went wrong',
        metaErrorMessage: metaParameterError.message,
        metaErrorDetails: metaParameterError.error_data.details,
      }),
    );
    expect(mockSentryCaptureMessage).toHaveBeenCalledWith(
      'WhatsApp message delivery failed (Meta 132000)',
      expect.objectContaining({
        level: 'error',
        tags: expect.objectContaining({
          worker: 'events',
          source: 'whatsapp',
        }),
        extra: expect.objectContaining({
          wamid: 'wamid.failed',
          recipient: MASKED_RECIPIENT,
          userId: USER_ID,
        }),
      }),
    );
    expect(mockLogInfo).not.toHaveBeenCalled();
  });

  it('never logs or captures the full recipient phone number', async () => {
    const payload = makePayload([
      {
        id: 'wamid.no-leak',
        status: 'failed',
        recipient_id: '+5511999999999',
        biz_opaque_callback_data: USER_ID,
        errors: [metaParameterError],
      },
    ]);

    await handleWhatsAppEvent(payload, makeContext());

    expect(JSON.stringify(mockLogError.mock.calls)).not.toContain(
      '+5511999999999',
    );
    expect(JSON.stringify(mockSentryCaptureMessage.mock.calls)).not.toContain(
      '+5511999999999',
    );
  });

  it('captures a handover failure reported with a generated status name', async () => {
    const payload = makePayload([
      {
        id: 'wamid.handover',
        status: 'WhatsApp Message Handover Failed',
        recipient_id: '+5511999999999',
        biz_opaque_callback_data: USER_ID,
        errors: [
          {
            code: 131026,
            title: 'Message undeliverable',
            message: 'Message undeliverable',
          },
        ],
      },
    ]);

    await handleWhatsAppEvent(payload, makeContext());

    expect(mockLogError).toHaveBeenCalledWith(
      'WhatsApp message delivery failed',
      expect.objectContaining({
        wamid: 'wamid.handover',
        status: 'WhatsApp Message Handover Failed',
        recipient: MASKED_RECIPIENT,
        userId: USER_ID,
        metaErrorCode: 131026,
      }),
    );
    expect(mockSentryCaptureMessage).toHaveBeenCalledWith(
      'WhatsApp message delivery failed (Meta 131026)',
      expect.anything(),
    );
  });

  it('logs non-failed statuses without capturing Sentry', async () => {
    const payload = makePayload([
      {
        id: 'wamid.delivered',
        status: 'delivered',
        timestamp: '1736379042',
        recipient_id: '+5511999999999',
        biz_opaque_callback_data: USER_ID,
      },
    ]);

    await handleWhatsAppEvent(payload, makeContext());

    expect(mockLogInfo).toHaveBeenCalledWith(
      'WhatsApp message status received',
      expect.objectContaining({
        wamid: 'wamid.delivered',
        status: 'delivered',
        recipient: MASKED_RECIPIENT,
        userId: USER_ID,
      }),
    );
    expect(mockLogError).not.toHaveBeenCalled();
    expect(mockSentryCaptureMessage).not.toHaveBeenCalled();
  });

  it('logs a masked recipient when callback data is missing', async () => {
    const payload = makePayload([
      {
        id: 'wamid.no-callback',
        status: 'delivered',
        recipient_id: '+5511999999999',
      },
    ]);

    await handleWhatsAppEvent(payload, makeContext());

    const extras = mockLogInfo.mock.calls[0][1] as Record<string, unknown>;

    expect(extras.recipient).toBe(MASKED_RECIPIENT);
    expect(extras.userId).toBeUndefined();
  });

  it('processes mixed statuses in the same event', async () => {
    const payload = makePayload([
      {
        id: 'wamid.a',
        status: 'delivered',
        recipient_id: '+5511999999999',
        biz_opaque_callback_data: USER_ID,
      },
      {
        id: 'wamid.b',
        status: 'failed',
        recipient_id: '+5511888888888',
        biz_opaque_callback_data: '01900000-0000-7000-8000-000000000002',
        errors: [metaParameterError],
      },
    ]);

    await handleWhatsAppEvent(payload, makeContext());

    expect(mockLogInfo).toHaveBeenCalledTimes(1);
    expect(mockLogError).toHaveBeenCalledTimes(1);
    expect(mockSentryCaptureMessage).toHaveBeenCalledTimes(1);
  });

  it('skips duplicate statuses within the dedup window', async () => {
    const payload = makePayload([
      {
        id: 'wamid.duplicate',
        status: 'delivered',
        recipient_id: '+5511999999999',
        biz_opaque_callback_data: USER_ID,
      },
    ]);
    const processedKeys: QueueProcessedKeys = new Map();

    await handleWhatsAppEvent(payload, makeContext(processedKeys));
    await handleWhatsAppEvent(payload, makeContext(processedKeys));

    expect(mockLogInfo).toHaveBeenCalledTimes(1);
  });

  it('does not log when the event has no statuses', async () => {
    await handleWhatsAppEvent(makePayload([]), makeContext());

    expect(mockLogInfo).not.toHaveBeenCalled();
    expect(mockLogError).not.toHaveBeenCalled();
    expect(mockSentryCaptureMessage).not.toHaveBeenCalled();
  });

  it('accepts a webhook entry delivered as an object', async () => {
    await handleWhatsAppEvent(
      {
        whatsAppWebhookEntry: {
          id: 'waba-id',
          changes: [
            {
              field: 'messages',
              value: {
                statuses: [
                  {
                    id: 'wamid.object',
                    status: 'delivered',
                    recipient_id: '+5511999999999',
                    biz_opaque_callback_data: USER_ID,
                  },
                ],
              },
            },
          ],
        },
        messageId: 'aws-message-1',
      },
      makeContext(),
    );

    expect(mockLogInfo).toHaveBeenCalledWith(
      'WhatsApp message status received',
      expect.objectContaining({
        wamid: 'wamid.object',
        recipient: MASKED_RECIPIENT,
        userId: USER_ID,
      }),
    );
  });

  it('enqueues an auto-reply for an inbound message', async () => {
    const inboundMessage = makeInboundMessage();

    await handleWhatsAppEvent(makePayload([], [inboundMessage]), makeContext());

    expect(mockEnqueueAutoReply).toHaveBeenCalledWith('+5511999999999', {
      id: 'wamid.inbound',
      type: 'text',
      timestamp: '1736379042',
      payload: inboundMessage,
    });
    expect(mockLogInfo).toHaveBeenCalledWith(
      'WhatsApp inbound message received',
      expect.objectContaining({
        wamid: 'wamid.inbound',
        sender: MASKED_RECIPIENT,
        type: 'text',
      }),
    );
    expect(mockLogInfo).toHaveBeenCalledWith(
      'WhatsApp auto-reply enqueued',
      expect.objectContaining({
        wamid: 'wamid.inbound',
        sender: MASKED_RECIPIENT,
        sqsMessageId: 'sqs-message-1',
      }),
    );
  });

  it('skips duplicate inbound messages within the dedup window', async () => {
    const payload = makePayload([], [makeInboundMessage()]);
    const processedKeys: QueueProcessedKeys = new Map();

    await handleWhatsAppEvent(payload, makeContext(processedKeys));
    await handleWhatsAppEvent(payload, makeContext(processedKeys));

    expect(mockEnqueueAutoReply).toHaveBeenCalledTimes(1);
  });

  it('ignores inbound reaction messages', async () => {
    await handleWhatsAppEvent(
      makePayload(
        [],
        [makeInboundMessage({ type: 'reaction', reaction: { emoji: '👍' } })],
      ),
      makeContext(),
    );

    expect(mockEnqueueAutoReply).not.toHaveBeenCalled();
    expect(mockLogInfo).toHaveBeenCalledWith(
      'WhatsApp inbound message ignored',
      expect.objectContaining({ wamid: 'wamid.inbound', type: 'reaction' }),
    );
  });

  it('skips inbound messages from unsupported sender numbers', async () => {
    await handleWhatsAppEvent(
      makePayload([], [makeInboundMessage({ from: '14155550123' })]),
      makeContext(),
    );

    expect(mockEnqueueAutoReply).not.toHaveBeenCalled();
    expect(mockLogInfo).toHaveBeenCalledWith(
      'WhatsApp inbound message from unsupported sender skipped',
      expect.objectContaining({ wamid: 'wamid.inbound' }),
    );
  });

  it('skips inbound messages missing required fields', async () => {
    await handleWhatsAppEvent(
      makePayload([], [{ type: 'text' }]),
      makeContext(),
    );

    expect(mockEnqueueAutoReply).not.toHaveBeenCalled();
    expect(mockLogError).toHaveBeenCalledWith(
      'WhatsApp inbound message missing required fields',
      expect.objectContaining({ awsMessageId: 'aws-message-1' }),
    );
  });

  it('never logs the full inbound sender phone number', async () => {
    await handleWhatsAppEvent(
      makePayload([], [makeInboundMessage()]),
      makeContext(),
    );

    expect(JSON.stringify(mockLogInfo.mock.calls)).not.toContain(
      '+5511999999999',
    );
    expect(JSON.stringify(mockLogError.mock.calls)).not.toContain(
      '+5511999999999',
    );
  });

  it('processes statuses and inbound messages in the same event', async () => {
    await handleWhatsAppEvent(
      makePayload(
        [
          {
            id: 'wamid.delivered',
            status: 'delivered',
            recipient_id: '+5511999999999',
          },
        ],
        [makeInboundMessage()],
      ),
      makeContext(),
    );

    expect(mockLogInfo).toHaveBeenCalledWith(
      'WhatsApp message status received',
      expect.anything(),
    );
    expect(mockEnqueueAutoReply).toHaveBeenCalledTimes(1);
  });

  it('throws "TypeError" when payload misses "whatsAppWebhookEntry"', async () => {
    await expect(
      handleWhatsAppEvent({ messageId: 'aws-message-1' }, makeContext()),
    ).rejects.toThrow(TypeError);
  });

  it('throws "SyntaxError" when webhook entry is not valid JSON', async () => {
    await expect(
      handleWhatsAppEvent(
        { whatsAppWebhookEntry: 'not valid json' },
        makeContext(),
      ),
    ).rejects.toThrow(SyntaxError);
  });
});
