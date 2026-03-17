import "dotenv/config";
import { Config } from "./types.js";

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Variável de ambiente obrigatória não definida: ${name}`);
  }
  return value;
}

function printUsage(): never {
  console.error(
    `Uso: npx tsx src/index.ts <PROD_BRANCH> <DEV_BRANCH> <GITLAB_PROJECT> <REPO_PATH>\n` +
      `\n` +
      `Argumentos:\n` +
      `  PROD_BRANCH      Branch de produção (ex: main)\n` +
      `  DEV_BRANCH       Branch de desenvolvimento (ex: develop)\n` +
      `  GITLAB_PROJECT    Path ou ID do projeto no GitLab (ex: my-group/my-api)\n` +
      `  REPO_PATH         Caminho local do repositório git\n` +
      `\n` +
      `Variáveis de ambiente (via .env):\n` +
      `  GITLAB_URL          URL do GitLab\n` +
      `  GITLAB_TOKEN        Personal Access Token\n` +
      `  SLACK_WEBHOOK_URL   Webhook do Slack\n` +
      `  ANTHROPIC_API_KEY   Chave da API Claude\n` +
      `\n` +
      `Exemplo:\n` +
      `  npx tsx src/index.ts main develop my-group/my-api /home/user/repos/my-api\n` +
      `  npx tsx src/index.ts master staging my-group/my-web /home/user/repos/my-web`
  );
  process.exit(1);
}

export function loadConfig(): Config {
  const [prodBranch, devBranch, gitlabProject, repoPath] = process.argv.slice(2);

  if (!prodBranch || !devBranch || !gitlabProject || !repoPath) {
    printUsage();
  }

  return {
    prodBranch,
    devBranch,
    gitlabUrl: requireEnv("GITLAB_URL"),
    gitlabToken: requireEnv("GITLAB_TOKEN"),
    gitlabProject,
    repoPath,
    slackWebhookUrl: requireEnv("SLACK_WEBHOOK_URL"),
    anthropicApiKey: requireEnv("ANTHROPIC_API_KEY"),
  };
}
