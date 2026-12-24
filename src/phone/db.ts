/** Ce que le téléphone garde de volumineux : pages des livrets, images des pièces, catalogue mis à jour */
let open: Promise<IDBDatabase> | null = null;
function db() {
  return (open ??= new Promise((resolve, reject) => {
    const r = indexedDB.open("brickvault", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("files");
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => {
      open = null;
      reject(r.error);
    };
  }));
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction("files", mode);
    const r = fn(t.objectStore("files"));
    t.oncomplete = () => resolve(r?.result as T);
    t.onerror = t.onabort = () => reject(t.error ?? new Error("Stockage du téléphone plein ou indisponible."));
  });
}

export const get = <T>(key: string) => run<T | undefined>("readonly", (s) => s.get(key));
export const put = (key: string, value: unknown) => run("readwrite", (s) => s.put(value, key)).then(() => undefined);
export const del = (key: string) => run("readwrite", (s) => s.delete(key)).then(() => undefined);
/** Tout ce qui commence par ce préfixe */
export const delAll = (prefix: string) => run("readwrite", (s) => void s.delete(IDBKeyRange.bound(prefix, `${prefix}\uffff`))).then(() => undefined);
