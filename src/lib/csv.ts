/** Les fichiers du catalogue public de Rebrickable (https://rebrickable.com/downloads/) */
export type DumpName =
  | "sets"
  | "colors"
  | "parts"
  | "elements"
  | "inventories"
  | "inventory_minifigs"
  | "inventory_parts";

/** Ce qu'on cherche dans inventory_parts : évite au téléphone de tout parcourir */
export interface RowHint {
  inventories?: number[];
}

export function parseCsvLine(line: string): string[] {
  if (!line.includes('"')) return line.split(",");
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQuotes) {
      if (c === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else inQuotes = false;
      } else cur += c;
    } else if (c === '"') inQuotes = true;
    else if (c === ",") {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out;
}
