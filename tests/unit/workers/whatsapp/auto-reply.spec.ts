const mockLogInfo = jest.fn();

jest.mock('@/workers/whatsapp/logger', () => ({
  logger: { info: mockLogInfo, error: jest.fn() },
}));

jest.mock('@/workers/whatsapp/env', () => ({
  env: { WHATSAPP_AUTO_REPLY_COOLDOWN_HOURS: 24 },
}));

import type { DataSource } from 'typeorm';

import { WhatsAppAutoReply } from '@/domain/entities/whatsapp-auto-reply';
import type { AutoReplyJob } from '@/shared/queue/schemas/whatsapp';
import { runAutoReplyWithCooldown } from '@/workers/whatsapp/auto-reply';

const job: AutoReplyJob = {
  template: 'autoReply',
  to: '+5511999999999',
  inboundMessage: {
    id: 'wamid.inbound',
    type: 'text',
    timestamp: '1736379042',
    payload: {
      from: '5511999999999',
      id: 'wamid.inbound',
      type: 'text',
      text: { body: 'Olá' },
    },
  },
};

describe('runAutoReplyWithCooldown()', () => {
  let repository: {
    findOne: jest.Mock;
    create: jest.Mock;
    save: jest.Mock;
  };
  let manager: {
    query: jest.Mock;
    getRepository: jest.Mock;
  };
  let dataSource: DataSource;

  beforeEach(() => {
    jest.clearAllMocks();

    repository = {
      findOne: jest.fn(),
      create: jest.fn((input: Partial<WhatsAppAutoReply>) => input),
      save: jest.fn(async (input: Partial<WhatsAppAutoReply>) => ({
        ...input,
        id: 'reply-id',
      })),
    };

    manager = {
      query: jest.fn(),
      getRepository: jest.fn(() => repository),
    };

    dataSource = {
      transaction: jest.fn(async (callback: (m: unknown) => unknown) =>
        callback(manager),
      ),
    } as unknown as DataSource;
  });

  it('sends and records the first auto-reply for a phone', async () => {
    repository.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    const send = jest.fn().mockResolvedValue(undefined);

    await runAutoReplyWithCooldown(job, dataSource, send);

    expect(manager.query).toHaveBeenCalledWith(
      'SELECT pg_advisory_xact_lock(hashtext($1))',
      [job.to],
    );
    expect(send).toHaveBeenCalledTimes(1);
    expect(repository.save).toHaveBeenCalledWith(
      expect.objectContaining({
        phone: job.to,
        messageId: job.inboundMessage.id,
        messageType: job.inboundMessage.type,
        message: job.inboundMessage.payload,
        receivedAt: new Date(1736379042000),
      }),
    );
    expect(mockLogInfo).toHaveBeenCalledWith(
      'WhatsApp auto-reply recorded',
      expect.objectContaining({
        wamid: job.inboundMessage.id,
        replyId: 'reply-id',
      }),
    );
  });

  it('skips when the last auto-reply is within the cooldown window', async () => {
    repository.findOne
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ repliedAt: new Date() } as WhatsAppAutoReply);
    const send = jest.fn();

    await runAutoReplyWithCooldown(job, dataSource, send);

    expect(send).not.toHaveBeenCalled();
    expect(repository.save).not.toHaveBeenCalled();
    expect(mockLogInfo).toHaveBeenCalledWith(
      'WhatsApp auto-reply skipped (cooldown)',
      expect.objectContaining({ wamid: job.inboundMessage.id }),
    );
  });

  it('sends again when the last auto-reply is older than the cooldown', async () => {
    repository.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce({
      repliedAt: new Date(Date.now() - 25 * 60 * 60 * 1000),
    } as WhatsAppAutoReply);
    const send = jest.fn().mockResolvedValue(undefined);

    await runAutoReplyWithCooldown(job, dataSource, send);

    expect(send).toHaveBeenCalledTimes(1);
    expect(repository.save).toHaveBeenCalledTimes(1);
  });

  it('skips when the inbound message was already processed', async () => {
    repository.findOne.mockResolvedValueOnce({
      id: 'existing-reply',
    } as WhatsAppAutoReply);
    const send = jest.fn();

    await runAutoReplyWithCooldown(job, dataSource, send);

    expect(send).not.toHaveBeenCalled();
    expect(repository.save).not.toHaveBeenCalled();
    expect(mockLogInfo).toHaveBeenCalledWith(
      'WhatsApp auto-reply skipped (message already processed)',
      expect.objectContaining({ wamid: job.inboundMessage.id }),
    );
  });

  it('does not record the auto-reply when sending fails', async () => {
    repository.findOne.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    const send = jest.fn().mockRejectedValue(new Error('send failed'));

    await expect(
      runAutoReplyWithCooldown(job, dataSource, send),
    ).rejects.toThrow('send failed');

    expect(repository.save).not.toHaveBeenCalled();
  });
});
