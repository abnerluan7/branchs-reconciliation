import { ConflictHunk } from "./types.js";

export function parseConflicts(
  filePath: string,
  content: string
): ConflictHunk[] {
  const hunks: ConflictHunk[] = [];
  const lines = content.split("\n");

  let inConflict = false;
  let inOurs = false;
  let oursLines: string[] = [];
  let theirsLines: string[] = [];
  let blockLines: string[] = [];
  let startLine = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (line.startsWith("<<<<<<<")) {
      inConflict = true;
      inOurs = true;
      oursLines = [];
      theirsLines = [];
      blockLines = [line];
      startLine = i + 1; // 1-based
    } else if (inConflict && line.startsWith("=======")) {
      inOurs = false;
      blockLines.push(line);
    } else if (inConflict && line.startsWith(">>>>>>>")) {
      blockLines.push(line);
      const endLine = i + 1; // 1-based

      hunks.push({
        filePath,
        startLine,
        endLine,
        oursContent: oursLines.join("\n"),
        theirsContent: theirsLines.join("\n"),
        fullConflictBlock: blockLines.join("\n"),
      });

      inConflict = false;
      inOurs = false;
    } else if (inConflict) {
      blockLines.push(line);
      if (inOurs) {
        oursLines.push(line);
      } else {
        theirsLines.push(line);
      }
    }
  }

  return hunks;
}

export function hasConflictMarkers(content: string): boolean {
  return /^<{7}\s+/m.test(content);
}
