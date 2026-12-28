'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {Sumo,frames,retryDelay}=require('./transport');
test('ARNETWORK frame header and multiple frames',()=>{
  const s=new Sumo('127.0.0.1');
  const a=s.packet(2,10,Buffer.from([3,0,0,0,1,20,0]));
  const b=s.packet(4,126,Buffer.from([0,5,1,0,77]));
  assert.equal(a.length,14);assert.deepEqual(frames(Buffer.concat([a,b])).map(f=>f.id),[10,126]);
  assert.equal(frames(a.subarray(0,10)).length,0);
});
test('battery, pong, ACK, JPEG reassembly and duplicate fragment handling',()=>{
  const s=new Sumo('127.0.0.1');s.connected=true;
  s.videoAckInterval=0; // Old firmware that explicitly requests per-fragment ACKs.
  const sent=[];s.send=(type,id,data)=>sent.push([type,id,Buffer.from(data)]);
  let battery;const photos=[];
  s.on('battery',n=>battery=n);s.on('jpeg',x=>photos.push(x));
  s.receive(s.packet(4,126,Buffer.from([0,5,1,0,77])));
  assert.equal(battery,77);assert.equal(sent[0][1],254);
  s.receive(s.packet(2,0,Buffer.alloc(8)));assert.equal(sent[1][1],1);
  const a=Buffer.from([0,0,0,0,2,255,216,1]),b=Buffer.from([0,0,0,1,2,2,255,217]);
  s.receive(s.packet(3,125,b));s.receive(s.packet(3,125,a));s.receive(s.packet(3,125,b));
  assert.equal(photos.length,1);assert.deepEqual(photos[0],Buffer.from([255,216,1,2,255,217]));
  assert.equal(sent.at(-1)[1],13);
});
test('motion bounded, zero on stop, no drive without telemetry',()=>{
  const s=new Sumo('127.0.0.1');s.connected=true;
  const cmds=[];s.command=(...args)=>cmds.push(args);
  assert.equal(s.drive(100,0,10000),false);
  s.lastRx=Date.now();assert.equal(s.drive(100,-100,10000),true);
  assert.equal(s.speed,40);assert.equal(s.turn,-40);assert.ok(s.deadline-Date.now()<=700);
  s.stop();assert.deepEqual(cmds.at(-1)[3],Buffer.from([1,0,0]));
});
test('TCP discovery + UDP telemetry + automatic stop against simulated Sumo',async(t)=>{
  const net=require('node:net'),dgram=require('node:dgram');
  const udp=dgram.createSocket('udp4');
  const tcp=net.createServer();
  const s=new Sumo('127.0.0.1',{receivePort:43219,camera:true});
  t.after(()=>{s.close();try{udp.close();}catch{}tcp.close();});
  await new Promise((resolve,reject)=>{udp.once('error',reject);udp.bind(0,'127.0.0.1',resolve);});
  const received=[];
  udp.on('message',msg=>{
    received.push(...frames(msg));
    if(received.length===1)udp.send(s.packet(4,126,Buffer.from([0,5,1,0,66])),s.receivePort,'127.0.0.1');
  });
  tcp.on('connection',socket=>socket.on('data',msg=>{
    assert.equal(JSON.parse(msg.toString().replace(/\0/g,'')).d2c_port,43219);
    socket.end(JSON.stringify({status:0,c2d_port:udp.address().port,arstream_max_ack_interval:-1})+'\0');
  }));
  await new Promise((resolve,reject)=>{tcp.once('error',reject);tcp.listen(0,'127.0.0.1',resolve);});
  s.discoveryPort=tcp.address().port;
  await s.connect();
  await new Promise(r=>setTimeout(r,150));
  assert.equal(s.alive(),true);
  assert.equal(s.videoAckInterval,-1);
  assert.equal(s.drive(20,0,100),true);
  await new Promise(r=>setTimeout(r,250));
  const pcmds=received.filter(f=>f.id===10&&f.data.length===7&&f.data[0]===3);
  assert.ok(pcmds.some(f=>f.data[5]===20));
  assert.equal(pcmds.at(-1).data[5],0);
});
test('discovery fallback to exact node-sumo bare JSON',async(t)=>{
  const net=require('node:net');
  const tcp=net.createServer();let attempts=0;
  t.after(()=>tcp.close());
  tcp.on('connection',socket=>socket.on('data',msg=>{
    attempts++;
    if(attempts===1){assert.equal(JSON.parse(msg.toString().replace(/\0/g,'')).d2c_port,43221);socket.end();return;}
    assert.equal(msg.includes(0),false);
    assert.deepEqual(JSON.parse(msg.toString()),{controller_type:'computer',controller_name:'node-sumo',d2c_port:'43221'});
    socket.end(JSON.stringify({status:0,c2d_port:54321})+'\0');
  }));
  await new Promise((resolve,reject)=>{tcp.once('error',reject);tcp.listen(0,'127.0.0.1',resolve);});
  const s=new Sumo('127.0.0.1',{receivePort:43221,discoveryPort:tcp.address().port,camera:false});
  t.after(()=>s.close());
  assert.equal((await s.connect()).c2d_port,54321);
  assert.equal(attempts,2);
});

