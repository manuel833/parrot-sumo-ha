'use strict';
// Keep no video queue. A slow MQTT connection costs frames, not seconds of lag.
class LatestFramePublisher {
  constructor(interval=125){this.interval=interval;this.last=-Infinity;this.busy=false;this.generation=0;}
  offer(frame,{now=Date.now(),ready=true,buffered=0,send}={}){
    if(!ready||this.busy||buffered>64*1024||now-this.last<this.interval)return false;
    this.last=now;this.busy=true;const generation=++this.generation;
    try{send(frame,()=>{if(this.generation===generation)this.busy=false;});}catch{this.busy=false;return false;}
    return true;
  }
  reset(){this.generation++;this.busy=false;this.last=-Infinity;}
}
module.exports={LatestFramePublisher};
