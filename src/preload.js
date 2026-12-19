const { contextBridge, ipcRenderer } = require('electron');

const INVOKE = new Set(['search', 'recent', 'listDir', 'status', 'open', 'reveal', 'cfg:get', 'cfg:set', 'key:set', 'rescan',
  'org:list', 'org:run', 'org:apply', 'org:reject', 'org:undo', 'chat:reset', 'chat:send', 'radial:hide', 'main:show', 'map:get', 'file:info', 'clean:scan', 'clean:run', 'upd:get', 'upd:check', 'upd:apply', 'upd:page']);
const ON = new Set(['index:status', 'index:changed', 'organizer:changed', 'nav', 'chat:event', 'radial:show', 'radial:hidden', 'test', 'update:status']);

contextBridge.exposeInMainWorld('api', {
  invoke: (ch, ...args) => { if (!INVOKE.has(ch)) throw new Error('izin yok: ' + ch); return ipcRenderer.invoke(ch, ...args); },
  on: (ch, cb) => { if (!ON.has(ch)) throw new Error('izin yok: ' + ch); ipcRenderer.on(ch, (e, data) => cb(data)); },
});
