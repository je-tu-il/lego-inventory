// @ts-check
/**
 * inventory_parts fait plus d'un million de lignes. Il est découpé en 256 petits morceaux selon le
 * numéro d'inventaire : ouvrir un set n'en lit qu'un ou deux.
 */
export const SHARDS = 256;
export const shardOf = (/** @type {number} */ inventory) => inventory % SHARDS;
export const shardName = (/** @type {number} */ n) => `parts-${String(n).padStart(3, "0")}`;

/** Reçoit le texte du fichier petit à petit et le répartit ligne par ligne */
export function createSplitter() {
  /** @type {string[][]} */
  const out = Array.from({ length: SHARDS }, () => []);
  let rest = "";
  let first = true;
  const add = (/** @type {string} */ line) => {
    if (first) first = false;
    else if (line) out[shardOf(parseInt(line))].push(line.endsWith("\r") ? line.slice(0, -1) : line);
  };
  return {
    push(/** @type {string} */ chunk) {
      const lines = (rest + chunk).split("\n");
      rest = lines.pop() ?? "";
      lines.forEach(add);
    },
    end() {
      if (rest) add(rest);
      return out.map((lines) => `inventory_id,part_num,color_id,quantity,is_spare,img_url\n${lines.join("\n")}`);
    },
  };
}
