// Remembers the chosen vault folder handle (local IndexedDB only) so the app can reopen it.
const open = () => new Promise<IDBDatabase>((res, rej) => {
  const r = indexedDB.open("notes-app", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("kv");
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
export async function saveHandle(h: FileSystemDirectoryHandle) {
  const db = await open();
  await new Promise<void>((res, rej) => { const t = db.transaction("kv", "readwrite"); t.objectStore("kv").put(h, "vault"); t.oncomplete = () => res(); t.onerror = () => rej(t.error); });
}
export async function loadHandle(): Promise<FileSystemDirectoryHandle | undefined> {
  const db = await open();
  return new Promise((res, rej) => { const r = db.transaction("kv").objectStore("kv").get("vault"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
}
