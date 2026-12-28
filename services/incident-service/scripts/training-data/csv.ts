/** Parses CSV with a header row; quoted fields may hold commas, quotes ("") and line breaks. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [[]];
  // Each match is one field and the separator after it.
  for (const [, quoted, plain, end] of text
    .replace(/^\uFEFF/, "")
    .trimEnd()
    .matchAll(/(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r?\n|$)/g)) {
    rows[rows.length - 1].push(quoted !== undefined ? quoted.replace(/""/g, '"') : plain);
    if (end === "") break;
    if (end !== ",") rows.push([]);
  }
  const [header, ...lines] = rows;
  return lines.map((line, i) => {
    if (line.length !== header.length) {
      throw new Error(`line ${i + 2}: ${line.length} fields, expected ${header.length}`);
    }
    return Object.fromEntries(header.map((name, c) => [name, line[c]]));
  });
}
