// The embedded and full-page views share one storage implementation.
// Only encrypted records cross this boundary. Opening a view never migrates data.
export const errors = new Set(["QuotaExceededError", "Conflict", "Blocked"]);
function openDB(name) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("vault");
    request.onsuccess = () => {
      request.result.onversionchange = () => request.result.close();
      resolve(request.result);
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject({ name: "Blocked" });
  });
}
// Every patch, media change or full restore commits with its metadata.
// A second tab with an older snapshot may never overwrite a newer one.
// Some WebKit storage modes reject Blob values in IndexedDB. Convert
// ciphertext before opening the transaction so it cannot auto-commit early.
async function transaction(database, command, arg) {
  if (command === "save" || command === "restore") {
    // The full-page caller keeps its Blob for backup and retry.
    arg = {
      ...arg,
      head: { ...arg.head, body: await arg.head.body.arrayBuffer() },
      files: arg.files?.map(([id, file]) => [id, file]),
    };
    for (const entry of arg.files || []) {
      const file = entry[1],
        chunks = [];
      for (let start = 0; start < file.size; start += 4194304) {
        chunks.push(await file.slice(start, start + 4194304).arrayBuffer());
      }
      entry[1] = chunks;
    }
  }
  return new Promise((resolve, reject) => {
    const writing = ["save", "erase", "restore"].includes(command);
    const tx = database.transaction("vault", writing ? "readwrite" : "readonly");
    const store = tx.objectStore("vault");
    let result,
      conflict = false;
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(conflict ? { name: "Conflict" } : tx.error);
    const read = store.get("head");
    read.onsuccess = () => {
      const head = read.result || null;
      if (head) head.body = new Blob([head.body]);
      if (command === "head") {
        result = head;
        return;
      }
      if ((head?.rev ?? null) !== arg.rev) {
        conflict = true;
        tx.abort();
        return;
      }
      if (command === "get") {
        const get = store.get("file:" + arg.id);
        get.onsuccess = () => {
          result = get.result && new Blob(get.result);
        };
      } else if (command === "all") {
        result = [];
        const all = store.openCursor();
        all.onsuccess = () => {
          const cursor = all.result;
          if (!cursor) return;
          if (cursor.key.startsWith("file:")) result.push([cursor.key.slice(5), new Blob(cursor.value)]);
          cursor.continue();
        };
      } else if (writing) {
        if (command !== "save") store.clear();
        if (command === "erase") return;
        store.put(arg.head, "head");
        for (const [id, blob] of arg.files || []) store.put(blob, "file:" + id);
        for (const id of arg.removed || []) store.delete("file:" + id);
      }
    };
  });
}
export function openStore(uid) {
  let db;
  function connect() {
    if (!db) db = openDB("journey-private-v1-" + uid);
    return db;
  }
  // Bound only the initial read. A write must never be retried on a timeout.
  async function loadHead() {
    const connection = connect();
    let timer;
    try {
      return await Promise.race([
        connection.then((database) => transaction(database, "head")),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject({ name: "Blocked" }), 5000);
        }),
      ]);
    } catch (err) {
      if (db === connection) {
        db = null;
        connection.then((conn) => conn.close()).catch(() => {});
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  async function request(command, arg) {
    if (command === "space") {
      const estimate = await navigator.storage?.estimate?.();
      return estimate && Number.isFinite(estimate.quota - estimate.usage)
        ? Math.max(0, estimate.quota - estimate.usage)
        : null;
    }
    if (command === "persist") {
      return (await navigator.storage?.persist?.()) || false;
    }
    if (!uid) throw new Error();
    if (command === "head") return loadHead();
    if (!["save", "erase", "restore", "get", "all"].includes(command)) throw new Error();
    return transaction(await connect(), command, arg);
  }
  return { request, close: () => db?.then((conn) => conn.close()).catch(() => {}) };
}
