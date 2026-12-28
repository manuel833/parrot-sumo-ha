'use strict';
const fs=require('node:fs');
const http=require('node:http');
const net=require('node:net');
const path=require('node:path');
const {inspectDrive}=require('./control');
const {LatestFramePublisher}=require('./video');
const {runWifiCommand,WIFI_VERSION}=require('./maintenance');
const mqtt=require('mqtt');
const {Sumo,retryDelay}=require('./transport');
const VERSION='0.2.3', ID='parrot_sumo', BASE='parrot_sumo';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const cfg={sumo_ip:'192.168.2.1',enable_drive:false,enable_jump:false,enable_tricks:false,enable_maintenance:false,camera_enabled:false,mjpeg_port:0,drive_ms:450,mqtt_host:'',mqtt_port:1883,mqtt_tls:false,mqtt_user:'',mqtt_password:'',...JSON.parse(fs.readFileSync(process.env.SUMO_CONFIG||'/data/options.json','utf8'))};
if(net.isIP(cfg.sumo_ip)!==4)throw Error('sumo_ip muss eine IPv4-Adresse sein');
if(!Number.isInteger(cfg.drive_ms)||cfg.drive_ms<100||cfg.drive_ms>700)throw Error('drive_ms: 100–700');
if(!Number.isInteger(cfg.mjpeg_port)||cfg.mjpeg_port<0||cfg.mjpeg_port>65535)throw Error('mjepg_port ungültig');
let mqttClient, exiting=false, online=false, speed=20, battery=null, posture=null, alert=null, lastFrame=0, jpeg=null;
const framePublisher=new LatestFramePublisher(125);
let driveStatus='idle',driveSent=0,driveRejected=0,driveDiagAt=0,driveBarrier=0;
let maintaining=false, maintenanceStatus='idle', installedWifi='unverified', maintenanceProgress=0, maintenanceMessage='Noch nicht geprüft';
const streams=new Set(), retained=new Map();
const postures={posture_standing:[0,'Aufrichten / Balance','mdi:human-handsup'],posture_jumper:[1,'Sprungposition','mdi:arrow-up-bold-box'],posture_kicker:[2,'Kicker-Position','mdi:soccer']};
const tricks={trick_spin:[1,'Drehung','mdi:rotate-right'],trick_tap:[2,'Klopfen','mdi:gesture-tap'],trick_slow_shake:[3,'Wackeln','mdi:vibrate'],trick_metronome:[4,'Metronom','mdi:metronome'],trick_ondulation:[5,'Welle','mdi:wave'],trick_spin_jump:[6,'Dreh-Sprung','mdi:rotate-orbit'],trick_spin_posture:[7,'Drehung & Position','mdi:rotate-3d-variant'],trick_spiral:[8,'Spirale','mdi:spiral'],trick_slalom:[9,'Slalom','mdi:sine-wave']};
function tricksAllowed(){return online&&!maintaining&&cfg.enable_drive&&cfg.enable_tricks&&battery!==null&&battery>=30&&alert!==1&&alert!==2;}
function jumpsAllowed(){return tricksAllowed()&&cfg.enable_jump&&posture===1;}
const robot=new Sumo(cfg.sumo_ip,{camera:cfg.camera_enabled});
function pub(path,value,retain=true){
  if(!mqttClient?.connected)return;
  const payload=Buffer.isBuffer(value)?value:String(value);
  if(retain && retained.get(path)===payload)return;
  if(retain)retained.set(path,payload);
  mqttClient.publish(BASE+'/'+path,payload,{qos:retain?1:0,retain});
}
function available(){
  pub('bridge','online');pub('robot',online?'online':'offline');
  pub('maintenance',online&&cfg.enable_maintenance&&!maintaining?'online':'offline');
  pub('maintenance_update',cfg.enable_maintenance&&(online||maintaining)?'online':'offline');
  pub('drive',online&&!maintaining&&cfg.enable_drive?'online':'offline');
  pub('jump',online&&!maintaining&&cfg.enable_drive&&cfg.enable_jump&&posture===1&&battery!==null&&battery>=30&&alert!==1&&alert!==2?'online':'offline');
  pub('tricks',tricksAllowed()?'online':'offline');
  pub('trick_jump',jumpsAllowed()?'online':'offline');
  pub('camera_status',online&&robot.camera&&Date.now()-lastFrame<5000?'online':'offline');
}
function reportDrive(status,result,reason){
  const now=Date.now();
  if(driveStatus===status&&now-driveDiagAt<500)return;
  const changed=driveStatus!==status;driveStatus=status;driveDiagAt=now;
  pub('drive_status',status);
  pub('drive_detail',JSON.stringify({reason:reason||null,accepted:driveSent,rejected:driveRejected,client_ms:result?.clientTime??null,server_ms:result?.receivedAt??now}));
  if(status==='rejected'&&changed)console.warn('Joystick verworfen:',reason);
  else if(status==='active'&&changed)console.log('Joystick bestätigt:',result.axes.speed,result.axes.turn);
}
function publishMaintenance(){
  pub('wifi_update_status',maintenanceStatus);
  pub('wifi_update_detail',JSON.stringify({message:maintenanceMessage,progress:maintenanceProgress,installed_version:installedWifi,latest_version:WIFI_VERSION,enabled:cfg.enable_maintenance}));
  pub('wifi_update_version',JSON.stringify({installed_version:installedWifi,latest_version:WIFI_VERSION,title:'Sumo Wi-Fi startup scripts',release_url:'https://github.com/manuel833/parrot-sumo-ha/blob/main/docs/WIFI_SETUP.md',release_summary:'Verified script-only upgrade; saved credentials unchanged. Manual reboot after successful installation.',update_percentage:maintaining&&maintenanceStatus==='running'?maintenanceProgress:null}));
}
const dev={identifiers:[ID],name:'Parrot Sumo',manufacturer:'Parrot',model:'Jumping Sumo',sw_version:VERSION};
function discover(){
  retained.clear();
  const av=(...paths)=>paths.map(path=>({topic:BASE+'/'+path,payload_available:'online',payload_not_available:'offline'}));
  function entity(domain,id,name,extra,paths=['bridge','robot']){
    const unique_id=ID+'_'+id;
    const payload={name,unique_id,default_entity_id:domain+'.'+unique_id,device:dev,availability:av(...paths),availability_mode:'all',...extra};
    mqttClient.publish('homeassistant/'+domain+'/'+unique_id+'/config',JSON.stringify(payload),{retain:true,qos:1});
  }
  entity('binary_sensor','online','Verbindung',{device_class:'connectivity',state_topic:BASE+'/online',payload_on:'ON',payload_off:'OFF',entity_category:'diagnostic'},['bridge']);
  entity('sensor','battery','Akku',{device_class:'battery',unit_of_measurement:'%',state_class:'measurement',state_topic:BASE+'/battery'});
  entity('sensor','posture','Position',{state_topic:BASE+'/posture',icon:'mdi:robot'});
  entity('number','speed','Geschwindigkeit',{command_topic:BASE+'/cmd/speed',state_topic:BASE+'/speed',min:10,max:40,step:5,mode:'slider',unit_of_measurement:'%',icon:'mdi:speedometer'},['bridge','drive']);
  entity('text','joystick','Joystick command',{command_topic:BASE+'/cmd/joystick',min:17,max:22,pattern:'^-?[0-9]{1,2},-?[0-9]{1,2},[0-9]{13}$',retain:false,qos:0,optimistic:false,state_topic:BASE+'/joystick_state',icon:'mdi:gamepad-variant'},['bridge','drive']);
  entity('sensor','drive_status','Fahrsteuerung Status',{state_topic:BASE+'/drive_status',json_attributes_topic:BASE+'/drive_detail',entity_category:'diagnostic',icon:'mdi:gamepad-variant'},['bridge']);
  pub('drive_status',driveStatus);
  entity('button','wifi_update','WLAN-Startskript aktualisieren',{command_topic:BASE+'/cmd/wifi_update',payload_press:'PRESS',entity_category:'config',icon:'mdi:update'},['bridge','maintenance']);
  entity('button','wifi_check','WLAN-Update prüfen',{command_topic:BASE+'/cmd/wifi_check',payload_press:'PRESS',entity_category:'diagnostic',icon:'mdi:magnify'},['bridge','maintenance']);
  entity('update','wifi_scripts','WLAN-Startskripte',{state_topic:BASE+'/wifi_update_version',command_topic:BASE+'/cmd/wifi_install',payload_install:'INSTALL',device_class:'firmware',entity_category:'config',retain:false,qos:0},['bridge','maintenance_update']);
  entity('sensor','wifi_update_status','WLAN-Update Status',{state_topic:BASE+'/wifi_update_status',json_attributes_topic:BASE+'/wifi_update_detail',entity_category:'diagnostic',icon:'mdi:update'},['bridge']);
  publishMaintenance();pub('joystick_state','0,0,0000000000000');
  entity('camera','camera','Kamera',{topic:BASE+'/jpeg'},['bridge','camera_status']);
  for(const [id,name,icon,paths] of [
    ['forward','Vorwärts','mdi:arrow-up-bold',['bridge','drive']],
    ['backward','Rückwärts','mdi:arrow-down-bold',['bridge','drive']],
    ['left','Links','mdi:arrow-left-bold',['bridge','drive']],
    ['right','Rechts','mdi:arrow-right-bold',['bridge','drive']],
    ['stop','STOP','mdi:stop-circle',['bridge','robot']],
    ['jump_high','Hoch springen','mdi:arrow-up-bold-box',['bridge','jump']],
    ['jump_long','Weit springen','mdi:arrow-right-bold-box',['bridge','jump']]
  ])entity('button',id,name,{command_topic:BASE+'/cmd/'+id,payload_press:'PRESS',icon},paths);
  for(const [id,[,name,icon]] of Object.entries({...postures,...tricks})){
    entity('button',id,name,{command_topic:BASE+'/cmd/'+id,payload_press:'PRESS',icon},['bridge',id==='trick_spin_jump'?'trick_jump':'tricks']);
  }
  pub('online',online?'ON':'OFF');pub('speed',speed);pub('battery',battery??'None');pub('posture',['Stehend','Jumper','Kicker','Blockiert'][posture]||'Unbekannt');available();
}
robot.on('fault',e=>console.error('UDP:',e.message));
robot.on('battery',n=>{battery=n;pub('battery',n);available();});
robot.on('posture',n=>{posture=n;pub('posture',['Stehend','Jumper','Kicker','Blockiert'][n]||'Unbekannt');available();});
robot.on('alert',n=>{if(alert!==n)console.log('Sumo Warnstatus:',n);alert=n;if(n===1||n===2)robot.cancel();available();});
robot.on('videoState',state=>console.log('Kamera ARSDK Status:',state));
robot.on('jpeg',frame=>{
  if(!lastFrame)console.log('Erstes JPEG empfangen:',frame.length,'Bytes');
  jpeg=frame;lastFrame=Date.now();
  framePublisher.offer(frame,{now:lastFrame,ready:!!mqttClient?.connected,buffered:mqttClient?.stream?.writableLength||0,send:(picture,done)=>mqttClient.publish(BASE+'/jpeg',picture,{qos:0,retain:false},done)});
  for(const res of streams){
    if(res.writableNeedDrain||res.writableLength>64*1024)continue;
    res.write(Buffer.concat([Buffer.from('--sumoframe\r\nContent-Type: image/jpeg\r\nContent-Length: '+frame.length+'\r\n\r\n'),frame,Buffer.from('\r\n')]));
  }
});
function command(topic,buf,packet){
  if(topic==='homeassistant/status'){if(buf.toString()==='online')discover();return;}
  if(packet.retain)return; // A previous retained vehicle command must never execute.
  const key=topic.slice((BASE+'/cmd/').length);
  if(!topic.startsWith(BASE+'/cmd/'))return;
  const val=buf.toString();
  if(key==='stop'&&val==='PRESS'){driveBarrier=Date.now();robot.cancel();reportDrive('idle',null,'stop');return;}
  if((key==='wifi_update'&&val==='PRESS')||(key==='wifi_install'&&val==='INSTALL')){void startMaintenance('upgrade');return;}
  if(key==='wifi_check'&&val==='PRESS'){void startMaintenance('status');return;}
  if(key==='joystick'){
    const result=inspectDrive(val),axes=result.axes;
    const blocked=maintaining?'maintenance':!robot.alive()||!online?'offline':!cfg.enable_drive?'disabled':alert===1||alert===2?'battery_warning':null;
    const reason=blocked||result.reason||((axes.speed||axes.turn)&&result.clientTime<=driveBarrier?'before_stop':null);
    if(reason){driveRejected++;reportDrive('rejected',result,reason);return;}
    if(axes.speed===0&&axes.turn===0){robot.stop();driveBarrier=Date.now();}
    else if(!robot.drive(Math.max(-speed,Math.min(speed,axes.speed)),Math.max(-speed,Math.min(speed,axes.turn)),cfg.drive_ms)){
      driveRejected++;reportDrive('rejected',result,'offline');return;
    }
    driveSent++;if(Date.now()-driveDiagAt>=500||driveStatus!==(axes.speed||axes.turn?'active':'idle'))pub('joystick_state',val,false);reportDrive(axes.speed||axes.turn?'active':'idle',result);return;
  }
  if(maintaining)return;
  if(!robot.alive()||!online||!cfg.enable_drive)return;
  if(key==='speed'){const n=Number(val);if(Number.isFinite(n)&&n>=10&&n<=40){speed=Math.round(n);pub('speed',speed);}return;}
  if(alert===1||alert===2)return;
  if(val!=='PRESS')return;
  const directions={forward:[speed,0],backward:[-speed,0],left:[0,-speed],right:[0,speed]};
  if(Object.hasOwn(directions,key)){
    if(robot.deadline<Date.now()||robot.speed!==directions[key][0]||robot.turn!==directions[key][1])console.log('Fahrbefehl:',key,speed+'%',cfg.drive_ms+'ms');
    robot.drive(...directions[key],cfg.drive_ms);
  }
  else if(Object.hasOwn(postures,key)&&tricksAllowed()){
    if(robot.posture(postures[key][0]))console.log('Position:',key);
  }
  else if(Object.hasOwn(tricks,key)&&tricksAllowed()&&(key!=='trick_spin_jump'||jumpsAllowed())){
    if(robot.animation(tricks[key][0]))console.log('Trick:',key);
  }
  else if(cfg.enable_jump&&posture===1&&battery!==null&&battery>=30&&(key==='jump_high'||key==='jump_long')){
    robot.jump(key==='jump_high');
  }
}
async function startMaintenance(action){
  if(maintaining||!cfg.enable_maintenance||!online||!robot.alive())return;
  maintaining=true;maintenanceStatus=action==='upgrade'?'running':'checking';maintenanceProgress=0;
  maintenanceMessage=action==='upgrade'?'Bereite Sumo vor…':'Prüfe installierte Skripte…';
  publishMaintenance();available();robot.cancel();
  let firstVersion=null;
  try{
    await sleep(250);robot.close();
    console.log('WLAN-Wartung:',action);
    await runWifiCommand(cfg.sumo_ip,{action,onLog:line=>console.log('WLAN-Wartung:',line),
      onProgress:(percent,label)=>{maintenanceProgress=percent;maintenanceMessage=label;publishMaintenance();},
      onVersion:version=>{if(firstVersion===null)firstVersion=version;installedWifi=version;publishMaintenance();}});
    if(action==='upgrade'&&installedWifi!==WIFI_VERSION)throw Error('Keine bestätigte Zielversion.');
    maintenanceStatus=installedWifi===WIFI_VERSION?(action==='upgrade'&&firstVersion!==WIFI_VERSION?'success':'current'):'available';
    maintenanceProgress=100;
    maintenanceMessage=maintenanceStatus==='success'?'Update verifiziert. Sumo manuell neu starten.':maintenanceStatus==='current'?'WLAN-Startskripte sind bereits aktuell.':'Skripte geprüft. Update verfügbar.';
  }catch(e){maintenanceStatus='failed';maintenanceMessage=e.message;console.error('WLAN-Wartung:',e.message);}
  finally{maintaining=false;publishMaintenance();available();}
}
function installCard(){
  // Only install this app's own static resource; do not edit HA storage/configuration.
  const root='/ha_config';
  if(!fs.existsSync(root))return;
  try{
    const dir=path.join(root,'www','parrot-sumo');fs.mkdirSync(dir,{recursive:true});
    const dest=path.join(dir,'controller.js'),pending=dest+'.new';
    fs.copyFileSync(path.join(__dirname,'controller.js'),pending);fs.renameSync(pending,dest);
    console.log('Controller resource: /local/parrot-sumo/controller.js');
  }catch(e){console.warn('Controller resource could not be installed:',e.message);}
}
async function mqttConfig(){
  if(cfg.mqtt_host)return {protocol:cfg.mqtt_tls?'mqtts':'mqtt',host:cfg.mqtt_host,port:cfg.mqtt_port,username:cfg.mqtt_user,password:cfg.mqtt_password};
  const token=process.env.SUPERVISOR_TOKEN;
  if(!token)throw Error('Kein Supervisor-Token: MQTT-Host manuell konfigurieren.');
  const response=await fetch('http://supervisor/services/mqtt',{headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw Error('Supervisor MQTT service HTTP '+response.status);
  const {data}=await response.json();
  if(!data?.host)throw Error('MQTT-Dienst nicht gefunden. Mosquitto starten oder MQTT-Host manuell angeben.');
  return {protocol:data.ssl?'mqtts':'mqtt',host:data.host,port:data.port||1883,username:data.username,password:data.password};
}
async function main(){
  installCard();
  let options;
  while(!exiting&&!options){try{options=await mqttConfig();}catch(e){console.error(e.message);await sleep(5000);}}
  if(exiting)return;
  mqttClient=mqtt.connect({protocol:'mqtt',...options,clientId:'ha_parrot_sumo_bridge',clean:true,reconnectPeriod:3000,keepalive:15,queueQoSZero:false,will:{topic:BASE+'/bridge',payload:'offline',qos:1,retain:true}});
  mqttClient.on('connect',()=>{
    console.log('MQTT verbunden:',options.host);robot.stop();
    mqttClient.subscribe([BASE+'/cmd/+','homeassistant/status'],{qos:0});discover();
  });
  mqttClient.on('message',command);
  mqttClient.on('offline',()=>{driveBarrier=Date.now();robot.cancel();framePublisher.reset();});
  mqttClient.on('close',()=>{driveBarrier=Date.now();robot.cancel();framePublisher.reset();});
  mqttClient.on('error',e=>console.error('MQTT:',e.message));
  if(cfg.camera_enabled&&cfg.mjpeg_port>0){
    const server=http.createServer((req,res)=>{
      if(req.url==='/snapshot.jpg'&&jpeg&&Date.now()-lastFrame<5000){res.writeHead(200,{'Content-Type':'image/jpeg','Cache-Control':'no-store'});return res.end(jpeg);}
      if(req.url!=='/stream.mjpg'){res.writeHead(404);return res.end();}
      if(streams.size>=4){res.writeHead(503);return res.end();}
      res.writeHead(200,{'Content-Type':'multipart/x-mixed-replace; boundary=sumoframe','Cache-Control':'no-store'});
      streams.add(res);res.on('close',()=>streams.delete(res));res.on('error',()=>streams.delete(res));
    });
    server.on('error',e=>console.error('MJPEG:',e.message));server.listen(cfg.mjpeg_port,'0.0.0.0',()=>console.log('MJPEG auf HA-IP:'+cfg.mjpeg_port+'/stream.mjpg (nur LAN; ohne Authentifizierung)'));
  }
  let lastRetryLog=0,cameraFailedStarts=0;
  while(!exiting){
    if(maintaining){await sleep(250);continue;}
    const attemptStarted=Date.now();
    let failureReason='Verbindung unterbrochen',sessionStarted=0;
    try{
      battery=null;posture=null;alert=null;lastFrame=0;jpeg=null;pub('battery','None');pub('posture','Unbekannt');
      await robot.connect();
      const until=Date.now()+10000;
      while(!exiting&&!robot.alive()&&Date.now()<until)await sleep(250);
      if(!robot.alive())throw Error('Keine ARSDK UDP-Telemetrie; Port 43210 prüfen.');
      online=true;lastRetryLog=0;sessionStarted=Date.now();
      console.log('Sumo ARSDK verbunden, UDP-Port',robot.c2dPort);
      pub('online','ON');available();
      if(robot.camera){
        console.log('Kamera einmal aktivieren, ARStream ACK-Intervall:',robot.videoAckInterval);
        robot.videoEnable();
      }
      let refresh=0, cameraDiagnostic=false;
      while(!exiting&&robot.alive()){
        if(Date.now()-refresh>=15000){robot.command(0,4,0);if(robot.camera&&!cameraDiagnostic&&Date.now()-sessionStarted>=15000&&Date.now()-lastFrame>5000){console.log('Kamera Diagnose:',JSON.stringify(robot.videoStats));cameraDiagnostic=true;}refresh=Date.now();}
        if(driveStatus==='active'&&Date.now()>=robot.deadline)reportDrive('idle',null,'timeout');
        available();await sleep(500);
      }
    }catch(e){failureReason=e.unreachable?(e.code||'Netzwerk nicht erreichbar'):e.message;}
    finally{
      // Ordinary power-off after healthy streaming is not a camera fault.
      // Only consecutive very early disconnects without any JPEG trip the guard.
      if(!exiting&&!maintaining&&online&&robot.camera){
        if(lastFrame)cameraFailedStarts=0;
        else if(Date.now()-sessionStarted<20000)cameraFailedStarts++;
        else cameraFailedStarts=0;
        if(cameraFailedStarts>=2){
          console.warn('Zwei frühe Verbindungsabbrüche ohne Kamerabild; Kamera bis zum nächsten App-Neustart deaktiviert.');
          robot.camera=false;
        }
      }
      online=false;driveBarrier=Date.now();robot.close();reportDrive('idle',null,'offline');pub('online','OFF');available();for(const res of streams)res.end();streams.clear();}
    if(!exiting){
      const delay=sessionStarted?500:retryDelay(Date.now()-attemptStarted);
      if(!lastRetryLog||Date.now()-lastRetryLog>=60000){
        console.log('Sumo offline – warte auf '+cfg.sumo_ip+' ('+failureReason+'). Nächster Versuch in '+(delay/1000).toFixed(1)+' s.');
        lastRetryLog=Date.now();
      }
      await sleep(delay);
    }
  }
}
async function shutdown(){
  if(exiting)return;exiting=true;
  robot.cancel();await sleep(150);robot.close();online=false;
  pub('online','OFF');pub('robot','offline');pub('tricks','offline');pub('trick_jump','offline');pub('bridge','offline');
  if(mqttClient){mqttClient.end(false,{},()=>process.exit(0));setTimeout(()=>process.exit(0),1000).unref();}
  else process.exit(0);
}
process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
main().catch(e=>{console.error(e.message);process.exit(1);});
