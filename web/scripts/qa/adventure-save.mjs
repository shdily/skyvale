// Read committed records, including the outdoor checkpoint, without creating or
// upgrading a database. A rendered reward badge alone is not proof of a save.
export async function committed() {
  if (!(await indexedDB.databases()).some(db => db.name === 'echo-isles')) return null;
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('echo-isles');
    open.onerror = () => reject(open.error);
    open.onupgradeneeded = () => open.transaction.abort();
    open.onsuccess = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains('saveSlots')) {
        db.close();
        reject(Error('Missing saveSlots store'));
        return;
      }
      const tx = db.transaction('saveSlots', 'readonly');
      const slot = tx.objectStore('saveSlots').get('main');
      tx.onabort = () => { db.close(); reject(tx.error); };
      tx.oncomplete = () => {
        db.close();
        const envelope = slot.result?.envelope;
        const payload = envelope?.payload;
        resolve(payload && {
          revision: envelope.revision, schema: envelope.schemaVersion,
          game: payload.game ?? {}, checkpoint: payload.checkpoint,
        });
      };
    };
  });
}