test('video start is acknowledged on ARNETWORK channel 11 and padded JPEG is trimmed',()=>{
  const s=new Sumo('127.0.0.1');s.connected=true;
  const sent=[];s.send=(type,id,data)=>sent.push([type,id,Buffer.from(data)]);
  s.videoEnable();
  assert.deepEqual(sent[0],[4,11,Buffer.from([3,18,0,0,1])]);
  let jpg;s.on('jpeg',j=>jpg=j);
  s.receive(s.packet(3,125,Buffer.from([0,0,0,0,1,0,255,216,42,255,217,0,0])));
  assert.deepEqual(jpg,Buffer.from([255,216,42,255,217]));
});

test('ordinary drive release sends only neutral PCMD, not jump emergency commands',()=>{
  const s=new Sumo('127.0.0.1');s.connected=true;s.lastRx=Date.now();
  const sent=[];s.send=(type,id,data)=>sent.push([type,id,Buffer.from(data)]);
  s.drive(20,0,450);sent.length=0;s.cancel();
  assert.deepEqual(sent,[[2,10,Buffer.from([3,0,0,0,1,0,0])]]);
  s.jump(true);sent.length=0;s.cancel();
  assert.equal(sent[1][1],12);
  sent.length=0;s.cancel();
  assert.equal(sent.length,1);
});

test('negative or missing ACK interval suppresses video ACKs but keeps JPEG and control ACKs',()=>{
  const s=new Sumo('127.0.0.1');s.connected=true;
  const sent=[];const photos=[];
  s.send=(type,id,data)=>sent.push([type,id,Buffer.from(data)]);
  s.on('jpeg',j=>photos.push(j));
  for(const [i,interval] of [-1,-5].entries()){
    s.videoAckInterval=interval;
    s.receive(s.packet(3,125,Buffer.from([i,0,0,0,1,255,216,42,255,217])));
  }
  assert.equal(photos.length,2);
  assert.equal(sent.length,0);
  s.receive(s.packet(4,126,Buffer.from([0,5,1,0,77])));
  assert.equal(sent[0][1],254);
  s.camera=false;
  s.receive(s.packet(3,125,Buffer.from([3,0,0,0,1,255,216,42,255,217])));
  assert.equal(photos.length,2);
});

test('native posture and trick command payloads, manual override and stop',()=>{
  const s=new Sumo('127.0.0.1');s.connected=true;
  const sent=[];s.send=(type,id,data)=>sent.push([type,id,Buffer.from(data)]);
  assert.equal(s.posture(0),false);
  s.lastRx=Date.now();
  assert.equal(s.posture(3),false);
  assert.equal(s.posture(2),true);
  assert.deepEqual(sent.at(-1),[4,11,Buffer.from([3,0,1,0,2,0,0,0])]);
  assert.deepEqual(sent.at(-2),[2,10,Buffer.from([3,0,0,0,0,0,0])]);
  assert.equal(s.animation(9),true);
  assert.deepEqual(sent.at(-1),[4,11,Buffer.from([3,2,4,0,9,0,0,0])]);
  sent.length=0;s.cancel();
  assert.deepEqual(sent.at(-1),[4,11,Buffer.from([3,2,4,0,0,0,0,0])]);
  s.animation(1);sent.length=0;s.drive(20,0,450);
  assert.ok(sent.some(([t,id,b])=>t===4&&id===11&&b.equals(Buffer.from([3,2,4,0,0,0,0,0]))));
  assert.deepEqual(sent.at(-1),[2,10,Buffer.from([3,0,0,0,1,20,0])]);
  assert.equal(s.trickKind,null);
  assert.equal(s.animation(-1),false);
});

