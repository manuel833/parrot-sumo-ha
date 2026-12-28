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
  const context={HTMLElement:class {},window:{},customElements:{get:()=>null,define:(_name,klass)=>{Card=klass;}}};
  vm.runInNewContext(fs.readFileSync(require('node:path').join(__dirname,'controller.js'),'utf8'),context);
  const card=Object.create(Card.prototype);
  card._hass={states:{'button.new':{state:'unknown'},'button.blocked':{state:'unavailable'},'button.used':{state:'2026-01-01'},'sensor.test':{state:'unknown'}}};
  assert.equal(card._available('button.new'),true);
  assert.equal(card._available('button.blocked'),false);
  assert.equal(card._available('button.used'),true);
  assert.equal(card._available('sensor.test'),false);
  assert.equal(card._available('button.missing'),false);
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
