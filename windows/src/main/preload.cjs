const { contextBridge, ipcRenderer } = require('electron')

const SENDS = ['pet:ready', 'pet:solid', 'pet:down', 'pet:up', 'pet:petted', 'pet:hover', 'pet:menu', 'bubble:ready', 'bubble:measured', 'bubble:hold', 'bubble:tap', 'bubble:close', 'chat:send', 'chat:stop',
  'chat:retry', 'chat:dismiss', 'chat:answer', 'task:answer', 'task:stop', 'task:retry', 'task:dismiss', 'peek:take', 'peek:drop', 'file:choose', 'file:drop', 'file:refuse', 'chat:more', 'chat:open', 'diary:open', 'diary:folder', 'settings:open', 'festival:over', 'link:open', 'text:copy', 'guide:open', 'guide:over', 'guide:done',
  'crib:open', 'crib:pin', 'note:ready', 'note:measured', 'note:down', 'note:up', 'note:close', 'menu:ready', 'menu:measured', 'menu:placed', 'menu:pick', 'menu:close']
const CALLS = ['settings:get', 'settings:update', 'settings:save-character', 'settings:reset-character', 'settings:try', 'settings:key', 'settings:forget-key', 'settings:models', 'settings:me', 'settings:memory',
  'settings:add-figure', 'settings:open-figure', 'settings:remove-figure', 'settings:stop-caring', 'language', 'connect:look', 'connect:join', 'guide:pick',
  'abilities:get', 'abilities:try', 'abilities:keep', 'abilities:drop', 'abilities:change', 'abilities:remove', 'abilities:retry', 'skills:find', 'skills:teach', 'skills:folder', 'skills:body', 'skills:change', 'skills:remove', 'schedule:get', 'schedule:do', 'updates:get', 'updates:check', 'updates:install', 'usage:get']
const EVENTS = ['pet:art', 'pet:look', 'bubble:view', 'bubble:anchor', 'festival:play', 'settings:changed', 'schedule:changed', 'updates:changed', 'usage:changed', 'language', 'note:view', 'menu:show', 'menu:placed', 'menu:hide', 'pet:point', 'glass:image', 'glass:place']

/** 页面只能用这几个名字，碰不到系统 */
contextBridge.exposeInMainWorld('desk', {
  send: (name, value) => {
    if (!SENDS.includes(name)) throw new Error('没有这个功能')
    ipcRenderer.send(name, value)
  },
  call: (name, value) => (CALLS.includes(name) ? ipcRenderer.invoke(name, value) : Promise.reject(new Error('没有这个功能'))),
  on: (name, handler) => { if (EVENTS.includes(name)) ipcRenderer.on(name, (_event, value) => handler(value)) },
})
