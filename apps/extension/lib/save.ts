import { browser } from "wxt/browser";
import { type Task } from "../../../packages/core/pilot.ts";

export async function sessionKey() {
  const window = await browser.windows.getCurrent();
  return "pilot-draft:" + window.id;
}

export async function readDraft(key: string): Promise<Task | null> {
  return ((await browser.storage.session.get(key))[key] as Task | undefined) ?? null;
}

export async function writeDraft(key: string, task: Task | null) {
  if (task) await browser.storage.session.set({ [key]: task });
  else await browser.storage.session.remove(key);
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("freetier-pilot", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("projects", { keyPath: "id" });
    open.onerror = () => reject(open.error);
    open.onsuccess = () => resolve(open.result);
  });
}

async function transact<T>(mode: IDBTransactionMode, operation: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const database = await openDatabase();
  try {
    return await new Promise((resolve, reject) => {
      const transaction = database.transaction("projects", mode);
      const request = operation(transaction.objectStore("projects"));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = () => reject(transaction.error ?? request.error);
      transaction.onerror = () => reject(transaction.error ?? request.error);
    });
  } finally {
    database.close();
  }
}

export const savedProjects = () => transact<Task[]>("readonly", (store) => store.getAll());
export const saveProject = (task: Task) => transact("readwrite", (store) => store.put(task));
export const deleteProject = (id: string) => transact("readwrite", (store) => store.delete(id));
