// 我看我家 · 客户档案库（IndexedDB，全本机，不联网）
// 一个案例 = 客户名 + 户型图位图 + 全部标注与偏好。

const DB_NAME = "knowmyhouse";
const STORE = "cases";

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx(db, mode, fn) {
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const store = t.objectStore(STORE);
    const out = fn(store);
    t.oncomplete = () => resolve(out?.result ?? out);
    t.onerror = () => reject(t.error);
  });
}

export async function listCases() {
  const db = await openDB();
  const rows = await tx(db, "readonly", (s) => s.getAll());
  return rows
    .map(({ id, name, updatedAt, createdAt }) => ({ id, name, updatedAt, createdAt }))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function getCase(id) {
  const db = await openDB();
  return tx(db, "readonly", (s) => s.get(id));
}

export async function putCase(record) {
  const db = await openDB();
  return tx(db, "readwrite", (s) => s.put(record));
}

export async function deleteCase(id) {
  const db = await openDB();
  return tx(db, "readwrite", (s) => s.delete(id));
}
