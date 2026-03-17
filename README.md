# Conciliation

Script de conciliação automática de branches Git com resolução de conflitos via Claude AI.

Mergea a branch de produção na branch de desenvolvimento, resolve conflitos simples automaticamente e notifica no Slack.

## Setup

```bash
npm install
```

Crie o arquivo `.env` com as credenciais:

```env
GITLAB_URL=https://gitlab.example.com
GITLAB_TOKEN=glpat-xxxxxxxxxxxxxxxxxxxx
SLACK_WEBHOOK_URL=https://hooks.slack.com/services/YOUR/WEBHOOK/HERE
ANTHROPIC_API_KEY=sk-ant-xxxxxxxxxxxxxxxxxxxx
```

## Uso

```bash
npx tsx src/index.ts <PROD_BRANCH> <DEV_BRANCH> <GITLAB_PROJECT> <REPO_PATH>
```

### Exemplos

```bash
# Conciliar main → develop
npx tsx src/index.ts main develop my-group/my-api /home/user/repos/my-api

# Conciliar master → staging de outro projeto
npx tsx src/index.ts master staging my-group/my-web /home/user/repos/my-web

# Rodar para vários projetos em sequência
npx tsx src/index.ts main develop my-group/my-api /home/user/repos/my-api && \
npx tsx src/index.ts main develop my-group/my-web /home/user/repos/my-web && \
npx tsx src/index.ts main develop my-group/my-admin /home/user/repos/my-admin
```

## Rodar com PM2 (cron)

Instale o PM2 globalmente se ainda não tiver:

```bash
npm install -g pm2
```

### Um projeto

```bash
pm2 start npx \
  --name "conciliation-my-api" \
  --cron-restart="0 8 * * 1-5" \
  --no-autorestart \
  -- tsx src/index.ts main develop my-group/my-api /home/user/repos/my-api
```

### Vários projetos via ecosystem

Crie o arquivo `ecosystem.config.cjs`:

```js
module.exports = {
  apps: [
    {
      name: "conciliation-my-api",
      script: "npx",
      args: "tsx src/index.ts main develop my-group/my-api /home/user/repos/my-api",
      cron_restart: "0 8 * * 1-5", // seg-sex às 8h
      autorestart: false,
    },
    {
      name: "conciliation-my-web",
      script: "npx",
      args: "tsx src/index.ts main develop my-group/my-web /home/user/repos/my-web",
      cron_restart: "0 8 * * 1-5",
      autorestart: false,
    },
    {
      name: "conciliation-my-admin",
      script: "npx",
      args: "tsx src/index.ts main develop my-group/my-admin /home/user/repos/my-admin",
      cron_restart: "0 8 * * 1-5",
      autorestart: false,
    },
  ],
};
```

```bash
pm2 start ecosystem.config.cjs
pm2 save
```

Comandos úteis do PM2:

```bash
pm2 logs conciliation-my-api   # ver logs
pm2 list                        # ver status de todos
pm2 restart conciliation-my-api # rodar manualmente
pm2 delete conciliation-my-api  # remover do PM2
```

## Como funciona

O script segue 3 caminhos possíveis:

### 1. Sem conflitos

```
fetch origin
  → cria branch conciliation/merge-prod-to-dev-{timestamp} a partir de DEV
  → merge PROD nela
  → sem conflitos
  → commit + push
  → cria MR no GitLab (DEV ← conciliation branch)
  → aprova o MR automaticamente
  → envia link do MR no Slack
  → exit 0
```

### 2. Apenas conflitos simples

Conflitos simples são: diferenças de formatação, imports reordenados, um lado vazio (adição pura), renomeação de variável.

```
fetch origin
  → cria branch conciliation/merge-prod-to-dev-{timestamp} a partir de DEV
  → merge PROD nela
  → conflitos detectados
  → parseia marcadores <<<<<<<, =======, >>>>>>>
  → classifica cada conflito (heurísticas + Claude Sonnet)
  → todos são simples
  → Claude resolve cada arquivo automaticamente
  → valida que não restaram marcadores de conflito
  → commit + push
  → cria MR no GitLab
  → aprova o MR automaticamente
  → envia link do MR no Slack
  → exit 0
```

### 3. Conflitos complexos (lógicas diferentes)

Conflitos complexos são: ambos os lados alteram a mesma lógica de formas incompatíveis, mudanças semânticas que exigem decisão humana.

```
fetch origin
  → cria branch conciliation/merge-prod-to-dev-{timestamp} a partir de DEV
  → merge PROD nela
  → conflitos detectados
  → parseia marcadores
  → classifica cada conflito
  → pelo menos 1 conflito complexo
  → roda git blame nas linhas conflitantes para identificar responsáveis
  → aborta o merge e deleta a branch
  → envia no Slack:
      - quais arquivos têm conflito
      - trecho do código de cada lado
      - nomes e emails de quem commitou
  → exit 1
```

## Parâmetros

| Argumento | Descrição |
|---|---|
| `PROD_BRANCH` | Branch de produção (ex: `main`, `master`) |
| `DEV_BRANCH` | Branch de desenvolvimento (ex: `develop`, `staging`) |
| `GITLAB_PROJECT` | Path do projeto no GitLab (ex: `my-group/my-api`) |
| `REPO_PATH` | Caminho local do repositório git clonado |

## Variáveis de ambiente (.env)

| Variável | Descrição |
|---|---|
| `GITLAB_URL` | URL da instância GitLab |
| `GITLAB_TOKEN` | Personal Access Token com scope `api` |
| `SLACK_WEBHOOK_URL` | Incoming Webhook do canal Slack |
| `ANTHROPIC_API_KEY` | Chave da API do Claude |

## Exit codes

| Código | Significado |
|---|---|
| `0` | Conciliação concluída com sucesso (MR criado) |
| `1` | Conflitos complexos encontrados ou erro durante execução |
