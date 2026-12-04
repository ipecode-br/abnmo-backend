import { SUPPORT_EMAIL, SUPPORT_WHATSAPP } from '@/config';

import { WhatsAppTemplateMessage } from '../types';

export function buildAutoReplyTemplate(): WhatsAppTemplateMessage {
  return {
    name: 'auto_reply',
    language: 'pt_BR',
    components: [
      {
        type: 'body',
        parameters: [
          { type: 'text', text: SUPPORT_WHATSAPP },
          { type: 'text', text: SUPPORT_EMAIL },
        ],
      },
    ],
  };
}
