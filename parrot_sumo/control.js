'use strict';
// Commands from the card are deliberately short lived. Reject malformed or
// stale commands instead of treating arbitrary text as an instruction.
function inspectDrive(value,now=Date.now()){
  const m=/^(-?\d{1,2}),(-?\d{1,2}),(\d{13})$/.exec(value);
  if(!m)return {reason:'format',axes:null,clientTime:null,receivedAt:now};
  const speed=Number(m[1]),turn=Number(m[2]),clientTime=Number(m[3]),age=now-clientTime;
  const base={clientTime,receivedAt:now};
  if(Math.abs(speed)>40||Math.abs(turn)>40)return {...base,reason:'range',axes:null};
  if(age>1200||age< -1000)return {...base,reason:'clock_or_delay',axes:null};
  return {...base,reason:null,axes:{speed,turn}};
}
function parseDrive(value,now=Date.now()){return inspectDrive(value,now).axes;}
module.exports={parseDrive,inspectDrive};
