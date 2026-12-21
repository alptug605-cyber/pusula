const { contextBridge, ipcRenderer } = require('electron');

const INVOKE = new Set(['search', 'find', 'recent', 'listDir', 'status', 'home:get', 'open', 'reveal', 'copy:file', 'copy:path', 'dialog:folder',
  'cfg:get', 'cfg:set', 'key:set', 'rescan', 'org:list', 'org:run', 'org:apply', 'org:reject', 'org:undo', 'org:setDest',
  'chat:reset', 'chat:send', 'radial:hide', 'main:show', 'map:get', 'file:info', 'file:preview', 'clean:scan', 'clean:run',
  'cap:start', 'cap:ready', 'cap:pick', 'cap:cancel', 'cap:hover', 'cap:close', 'cap:edit', 'cap:reveal', 'cap:editData', 'cap:dirty', 'cap:save', 'cap:saveAs', 'cap:folder',
  'upd:get', 'upd:check', 'upd:apply', 'upd:page']);
const ON = new Set(['index:status', 'index:changed', 'organizer:changed', 'nav', 'chat:event', 'radial:show', 'radial:hidden', 'test', 'update:status', 'cap:init', 'cap:windows', 'cap:card', 'cap:saveNow', 'drives:changed']);

contextBridge.exposeInMainWorld('api', {
  invoke: (ch, ...args) => { if (!INVOKE.has(ch)) throw new Error('izin yok: ' + ch); return ipcRenderer.invoke(ch, ...args); },
  on: (ch, cb) => { if (!ON.has(ch)) throw new Error('izin yok: ' + ch); ipcRenderer.on(ch, (e, data) => cb(data)); },
  drag: (paths) => ipcRenderer.send('drag', paths), // sürükle-bırak başlat
});
