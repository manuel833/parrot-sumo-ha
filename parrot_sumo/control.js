'use strict';
// Commands from the card are deliberately short lived. Reject malformed or
// stale commands instead of treating arbitrary text as an instruction.
function parseDrive(value, now=Date.now()){
  const m=/^(-?\d{1,2}),(-?\d{1,2}),(\d{13})$/.exec(value);
  if(!m)return null;
  const speed=Number(m[1]),turn=Number(m[2]),age=now-Number(m[3]);
  if(Math.abs(speed)>40||Math.abs(turn)>40||age>1200||age< -1000)return null;
  return {speed,turn};
}
module.exports={parseDrive};
