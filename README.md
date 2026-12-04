# ABNMO — Backend

API do Sistema Viver Melhor (SVM) para a ABNMO. Plataforma centralizada para acompanhamento de pacientes, gerenciamento de encaminhamentos e consolidação de dados clínicos por equipes multidisciplinares de saúde.

## Stack

Node.js · NestJS · TypeORM · PostgreSQL · Zod · AWS SQS + Lambda · Sentry · Docker

## Pré-requisitos

- **Node.js** ≥ 22
- **npm** ≥ 9
- **Docker** (para o banco de dados PostgreSQL e SQS local via LocalStack)

## Instalação

```bash
git clone https://github.com/ipecode-br/abnmo-backend.git
cd abnmo-backend
npm install
cp .env.example .env
```

## Desenvolvimento

```bash
npm run dev
```

Sobe o banco via Docker, cria a fila SQS no LocalStack, executa as migrations pendentes e inicia o servidor com hot-reload em `http://localhost:3333`.

### Seed (dados de exemplo)

```bash
npm run db:seed-dev
```

### Validação (formatação + lint + tipos)

```bash
npm run lint:prettier:fix && npm run validate
```

## Workers

Processos assíncronos executados como funções AWS Lambda, acionados via filas SQS. Isolados da API — falhas no worker não impactam o tempo de resposta HTTP.

### LocalStack (SQS local)

O `docker compose` de desenvolvimento já inclui o LocalStack com SQS. As filas (`email-queue`, `whatsapp-queue`, `events-queue`, `survey-analysis-queue` + DLQs) são criadas automaticamente ao rodar `npm run dev` ou manualmente com:

```bash
npm run services:setup-queues
```

### Rodando workers localmente

| Worker          | Comando                              | Descrição                                                                            |
| --------------- | ------------------------------------ | ------------------------------------------------------------------------------------ |
| Email           | `npm run dev:email-worker`           | Consome a fila `email-queue` e envia via SES ou Resend                               |
| WhatsApp        | `npm run dev:whatsapp-worker`        | Consome a fila `whatsapp-queue` e envia via Meta Social Messaging                    |
| Events          | `npm run dev:events-worker`          | Consome a fila `events-queue`, reporta status e enfileira auto-respostas do WhatsApp |
| Survey analysis | `npm run dev:survey-analysis-worker` | Consome a fila `survey-analysis-queue` e analisa respostas com OpenAI                |

Os comandos usam `tsx watch` — reiniciam automaticamente ao editar o código. O worker de survey analysis também exige `OPENAI_API_KEY` e acesso ao banco (`DB_*`) no ambiente. O worker de WhatsApp exige acesso ao banco para o controle de cooldown das auto-respostas.

Para simular entradas nas filas (sem precisar de mensagem real da Meta):

```bash
npm run dev:whatsapp-enqueue -- [scenario] [phone]
npm run dev:events-enqueue -- [scenario] [phone] [userId]
```

Cenários de mensagem de WhatsApp: `auto-reply`, `complete-survey`, `decline-survey`, `bad-phone`, `empty-name`, `long-reason`, `unknown-template`. Cenários de evento: `delivered`, `failed`, `handover-failed`, `inbound`, `unknown-source`.

### Criando novos workers

Veja [`docs/workers.md`](docs/workers.md) para o guia completo de criação de workers com `createQueueWorkerHandler`.

### Testando workers

Testes unitários dos workers rodam junto com a suíte completa (`npm run test:unit`). Para rodar apenas os testes de workers:

```bash
npx jest --config tests/config/jest-unit.json tests/unit/workers/
```

## Testes

```bash
npm run test              # suíte completa (unit + e2e)
npm run test:unit          # apenas unitários (paralelo, sem banco)
npm run test:prepare && npm run test:e2e  # apenas e2e
```

Para rodar um único arquivo e2e:

```bash
npm run test:prepare && npx jest --config tests/config/jest-e2e.json tests/e2e/appointments.e2e-spec.ts
```

Testes unitários usam repositórios mockados. Testes e2e executam contra o mesmo banco de desenvolvimento, em um schema `test` isolado via `search_path` do PostgreSQL.

## Monitoramento

O Sentry captura erros 5xx e encaminha logs de erro quando configurado via variáveis de ambiente:

```bash
SENTRY_DSN="https://<key>@o<orgId>.ingest.sentry.io/<projectId>"
SENTRY_LOGS="error"  # "none" | "error" | "all"
```

Sem `SENTRY_DSN`, o Sentry permanece inativo — seguro para desenvolvimento local e repositório público.

## Contribuindo

Veja [`CONTRIBUTING.md`](CONTRIBUTING.md) para diretrizes de contribuição, fluxo de branches e criação de PRs.

## Documentação

Consulte [`docs/index.md`](docs/index.md) para detalhes de arquitetura, autenticação, permissões, DTOs, controllers e uso de schemas Zod.
