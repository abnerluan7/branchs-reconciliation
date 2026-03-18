import Anthropic from "@anthropic-ai/sdk";
import { ClassifiedConflict, ResolvedFile } from "./types.js";

export async function resolveConflicts(
  conflicts: ClassifiedConflict[],
  fileContents: Map<string, string>,
  apiKey: string
): Promise<ResolvedFile[]> {
  // Agrupar conflitos por arquivo
  const conflictsByFile = new Map<string, ClassifiedConflict[]>();
  for (const conflict of conflicts) {
    const existing = conflictsByFile.get(conflict.hunk.filePath) || [];
    existing.push(conflict);
    conflictsByFile.set(conflict.hunk.filePath, existing);
  }

  const client = new Anthropic({ apiKey });
  const resolved: ResolvedFile[] = [];

  // Processar até 5 arquivos em paralelo
  const entries = Array.from(conflictsByFile.entries());
  const batchSize = 5;

  for (let i = 0; i < entries.length; i += batchSize) {
    const batch = entries.slice(i, i + batchSize);
    const promises = batch.map(([filePath]) =>
      resolveFileConflicts(client, filePath, fileContents.get(filePath) || "")
    );
    const results = await Promise.all(promises);
    resolved.push(...results);
  }

  return resolved;
}

async function resolveFileConflicts(
  client: Anthropic,
  filePath: string,
  fileContent: string
): Promise<ResolvedFile> {
  const response = await client.messages.create({
    model: "claude-haiku-4-5-20251001",
    max_tokens: 8192,
    system: `Você é um especialista em resolver conflitos de merge Git.

Regras:
1. Resolva TODOS os conflitos de merge marcados com <<<<<<<, =======, >>>>>>>
2. Preserve a funcionalidade de AMBOS os lados quando possível
3. Para imports: mantenha todos os imports de ambos os lados, sem duplicatas
4. Para formatação: siga o estilo mais moderno/consistente
5. Para adições: mantenha todas as adições de ambos os lados
6. NUNCA deixe marcadores de conflito no resultado
7. Retorne APENAS o conteúdo completo do arquivo resolvido, sem explicações
8. Não adicione nenhum comentário ou anotação ao código`,
    messages: [
      {
        role: "user",
        content: `Resolva os conflitos neste arquivo (${filePath}):\n\n${fileContent}`,
      },
    ],
  });

  let resolvedContent =
    response.content[0].type === "text" ? response.content[0].text : "";

  // Remover blocos de código markdown se a IA envolver em ```
  resolvedContent = resolvedContent.replace(
    /^```[\w]*\n([\s\S]*?)```$/gm,
    "$1"
  );

  // Validar que não restam marcadores de conflito
  if (/^<{7}\s+/m.test(resolvedContent)) {
    throw new Error(
      `Resolução do arquivo ${filePath} ainda contém marcadores de conflito`
    );
  }

  return { filePath, resolvedContent: resolvedContent.trim() + "\n" };
}