test('controller accepts never-pressed buttons but rejects unavailable buttons and unknown sensors',()=>{
  const fs=require('node:fs'),vm=require('node:vm');
  let Card;
  const context={HTMLElement:class {},window:{},customElements:{get:()=>null,define:(name,klass)=>{if(name==='parrot-sumo-controller')Card=klass;}}};
  vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname,'controller.js'),'utf8'),context);
  const card=Object.create(Card.prototype);
  card._hass={states:{'button.new':{state:'unknown'},'button.blocked':{state:'unavailable'},'button.used':{state:'2026-01-01'},'sensor.test':{state:'unknown'}}};
  card._ids={stop:'button.new',jump_high:'button.blocked',jump_long:'button.used',battery:'sensor.test',wifi_update:'button.missing'};
  assert.equal(card._available('stop'),true);
  assert.equal(card._available('jump_high'),false);
  assert.equal(card._available('jump_long'),true);
  assert.equal(card._available('battery'),false);
  assert.equal(card._available('wifi_update'),false);
});

test('retry targets a 3s total cycle including attempt time',()=>{
  assert.deepEqual([0,500,1500,2500,4000,30000].map(retryDelay),[3000,2500,1500,500,500,500]);
});
test('unreachable TCP port skips all alternate discovery variants',async(t)=>{
  const net=require('node:net');
  const tcp=net.createServer();
  await new Promise((resolve,reject)=>{tcp.once('error',reject);tcp.listen(0,'127.0.0.1',resolve);});
  const port=tcp.address().port;
  await new Promise(resolve=>tcp.close(resolve));
  const s=new Sumo('127.0.0.1',{receivePort:43223,discoveryPort:port,camera:false});
  t.after(()=>s.close());
  let attempts=0;const original=s.discover.bind(s);
  s.discover=v=>{attempts++;return original(v);};
  await assert.rejects(s.connect(),e=>e.unreachable&&e.code==='ECONNREFUSED');
  assert.equal(attempts,1);
});

test('controller discovers renamed siblings by registry unique ID, never another device',()=>{
  const {resolveDevice,axisValue}=require('./controller');
  const registry=[
    {entity_id:'binary_sensor.robot_connected',unique_id:'parrot_sumo_online',device_id:'robot',platform:'mqtt'},
    {entity_id:'camera.robot_video',unique_id:'parrot_sumo_camera',device_id:'robot',platform:'mqtt'},
    {entity_id:'text.robot_axes',unique_id:'parrot_sumo_joystick',device_id:'robot',platform:'mqtt'},
    {entity_id:'button.unrelated',unique_id:'parrot_sumo_stop',device_id:'unrelated',platform:'mqtt'}
  ];
  const ids=resolveDevice(registry,'binary_sensor.robot_connected');
  assert.equal(ids.online,'binary_sensor.robot_connected');
  assert.equal(ids.camera,'camera.robot_video');
  assert.equal(ids.joystick,'text.robot_axes');
  assert.equal(ids.stop,undefined);
  assert.deepEqual(resolveDevice(registry,'binary_sensor.wrong'),{});
  assert.equal(resolveDevice([]).online,'binary_sensor.parrot_sumo_online');
  assert.equal(axisValue(1,100),0);
  assert.equal(axisValue(50,100),.5);
  assert.equal(axisValue(-200,100),-1);
});
test('proportional commands reject stale, future, malformed or excessive motor inputs',()=>{
  const {parseDrive}=require('./control');
  const now=1700000000000;
  assert.deepEqual(parseDrive('20,-15,'+now,now),{speed:20,turn:-15});
  assert.deepEqual(parseDrive('0,0,'+now,now),{speed:0,turn:0});
  for(const payload of ['41,0,'+now,'0,-41,'+now,'a,0,'+now,'20,20,'+(now-1300),'20,20,'+(now+1200),'20,20','20,20,'+now+';reboot'])
    assert.equal(parseDrive(payload,now),null);
});
test('maintenance invokes only the known installer, with validated IP and no shell',async()=>{
  const {upgradeWifi}=require('./maintenance');
  const {EventEmitter}=require('node:events');
  const {PassThrough}=require('node:stream');
  let launched;
  const spawnProcess=(binary,args,opts)=>{
    launched={binary,args,opts};
    const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();
    process.nextTick(()=>{child.stdout.write('verified');child.emit('close',0);});return child;
  };
  assert.equal(await upgradeWifi('192.0.2.10',{spawnProcess}),'verified');
  assert.equal(launched.args.at(-2),'upgrade');
  assert.equal(launched.args.at(-1),'192.0.2.10');
  assert.equal(launched.opts.shell,undefined);
  await assert.rejects(upgradeWifi('192.0.2.10; reboot',{spawnProcess}),/Invalid/);
});

