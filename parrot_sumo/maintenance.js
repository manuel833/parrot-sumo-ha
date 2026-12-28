'use strict';
const {spawn}=require('node:child_process');
const net=require('node:net');
const path=require('node:path');
function upgradeWifi(host,{python='/opt/sumo-python/bin/python',spawnProcess=spawn,onLog=()=>{}}={}){
  if(net.isIP(host)!==4)return Promise.reject(Error('Invalid Sumo IPv4 address'));
  return new Promise((resolve,reject)=>{
    const child=spawnProcess(python,['-u',path.join(__dirname,'wifi_installer.py'),'upgrade',host],{stdio:['ignore','pipe','pipe']});
    const timer=setTimeout(()=>{child.kill('SIGKILL');},240000);
    let output='';
    const read=data=>{
      output=(output+data.toString()).slice(-8192);
      onLog(data.toString().trim());
    };
    child.stdout.on('data',read);child.stderr.on('data',read);
    child.once('error',e=>{clearTimeout(timer);reject(e);});
    child.once('close',(code,signal)=>{clearTimeout(timer);if(code===0)resolve(output);else reject(Error('WLAN update failed ('+(signal||code)+')'));});
  });
}
module.exports={upgradeWifi};
