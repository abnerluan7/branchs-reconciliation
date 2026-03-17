import Anthropic from "@anthropic-ai/sdk";
import { ConflictHunk, ClassifiedConflict } from "./types.js";

function isWhitespaceOnly(hunk: ConflictHunk): boolean {
  const normalize = (s: string) => s.replace(/\s+/g, " ").trim();
  return normalize(hunk.oursContent) === normalize(hunk.theirsContent);
}

function isOneEmpty(hunk: ConflictHunk): boolean {
  return (
    hunk.oursContent.trim() === "" || hunk.theirsContent.trim() === ""
  );
}

export async function classifyConflicts(
  hunks: ConflictHunk[],
  apiKey: string
): Promise<ClassifiedConflict[]> {
  const results: ClassifiedConflict[] = [];
  const needsAI: ConflictHunk[] = [];

  // Heurísticas rápidas primeiro
  for (const hunk of hunks) {
    if (isWhitespaceOnly(hunk)) {
      results.push({
        hunk,
        isSimple: true,
        reason: "Diferença apenas de whitespace/formatação",
      });
    } else if (isOneEmpty(hunk)) {
      results.push({
        hunk,
        isSimple: true,
        reason: "Um dos lados está vazio (adição ou remoção simples)",
      });
    } else {
      needsAI.push(hunk);
    }
  }

  if (needsAI.length === 0) return results;

  // Classificar restantes via Claude
  const aiResults = await classifyWithClaude(needsAI, apiKey);
  results.push(...aiResults);

  return results;
}

async function classifyWithClaude(
  hunks: ConflictHunk[],
  apiKey: string
): Promise<ClassifiedConflict[]> {
  const client = new Anthropic({ apiKey });

  const hunksDescription = hunks
    .map(
      (h, i) =>
        `--- Conflito ${i + 1} (${h.filePath}:${h.startLine}) ---\n` +
        `LADO A (dev):\n${h.oursContent}\n\n` +
        `LADO B (prod):\n${h.theirsContent}`
    )
    .join("\n\n");

  const response = await client.messages.create({
    model: "claude-sonnet-4-20250514",
    max_tokens: 2048,
    system: `Você é um especialista em análise de conflitos de merge Git.
Classifique cada conflito como "simple" ou "complex".

Um conflito é SIMPLE se:
- É apenas reordenação de imports
- É renomeação de variável
- É mudança de formatação/estilo
- Um lado é superset do outro (apenas adições)
- Mudanças não alteram a lógica do programa

Um conflito é COMPLEX se:
- Ambos os lados alteram a mesma lógica de formas diferentes
- Há mudanças semânticas incompatíveis
- Envolve lógica de negócio diferente

Responda APENAS com JSON válido, sem markdown:
[{"index": 0, "isSimple": true/false, "reason": "explicação curta"}]`,
    messages: [
      {
        role: "user",
        content: `Classifique estes conflitos:\n\n${hunksDescription}`,
      },
    ],
  });

  const text =
    response.content[0].type === "text" ? response.content[0].text : "";

  let parsed: { index: number; isSimple: boolean; reason: string }[];
  try {
    parsed = JSON.parse(text);
  } catch {
    // Fallback conservador: marcar tudo como complexo
    return hunks.map((hunk) => ({
      hunk,
      isSimple: false,
      reason: "Falha ao classificar via IA - tratando como complexo por segurança",
    }));
  }

  return parsed.map((p) => ({
    hunk: hunks[p.index],
    isSimple: p.isSimple,
    reason: p.reason,
  }));
}
