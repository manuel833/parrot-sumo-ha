'use strict';
const {spawn}=require('node:child_process');
const net=require('node:net');
const path=require('node:path');
const WIFI_VERSION='0.2.1';
function runWifiCommand(host,{action='upgrade',python='/opt/sumo-python/bin/python',spawnProcess=spawn,onLog=()=>{},onProgress=()=>{},onVersion=()=>{}}={}){
  if(net.isIP(host)!==4)return Promise.reject(Error('Invalid Sumo IPv4 address'));
  if(!['upgrade','status'].includes(action))return Promise.reject(Error('Invalid Wi-Fi maintenance action'));
  return new Promise((resolve,reject)=>{
    const child=spawnProcess(python,['-u',path.join(__dirname,'wifi_installer.py'),action,host],{stdio:['ignore','pipe','pipe']});
    const timer=setTimeout(()=>{child.kill('SIGKILL');},240000);
    let output='',errorDetail='',pendingOut='',pendingErr='';
    const line=raw=>{
      const s=raw.trim();if(!s)return;
      const progress=/^SUMO_UPDATE_STEP=(\d+)\|(.*)$/.exec(s);
      if(progress){onProgress(Math.min(100,Number(progress[1])),progress[2]);return;}
      const version=/^SUMO_UPDATE_VERSION=(.+)$/.exec(s);
      if(version){onVersion(version[1]);return;}
      if(s.startsWith('Abbruch:'))errorDetail=s.slice(8).trim().slice(0,200);
      onLog(s);
    };
    const read=(data,isErr)=>{
      const chunk=data.toString();output=(output+chunk).slice(-8192);
      const lines=((isErr?pendingErr:pendingOut)+chunk).split(/\r?\n/);const tail=lines.pop();
      if(isErr)pendingErr=tail;else pendingOut=tail;
      lines.forEach(line);
    };
    child.stdout.on('data',d=>read(d,false));child.stderr.on('data',d=>read(d,true));
    child.once('error',e=>{clearTimeout(timer);reject(e);});
    child.once('close',(code,signal)=>{
      clearTimeout(timer);line(pendingOut);line(pendingErr);
      if(code===0)resolve(output);else reject(Error(errorDetail||'WLAN update failed ('+(signal||code)+')'));
    });
  });
}
function upgradeWifi(host,options={}){return runWifiCommand(host,{...options,action:'upgrade'});}
module.exports={upgradeWifi,runWifiCommand,WIFI_VERSION};
