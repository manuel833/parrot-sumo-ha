'use strict';
// ARSDK3 packet layouts adapted from node-sumo (MIT, Acision 2015).
// https://github.com/alronz/node-sumo/tree/c619bd6e9e523dfa93901fba20977b9cea374aa3
const {EventEmitter} = require('node:events');
const net = require('node:net');
const dgram = require('node:dgram');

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
    this.c2dPort=54321; this.seq=new Uint8Array(256); this.connected=false;
    this.lastRx=0; this.video=null; this.speed=0; this.turn=0;
    this.deadline=0; this.sources=new Set();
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
  command(project,cls,id,payload=Buffer.alloc(0)) {
    const h=Buffer.alloc(4); h[0]=project; h[1]=cls; h.writeUInt16LE(id,2);
    this.send(2,10,Buffer.concat([h,payload]));
  }
  pcmd(speed,turn) {
    const p=Buffer.alloc(3); p[0]=speed||turn ? 1 : 0; p.writeInt8(speed,1); p.writeInt8(turn,2);
    this.command(3,0,0,p);
  }
  drive(speed,turn,ms) {
    if (!this.alive()) return false;
    this.speed=Math.max(-40,Math.min(40,Math.trunc(speed)));
    this.turn=Math.max(-40,Math.min(40,Math.trunc(turn)));
    this.deadline=Date.now()+Math.max(100,Math.min(700,ms));
    this.pcmd(this.speed,this.turn); return true;
  }
  stop() {this.speed=0;this.turn=0;this.deadline=0;this.pcmd(0,0);}
  jump(high) {if(!this.alive())return;this.stop();const b=Buffer.alloc(4);b.writeUInt32LE(high?1:0);this.command(3,2,3,b);}
  cancel(){this.stop();this.command(3,2,0);this.command(3,2,1);const b=Buffer.alloc(4);this.command(3,2,4,b);}
  alive(){return this.connected && this.lastRx>0 && Date.now()-this.lastRx<3500;}
  async connect(){
    this.close(); this.seq.fill(0);this.video=null;this.lastRx=0;
    this.udp=dgram.createSocket('udp4');
    const udp=this.udp;
    udp.on('error',err=>{this.emit('fault',err);this.close();});
    udp.on('message',(msg,rinfo)=>{if(rinfo.address===this.ip)this.receive(msg);});
    await new Promise((resolve,reject)=>{
      udp.once('error',reject);udp.bind(this.receivePort,'0.0.0.0',()=>{udp.off('error',reject);resolve();});
    });
    try {
      const response=await new Promise((resolve,reject)=>{
        const sock=this.tcp=net.createConnection({host:this.ip,port:this.discoveryPort});
        let data='';
        sock.setTimeout(5000,()=>sock.destroy(new Error('Discovery timeout')));
        sock.on('error',reject);
        sock.on('connect',()=>sock.write(JSON.stringify({controller_type:'computer',controller_name:'HA-Sumo',d2c_port:String(this.receivePort)})+'\0'));
        sock.on('data',chunk=>{
          data+=chunk.toString('utf8');
          if(data.length>16384){sock.destroy(new Error('Discovery response too long'));return;}
          try {const response=JSON.parse(data.replace(/\0/g,'').trim());resolve(response);sock.destroy();} catch {}
        });
        sock.on('close',()=>reject(new Error('Discovery connection closed')));
      });
      if(Number(response.status)!==0 && response.status!==undefined) throw new Error('Sumo refused connection: '+response.status);
      const port=Number(response.c2d_port||54321);
      if(!Number.isInteger(port)||port<1||port>65535) throw new Error('Invalid c2d port');
      this.c2dPort=port;this.connected=true;this.lastRx=0;
      this.stop();this.command(0,4,0);
      if(this.camera)this.command(3,18,0,Buffer.from([1]));
      this.timer=setInterval(()=>{
        if(Date.now()>=this.deadline){this.speed=0;this.turn=0;}
        if(!this.alive()){this.speed=0;this.turn=0;this.deadline=0;}
        this.pcmd(this.speed,this.turn);
      },40);
      return response;
    } catch(e){this.close();throw e;}
  }
  receive(packet) {
    if(!this.connected)return;
    for(const f of frames(packet)){
      this.lastRx=Date.now();
      if(f.type===4 && f.id<128)this.send(1,f.id+128,Buffer.from([f.seq]));
      if(f.id===0 && f.data.length>=8)this.send(2,1,f.data);
      if(f.id===125 && f.type===3 && f.data.length>=5)this.fragment(f.data);
      if((f.id===126||f.id===127)&&f.data.length>=4){
        const p=f.data, cmd=p.readUInt16LE(2);
        if(p[0]===0&&p[1]===5&&cmd===1&&p.length>=5&&p[4]<=100)this.emit('battery',p[4]);
        if(p[0]===3&&p[1]===1&&cmd===0&&p.length>=8)this.emit('posture',p.readUInt32LE(4));
        if(p[0]===3&&p[1]===1&&cmd===1&&p.length>=8)this.emit('alert',p.readUInt32LE(4));
      }
    }
  }
  fragment(p){
    const num=p.readUInt16LE(0),idx=p[3],count=p[4];
    if(!count||count>128||idx>=count)return;
    if(!this.video||this.video.num!==num||this.video.count!==count)this.video={num,count,parts:Array(count).fill(null),ack:Buffer.alloc(16),emitted:false};
    const v=this.video;v.parts[idx]=p.subarray(5);v.ack[idx>>3]|=1<<(idx%8);
    const ack=Buffer.alloc(18);ack.writeUInt16LE(num);v.ack.copy(ack,2,8,16);v.ack.copy(ack,10,0,8);
    this.send(2,13,ack);
    if(!v.emitted&&v.parts.every(Buffer.isBuffer)){
      v.emitted=true;const jpg=Buffer.concat(v.parts);
      if(jpg.length>=4&&jpg[0]===255&&jpg[1]===216&&jpg[jpg.length-2]===255&&jpg[jpg.length-1]===217)this.emit('jpeg',jpg);
    }
  }
  close(){
    clearInterval(this.timer);this.stop();this.connected=false;this.lastRx=0;this.tcp?.destroy();this.tcp=null;
    try{this.udp?.close();}catch{}this.udp=null;
  }
}
module.exports={Sumo,frames};