test('maintenance parses partial progress, verified version and real error',async()=>{
  const {runWifiCommand}=require('./maintenance');
  const {EventEmitter}=require('node:events');
  const {PassThrough}=require('node:stream');
  const seen=[];
  const spawnProcess=()=>{
    const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();
    process.nextTick(()=>{
      child.stdout.write('SUMO_UPDATE_STEP=20|Über');
      child.stdout.write('tragen\nSUMO_UPDATE_VERSION=0.2.1\n');
      child.stderr.write('Abbruch: WLAN-Aktivierung fehlt.\n');
      child.emit('close',1);
    });return child;
  };
  await assert.rejects(runWifiCommand('192.0.2.10',{spawnProcess,onProgress:(p,m)=>seen.push([p,m]),onVersion:v=>seen.push(v)}),/WLAN-Aktivierung fehlt/);
  assert.deepEqual(seen,[[20,'Übertragen'],'0.2.1']);
});

test('video publication drops old images during backpressure and never queues a frame',()=>{
  const {LatestFramePublisher}=require('./video');const p=new LatestFramePublisher(125);let done,sent=[];
  const offer=(frame,now,buffered=0)=>p.offer(frame,{now,buffered,send:(picture,cb)=>{sent.push(picture);done=cb;}});
  assert.equal(offer('first',0),true);assert.equal(offer('busy',200),false);done();
  assert.equal(offer('buffered',300,65*1024),false);
  assert.equal(offer('latest',400),true);const oldDone=done;p.reset();assert.equal(offer('new session',401),true);
  oldDone();assert.equal(offer('still busy',600),false);done();assert.equal(offer('last',601),true);
  assert.deepEqual(sent,['first','latest','new session','last']);
});
test('late UDP image fragments cannot overwrite the latest received image; sequence wrap works',()=>{
  const s=new Sumo('127.0.0.1');s.connected=true;const images=[];s.on('jpeg',j=>images.push(j[2]));
  const fragment=(num,value)=>s.fragment(Buffer.from([num&255,num>>8,0,0,1,255,216,value,255,217]));
  fragment(65535,1);fragment(0,2);fragment(65535,3);fragment(1,4);fragment(0,5);
  assert.deepEqual(images,[1,2,4]);
});
test('clock correction is conservative and rejects stale round trip samples',()=>{
  const {clockCorrection}=require('./controller');const {inspectDrive}=require('./control');
  assert.equal(clockCorrection(10000,16000,10100),5900);
  assert.equal(clockCorrection(10000,16000,11000),null);
  const now=1700000000000;const r=inspectDrive('20,0,'+(now-3000),now);
  assert.equal(r.reason,'clock_or_delay');assert.equal(r.axes,null);assert.equal(r.receivedAt,now);
  assert.equal(inspectDrive('20,0,'+now,now).axes.speed,20);
});

test('controller sends joystick value via the HA text service and explicit entity target',async()=>{
  const fs=require('node:fs'),vm=require('node:vm');let Card;
  const context={HTMLElement:class {},window:{},document:{hidden:false},setTimeout,clearTimeout,customElements:{get:()=>null,define:(name,klass)=>{if(name==='parrot-sumo-controller')Card=klass;}}};
  vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname,'controller.js'),'utf8'),context);
  const card=Object.create(Card.prototype);card._driving=true;card._pending=false;card._clockOffset=0;card._sentTimes=new Map();card._axes={speed:1,turn:-.5};
  card._ids={joystick:'text.robot_axes'};card._canDrive=()=>true;card._state=()=>({state:'20'});
  let requested;card._hass={callService:(domain,service,data,target)=>{requested={domain,service,value:data.value,entity_id:target.entity_id};card._driving=false;return Promise.resolve();}};
  await card._pulse();assert.equal(requested.domain,'text');assert.equal(requested.service,'set_value');assert.equal(requested.entity_id,'text.robot_axes');assert.match(requested.value,/^20,-10,\d{13}$/);assert.equal(card._pending,false);
});
