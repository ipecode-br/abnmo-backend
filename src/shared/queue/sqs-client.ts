import { SQSClient } from '@aws-sdk/client-sqs';

export function createSqsClient(queueUrl: string): SQSClient {
  const url = new URL(queueUrl);

  if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') {
    return new SQSClient({
      endpoint: `${url.protocol}//${url.host}`,
      region: 'us-east-1',
      credentials: {
        accessKeyId: 'test',
        secretAccessKey: 'test',
      },
    });
  }

  return new SQSClient({});
}
