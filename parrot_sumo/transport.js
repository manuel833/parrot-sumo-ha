'use strict';
// ARSDK3 packet layouts adapted from node-sumo (MIT, Acision 2015).
// https://github.com/alronz/node-sumo/tree/c619bd6e9e523dfa93901fba20977b9cea374aa3
const {EventEmitter} = require('node:events');
const net = require('node:net');
const dgram = require('node:dgram');

// Target a new attempt every 3 s, rather than adding a long progressive sleep.
function retryDelay(elapsedMs){return Math.max(500,3000-Math.max(0,elapsedMs));}
function frames(packet) {
  const result = [];
  for (let i=0; i+7<=packet.length;) {
    const size = packet.readUInt32LE(i+3);
    if (size<7 || i+size>packet.length) break;
    result.push({type:packet[i], id:packet[i+1], seq:packet[i+2], data:packet.subarray(i+7,i+size)});
    i+=size;
  }
  return result;
}
class Sumo extends EventEmitter {
  constructor(ip, options={}) {
    super(); this.ip=ip; this.discoveryPort=options.discoveryPort||44444;
    this.receivePort=options.receivePort||43210; this.camera=options.camera!==false;
    this.videoAckInterval=-1;this.preferredDiscovery=null;this.discoveryFailures=0;this.c2dPort=54321; this.seq=new Uint8Array(256); this.connected=false;
    this.lastRx=0; this.video=null; this.speed=0; this.turn=0;
    this.deadline=0; this.jumpActiveUntil=0; this.trickUntil=0; this.trickKind=null; this.sources=new Set(); this.videoStats={packets:0,complete:0,invalid:0,acks:0};
  }
  packet(type,id,data) {
    const h=Buffer.alloc(7);
    h[0]=type; h[1]=id; h[2]=++this.seq[id]; h.writeUInt32LE(7+data.length,3);
    return Buffer.concat([h,data]);
  }
  send(type,id,data) {
    if (!this.udp || !this.connected) return;
    this.udp.send(this.packet(type,id,data),this.c2dPort,this.ip,()=>{});
  }
  command(project,cls,id,payload=Buffer.alloc(0),reliable=false) {
    const h=Buffer.alloc(4); h[0]=project; h[1]=cls; h.writeUInt16LE(id,2);
    this.send(reliable?4:2,reliable?11:10,Buffer.concat([h,payload]));
  }
  pcmd(speed,turn,flag=1) {
    const p=Buffer.alloc(3); p[0]=flag; p.writeInt8(speed,1); p.writeInt8(turn,2);
    this.command(3,0,0,p);
  }
  videoEnable(){this.command(3,18,0,Buffer.from([1]),true);}
  drive(speed,turn,ms) {
    if (!this.alive()) return false;
    if(this.trickKind)this.cancel();
    this.speed=Math.max(-40,Math.min(40,Math.trunc(speed)));
    this.turn=Math.max(-40,Math.min(40,Math.trunc(turn)));
    this.deadline=Date.now()+Math.max(100,Math.min(700,ms));
    this.pcmd(this.speed,this.turn); return true;
  }
  stop() {this.speed=0;this.turn=0;this.deadline=0;this.pcmd(0,0);}
  jump(high) {if(!this.alive())return;if(this.trickKind)this.cancel();this.stop();this.jumpActiveUntil=Date.now()+20000;const b=Buffer.alloc(4);b.writeUInt32LE(high?1:0);this.command(3,2,3,b,true);}
  posture(type){
    if(!this.alive()||!Number.isInteger(type)||type<0||type>2)return false;
    if(this.trickKind||Date.now()<this.jumpActiveUntil)this.cancel();
    this.stop();this.trickKind='posture';this.trickUntil=Date.now()+4000;
    this.pcmd(0,0,0);
    const b=Buffer.alloc(4);b.writeUInt32LE(type);
    this.command(3,0,1,b,true);return true;
  }
  animation(id){
    if(!this.alive()||!Number.isInteger(id)||id<1||id>9)return false;
    if(this.trickKind||Date.now()<this.jumpActiveUntil)this.cancel();
    this.stop();this.trickKind='animation';this.trickUntil=Date.now()+15000;
    if(id===6)this.jumpActiveUntil=Date.now()+20000;
    this.pcmd(0,0,0);
    const b=Buffer.alloc(4);b.writeUInt32LE(id);
    this.command(3,2,4,b,true);return true;
  }
  cancel(){
    const animation=this.trickKind==='animation';
    this.trickKind=null;this.trickUntil=0;
    this.stop();
    if(animation)this.command(3,2,4,Buffer.alloc(4),true);
    // Ordinary release must only send neutral PCMD. The emergency jump
    // motor stop is not a driving brake and must not run after each pulse.
    if(Date.now()>=this.jumpActiveUntil)return;
    this.jumpActiveUntil=0;
    this.send(4,12,Buffer.from([3,2,0,0]));
    this.command(3,2,1,Buffer.alloc(0),true);
    this.command(3,2,4,Buffer.alloc(4),true);
  }
  alive(){return this.connected && this.lastRx>0 && Date.now()-this.lastRx<3500;}
  async connect(){
    this.close(); this.seq.fill(0);this.video=null;this.videoAckInterval=-1;this.lastRx=0;this.jumpActiveUntil=0;this.trickKind=null;this.trickUntil=0;this.videoStats={packets:0,complete:0,invalid:0,acks:0};
    this.udp=dgram.createSocket('udp4');
    const udp=this.udp;
    udp.on('error',err=>{this.emit('fault',err);this.close();});
    udp.on('message',(msg,rinfo)=>{if(rinfo.address===this.ip)this.receive(msg);});
    await new Promise((resolve,reject)=>{
      udp.once('error',reject);udp.bind(this.receivePort,'0.0.0.0',()=>{udp.off('error',reject);try{udp.setRecvBufferSize(1024*1024);}catch{}resolve();});
    });
    try {
      // Older Jumping Sumo firmware has been used with both SumoPy's
      // numeric/NUL-terminated discovery and node-sumo's bare string form.
      const variants=[
        {name:'SumoPy numeric + NUL',request:JSON.stringify({controller_name:'SumoPy',controller_type:'Python',d2c_port:this.receivePort})+'\0'},
        {name:'node-sumo string',request:JSON.stringify({controller_type:'computer',controller_name:'node-sumo',d2c_port:String(this.receivePort)})},
        {name:'node-sumo string + NUL',request:JSON.stringify({controller_type:'computer',controller_name:'node-sumo',d2c_port:String(this.receivePort)})+'\0'}
      ];
      let response, previous;
      // Remember the successful handshake. A known firmware does not need
      // three protocol probes on every power cycle.
      const preferred=variants.find(v=>v.name===this.preferredDiscovery);
      const candidates=preferred&&this.discoveryFailures<3?[preferred]:variants;
      for(const variant of candidates){
        try {
          response=await this.discover(variant);
          this.preferredDiscovery=variant.name;this.discoveryFailures=0;
          console.log('Discovery OK:',variant.name,JSON.stringify(response));
          break;
        }catch(e){
          previous=e;
          // Alternative JSON formats only make sense if TCP actually connected.
          if(e.unreachable)throw e;
          this.discoveryFailures++;
        }
      }
      if(!response)throw previous||new Error('Discovery failed');
      if(response.status!==undefined&&Number(response.status)!==0) throw new Error('Sumo refused connection: '+response.status);
      const port=Number(response.c2d_port===undefined?54321:response.c2d_port);
      if(port===0)throw new Error('Sumo meldet c2d_port=0: bereits verbunden oder Sitzung noch belegt');
      if(!Number.isInteger(port)||port<1||port>65535) throw new Error('Invalid c2d port');
      // Parrot ARSDK Protocols §5.3: negative interval means no video ACKs.
      // Missing negotiation is treated conservatively as ACKs disabled.
      const interval=response.arstream_max_ack_interval;
      this.videoAckInterval=typeof interval==='number'&&Number.isFinite(interval)?interval:-1;
      this.c2dPort=port;this.connected=true;this.lastRx=0;
      this.stop();this.command(0,4,0);
      this.timer=setInterval(()=>{
        if(Date.now()>=this.deadline){this.speed=0;this.turn=0;}
        if(!this.alive()){
          if(this.trickKind)this.cancel();
          this.speed=0;this.turn=0;this.deadline=0;
        }
        if(this.trickKind&&Date.now()>=this.trickUntil)this.cancel();
        if(this.trickKind)this.pcmd(0,0,0);
        else this.pcmd(this.speed,this.turn);
      },25);
      return response;
    } catch(e){this.close();throw e;}
  }
  discover(variant){
    return new Promise((resolve,reject)=>{
      const sock=this.tcp=net.createConnection({host:this.ip,port:this.discoveryPort});
      let data=Buffer.alloc(0),settled=false,tcpConnected=false;
      const finish=(error,response)=>{
        if(settled)return;settled=true;sock.destroy();
        if(error)reject(error);else resolve(response);
      };
      const detail=()=>data.length
        ? data.length+' Bytes, Anfang (hex): '+data.subarray(0,128).toString('hex')
        : '0 Bytes Antwort';
      const fail=(message,code)=>{
        const error=new Error(message+'; '+detail());
        error.code=code;error.unreachable=!tcpConnected;
        finish(error);
      };
      sock.setTimeout(1500,()=>fail('Timeout','ETIMEDOUT'));
      sock.on('error',e=>fail(e.message,e.code));
      sock.on('connect',()=>{tcpConnected=true;sock.setTimeout(2500);sock.setNoDelay(true);sock.write(variant.request);});
      sock.on('data',chunk=>{
        data=Buffer.concat([data,chunk]);
        if(data.length>16384){finish(new Error('Discovery response too long'));return;}
        try{
          const reply=JSON.parse(data.toString('utf8').replace(/\0/g,'').trim());
          if(!reply||typeof reply!=='object'||Array.isArray(reply))throw new Error('invalid response');
          finish(null,reply);
        }catch{}
      });
      sock.on('close',()=>fail('TCP geschlossen','ECONNCLOSED'));
    });
  }
  receive(packet) {
    if(!this.connected)return;
    for(const f of frames(packet)){
      this.lastRx=Date.now();
      if(f.type===4 && f.id<128)this.send(1,f.id+128,Buffer.from([f.seq]));
      if(f.id===0 && f.data.length>=8)this.send(2,1,f.data);
      if(this.camera && f.id===125 && f.type===3 && f.data.length>=5){this.videoStats.packets++;this.fragment(f.data);}
      if(f.type===1&&f.id===139)this.videoStats.acks++;
      if((f.id===126||f.id===127)&&f.data.length>=4){
        const p=f.data, cmd=p.readUInt16LE(2);
        if(p[0]===0&&p[1]===5&&cmd===1&&p.length>=5&&p[4]<=100)this.emit('battery',p[4]);
        if(p[0]===3&&p[1]===1&&cmd===0&&p.length>=8)this.emit('posture',p.readUInt32LE(4));
        if(p[0]===3&&p[1]===1&&cmd===1&&p.length>=8)this.emit('alert',p.readUInt32LE(4));
        if(p[0]===3&&p[1]===19&&cmd===0&&p.length>=8)this.emit('videoState',p.readUInt32LE(4));
      }
    }
  }
  fragment(p){
    const num=p.readUInt16LE(0),idx=p[3],count=p[4];
    if(!count||count>128||idx>=count)return;
    // Do not let an older reordered UDP fragment replace the newer image.
    if(this.video&&num!==this.video.num&&((num-this.video.num+65536)%65536)>=32768)return;
    if(!this.video||this.video.num!==num||this.video.count!==count)this.video={num,count,parts:Array(count).fill(null),ack:Buffer.alloc(16),emitted:false};
    const v=this.video;v.parts[idx]=p.subarray(5);v.ack[idx>>3]|=1<<(idx%8);
    if(this.videoAckInterval>=0){
      const ack=Buffer.alloc(18);ack.writeUInt16LE(num);v.ack.copy(ack,2,8,16);v.ack.copy(ack,10,0,8);
      this.send(2,13,ack);
    }
    if(!v.emitted&&v.parts.every(Buffer.isBuffer)){
      v.emitted=true;const jpg=Buffer.concat(v.parts);
      const start=jpg.indexOf(Buffer.from([255,216])), end=jpg.lastIndexOf(Buffer.from([255,217]));
      if(start>=0&&end>start){this.videoStats.complete++;this.emit('jpeg',jpg.subarray(start,end+2));}else this.videoStats.invalid++;
    }
  }
  close(){
    clearInterval(this.timer);this.cancel();this.connected=false;this.lastRx=0;this.tcp?.destroy();this.tcp=null;
    try{this.udp?.close();}catch{}this.udp=null;
  }
}
module.exports={Sumo,frames,retryDelay};
