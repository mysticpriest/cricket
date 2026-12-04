'use strict';
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('desktop',{action:(action,value)=>ipcRenderer.invoke('desktop:action',action,value),onState:fn=>ipcRenderer.on('desktop:state',(_event,state)=>fn(state))});
