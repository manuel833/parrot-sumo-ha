/* Parrot Sumo dashboard controller — MQTT device discovery, 2-axis deadman drive. */
(() => {
  const actions=[
    ['stop','STOP','stop-circle-outline'],['jump_high','Hochsprung','arrow-up-bold-box-outline'],['jump_long','Weitsprung','arrow-right-bold-box-outline'],
    ['posture_standing','Balance','human-handsup'],['posture_jumper','Sprungposition','arrow-up-bold-box'],['posture_kicker','Kicker','soccer'],
    ['trick_spin','Drehung','rotate-right'],['trick_tap','Klopfen','gesture-tap'],['trick_slow_shake','Wackeln','vibrate'],
    ['trick_metronome','Metronom','metronome'],['trick_ondulation','Welle','wave'],['trick_spiral','Spirale','spiral'],
    ['trick_slalom','Slalom','sine-wave'],['trick_spin_posture','Dreh-Position','rotate-3d-variant'],['trick_spin_jump','Dreh-Sprung','rotate-orbit'],
    ['wifi_update','WLAN-Startskript aktualisieren','update']
  ];
  const spec={online:'binary_sensor',battery:'sensor',posture:'sensor',speed:'number',camera:'camera',joystick:'text',wifi_update_status:'sensor',wifi_scripts:'update',wifi_check:'button',
    ...Object.fromEntries(actions.map(([id])=>[id,'button']))};
  const names={online:'Verbindung',battery:'Akku',posture:'Position',speed:'Geschwindigkeit',camera:'Kamera',joystick:'Joystick command',
    wifi_update_status:'WLAN-Update Status',wifi_scripts:'WLAN-Startskripte',wifi_check:'WLAN-Update prüfen',stop:'STOP',jump_high:'Hoch springen',jump_long:'Weit springen',posture_standing:'Aufrichten / Balance',
    posture_jumper:'Sprungposition',posture_kicker:'Kicker-Position',trick_spin:'Drehung',trick_tap:'Klopfen',trick_slow_shake:'Wackeln',
    trick_metronome:'Metronom',trick_ondulation:'Welle',trick_spiral:'Spirale',trick_slalom:'Slalom',trick_spin_posture:'Drehung & Position',
    trick_spin_jump:'Dreh-Sprung',wifi_update:'WLAN-Startskript aktualisieren'};
  const defaultId=key=>spec[key]+'.parrot_sumo_'+key;
  const defaultAnchor=defaultId('online');
  function registryEntries(registry){
    return Array.isArray(registry)?registry:Object.entries(registry||{}).map(([id,e])=>({...e,entity_id:e.entity_id||id}));
  }
  function resolveDevice(registry,anchor=defaultAnchor){
    const entries=registryEntries(registry),selected=entries.find(e=>e.entity_id===anchor);
    // Without registry data, only the original default anchor can use default IDs.
    // Never guess a different robot when the selected entity is unknown.
    if(!selected?.device_id)return entries.length===0&&anchor===defaultAnchor?Object.fromEntries(Object.keys(spec).map(k=>[k,defaultId(k)])):{};
    const siblings=entries.filter(e=>e.device_id===selected.device_id&&(!e.platform||e.platform==='mqtt'));
    if(!siblings.some(e=>e.unique_id==='parrot_sumo_online'||e.entity_id===defaultAnchor||
      (e.entity_id.startsWith('binary_sensor.')&&e.original_name===names.online)))return {};
    const result={};
    for(const key of Object.keys(spec)){
      const candidates=siblings.filter(e=>e.entity_id.startsWith(spec[key]+'.'));
      const match=candidates.find(e=>e.unique_id==='parrot_sumo_'+key)||
        candidates.find(e=>e.entity_id===defaultId(key))||
        candidates.find(e=>e.original_name===names[key]);
      if(match)result[key]=match.entity_id;
    }
    return result;
  }
  function axisValue(delta,radius){
    const n=Math.max(-1,Math.min(1,delta/Math.max(radius,1)));
    return Math.abs(n)<.12?0:n;
  }
  if(typeof module!=='undefined'&&module.exports){module.exports={resolveDevice,axisValue};return;}
  const keys={ArrowUp:['speed',1],w:['speed',1],ArrowDown:['speed',-1],s:['speed',-1],ArrowLeft:['turn',-1],a:['turn',-1],ArrowRight:['turn',1],d:['turn',1]};
  const keyOf=e=>keys[e.key]?e.key:e.key.toLowerCase();
  class ParrotSumoController extends HTMLElement{
    constructor(){
      super();this.attachShadow({mode:'open'});
      this._ids={};this._axes={speed:0,turn:0};this._pointers=new Map();this._keys=new Set();
      this._pending=false;this._driving=false;this._stopAfterPending=null;
      this._releaseAll=()=>this._release();
      this._visibility=()=>{if(document.hidden)this._release();};
      this._keyUp=e=>{if(this._keys.delete(keyOf(e)))this._keyboardAxes();};
    }
    static getStubConfig(hass){
      const entry=registryEntries(hass?.entities).find(e=>e.unique_id==='parrot_sumo_online'||e.entity_id===defaultAnchor);
      return {entity:entry?.entity_id||defaultAnchor};
    }
    static getConfigElement(){return document.createElement('parrot-sumo-controller-editor');}
    getCardSize(){return 10;}
    getGridOptions(){return {columns:'full',rows:'auto',min_columns:6};}
    setConfig(config){
      this._release();
      this.config={title:'Parrot Sumo',...config,entity:config.entity||config.online||defaultAnchor};
      this._ids={};this._registry=[];this._registryTime=0;
      this._render();this._resolve();this._update();
    }
    connectedCallback(){
      window.addEventListener('blur',this._releaseAll);window.addEventListener('keyup',this._keyUp);
      document.addEventListener('visibilitychange',this._visibility);
      this._cameraTimer=setInterval(()=>this._refreshCamera(),500);
      this._registryTimer=setInterval(()=>this._loadRegistry(),15000);
      this._loadRegistry();
    }
    disconnectedCallback(){
      this._release();clearInterval(this._cameraTimer);clearInterval(this._registryTimer);
      window.removeEventListener('blur',this._releaseAll);window.removeEventListener('keyup',this._keyUp);
      document.removeEventListener('visibilitychange',this._visibility);
    }
    set hass(hass){
      this._hass=hass;
      if(this._hassEntities!==hass.entities){this._hassEntities=hass.entities;this._resolve();}
      this._loadRegistry();this._update();
    }
    async _loadRegistry(){
      if(!this._hass?.callWS||!this.config||this._registryPending||Date.now()-(this._registryTime||0)<15000)return;
      this._registryPending=true;this._registryTime=Date.now();
      try{
        const list=await this._hass.callWS({type:'config/entity_registry/list'});
        if(Array.isArray(list))this._registry=list;
        this._resolve();this._update();
      }catch{this._resolve();this._update();}
      finally{this._registryPending=false;}
    }
    _resolve(){
      if(!this.config)return;
      // The frontend's registry can be abbreviated. Prefer the full registry
      // when available, while allowing current frontend IDs to fill gaps.
      const current=registryEntries(this._hass?.entities);
      const full=this._registry||[];
      const lookup=Object.fromEntries(full.map(e=>[e.entity_id,e]));
      for(const entry of current)lookup[entry.entity_id]={...lookup[entry.entity_id],...entry};
      let ids=resolveDevice(Object.values(lookup),this.config.entity);
      // Older HA frontends expose no full registry to ordinary users. The
      // original default IDs still work when the default anchor exists.
      if(!Object.keys(ids).length&&this.config.entity===defaultAnchor&&this._hass?.states?.[defaultAnchor]&&!lookup[defaultAnchor]?.device_id)
        ids=resolveDevice([],defaultAnchor);
      // Explicit legacy per-entity overrides remain supported.
      for(const key of ['online','battery','posture','speed','camera','joystick'])if(this.config[key])ids[key]=this.config[key];
      for(const [key,value] of Object.entries(this.config.buttons||{}))ids[key]=value;
      if(this._driving&&this._ids.joystick!==ids.joystick)this._release();
      this._ids=ids;
    }
    _state(key){return this._hass?.states?.[this._ids[key]];}
    _available(key){const s=this._state(key);return !!s&&s.state!=='unavailable'&&(spec[key]==='button'||spec[key]==='text'||s.state!=='unknown');}
    _online(){return this._state('online')?.state==='on';}
    _canDrive(){return this._online()&&this._available('joystick')&&!['running','checking'].includes(this._state('wifi_update_status')?.state);}
    _render(){
      const btn=([id,label,icon])=>`<button id="${id}" type="button" class="action"><ha-icon icon="mdi:${icon}"></ha-icon><span>${label}</span></button>`;
      const stick=(axis,label,icon)=>`<div class="stick-group"><div class="stick-caption">${label}</div><div class="stick ${axis}" data-axis="${axis}" role="slider" aria-label="${label}" aria-valuemin="-100" aria-valuemax="100" aria-valuenow="0" tabindex="0"><ha-icon class="end first" icon="mdi:${axis==='speed'?'chevron-up':'chevron-left'}"></ha-icon><ha-icon class="end last" icon="mdi:${axis==='speed'?'chevron-down':'chevron-right'}"></ha-icon><div class="knob"><ha-icon icon="mdi:${icon}"></ha-icon></div></div></div>`;
      this.shadowRoot.innerHTML=`
      <style>
      :host{display:block;color:var(--primary-text-color);font-family:inherit;container-type:inline-size}:host([immersive]){container-type:normal}:host([immersive]) ha-card{overflow:visible}
      *{box-sizing:border-box}ha-card{overflow:hidden;padding:14px}
      header{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:12px}
      .brand{display:flex;align-items:center;gap:10px;min-width:0}.brand>ha-icon{color:var(--primary-color);--mdc-icon-size:28px}
      h2{margin:0;font-size:19px;line-height:1.2;font-weight:700;overflow:hidden;text-overflow:ellipsis}
      .status{font-size:12px;display:flex;align-items:center;gap:6px;white-space:nowrap}.dot{width:8px;height:8px;background:#a0a0a0;border-radius:50%}
      .status.on .dot{background:#39c982;box-shadow:0 0 0 3px #39c98224}.status .battery{margin-left:5px;font-weight:700}
      .stage{position:relative;overflow:hidden;isolation:isolate;border-radius:15px;background:#111b24;aspect-ratio:4/3;min-height:215px;color:#fff;outline:none}
      .stage:focus-visible{outline:2px solid var(--primary-color);outline-offset:3px}
      .stage img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;z-index:0}
      .stage img[hidden]{display:none}.stage:after{content:'';position:absolute;inset:0;pointer-events:none;background:linear-gradient(180deg,#07101955 0%,transparent 35%,transparent 45%,#071019a6 100%);z-index:0}
      .empty{position:absolute;inset:0;display:grid;place-content:center;justify-items:center;gap:8px;padding:24px;text-align:center;color:#a6b1bb;font-size:12px}
      .empty[hidden]{display:none}.empty ha-icon{--mdc-icon-size:32px}
      .overlay-top{position:absolute;top:10px;left:10px;right:10px;display:flex;justify-content:space-between;align-items:center;z-index:1}
      .top-actions{display:flex;align-items:center;gap:6px}.expand{display:grid;place-items:center;background:#101820c9;color:white;border:1px solid #ffffff27;border-radius:8px;width:40px;height:40px;padding:0}.expand ha-icon{--mdc-icon-size:20px}.live,.posture{background:#101820c9;color:#fff;border:1px solid #ffffff27;padding:5px 8px;border-radius:8px;font-size:11px;font-weight:600;white-space:nowrap}
      .live.on:before{content:'●';color:#ff625e;margin-right:6px}.joysticks{position:absolute;bottom:12px;left:12px;right:12px;display:flex;justify-content:space-between;align-items:flex-end;z-index:2}
      .stick-group{display:grid;justify-items:center;gap:6px}.stick-caption{font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;text-shadow:0 1px 5px #000}
      .stick{--size:clamp(88px,29cqw,140px);position:relative;width:var(--size);height:var(--size);border-radius:50%;border:1.5px solid #ffffff70;background:#10202db0;touch-action:none;user-select:none;-webkit-touch-callout:none;outline:none;cursor:grab}
      .stick[aria-disabled=true]{opacity:.45;cursor:not-allowed}.stick:focus-visible{outline:2px solid white}.stick.active{border-color:#60dfc2;background:#133e42c9}
      .knob{position:absolute;left:50%;top:50%;width:45%;height:45%;border-radius:50%;background:#c9e8e4;color:#12333c;display:grid;place-items:center;transform:translate(-50%,-50%);pointer-events:none;box-shadow:0 4px 15px #0006}
      .knob ha-icon{--mdc-icon-size:20px}.end{position:absolute;color:#fff9;--mdc-icon-size:19px;pointer-events:none}
      .speed .first{top:3px;left:50%;transform:translateX(-50%)}.speed .last{bottom:3px;left:50%;transform:translateX(-50%)}
      .turn .first{left:3px;top:50%;transform:translateY(-50%)}.turn .last{right:3px;top:50%;transform:translateY(-50%)}
      button{font:inherit;cursor:pointer;border:1px solid var(--divider-color);border-radius:11px;background:var(--secondary-background-color);color:var(--primary-text-color);padding:10px;touch-action:manipulation}
      button:disabled{opacity:.42;cursor:not-allowed}button:focus-visible{outline:2px solid var(--primary-color);outline-offset:2px}
      .stop{align-self:flex-end;min-width:56px;min-height:54px;background:#ad2739;color:white;font-size:12px;font-weight:800;border:1px solid #ffffff4a;display:grid;place-items:center;gap:4px;padding:8px 10px}
      .stop ha-icon{--mdc-icon-size:24px}
      .speed-control{display:flex;align-items:center;gap:10px;margin:12px 0}.speed-control label{font-size:12px;font-weight:600;white-space:nowrap}.speed-control input{flex:1;min-width:30px;accent-color:var(--primary-color)}.speed-value{font-size:14px;font-weight:700;min-width:40px;text-align:right}
      .primary-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}.action{display:flex;align-items:center;justify-content:center;gap:6px;min-height:44px;font-size:12px;font-weight:600}
      .action ha-icon{--mdc-icon-size:21px;color:var(--primary-color);flex-shrink:0}.section-title{font-size:13px;font-weight:650;margin:13px 0 7px}
      .grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}.grid .action{flex-direction:column;min-height:58px;padding:7px 3px;font-size:11px;line-height:1.2;overflow-wrap:anywhere}
      details{border-top:1px solid var(--divider-color);margin-top:12px;padding-top:10px;font-size:13px}summary{cursor:pointer;font-weight:650;min-height:36px;display:flex;align-items:center;gap:7px}summary:before{content:'›';font-size:22px;line-height:1}details[open] summary:before{transform:rotate(90deg)}
      .maintenance-panel{border:1px solid var(--divider-color);border-radius:13px;margin-top:12px;padding:12px;display:grid;gap:9px}
      .maintenance-title{display:flex;align-items:center;justify-content:space-between;font-size:14px;font-weight:700;gap:8px}.maintenance-title ha-icon{color:var(--primary-color);--mdc-icon-size:20px}
      .versions{display:grid;grid-template-columns:1fr 1fr;gap:8px}.version-box{padding:9px;background:var(--secondary-background-color);border-radius:9px;min-width:0}.version-box small{display:block;color:var(--secondary-text-color);font-size:10px}.version-box strong{font-size:14px;overflow-wrap:anywhere;display:block;margin-top:3px}
      .maintenance-actions{display:grid;grid-template-columns:1fr 1.4fr;gap:7px}.maintenance-actions button{min-height:44px}.maintenance-actions #wifi_update{background:var(--primary-color);color:var(--text-primary-color,#fff);border-color:transparent}.maintenance-actions #wifi_update ha-icon{color:inherit}
      .maintenance-state,.hint{color:var(--secondary-text-color);font-size:12px;line-height:1.4;margin:0}.maintenance-state[data-status=failed]{color:var(--error-color,#c63040)}.maintenance-state[data-status=success],.maintenance-state[data-status=current]{color:var(--success-color,#32af79)}
      .progress{height:7px;border-radius:10px;background:var(--secondary-background-color);overflow:hidden}.progress[hidden]{display:none}.progress>i{display:block;height:100%;width:0;background:var(--primary-color);transition:width .2s}
      .stage:fullscreen,.stage.immersive{margin:0;border-radius:0;width:100%;height:100%;max-height:none;aspect-ratio:auto;background:#111b24}.stage.immersive{position:fixed;inset:0;z-index:99999}.stage:fullscreen .joysticks,.stage.immersive .joysticks{bottom:max(18px,env(safe-area-inset-bottom));left:max(18px,env(safe-area-inset-left));right:max(18px,env(safe-area-inset-right))}.stage:fullscreen .stick,.stage.immersive .stick{--size:clamp(100px,23vmin,170px)}.stage:fullscreen .overlay-top,.stage.immersive .overlay-top{top:max(12px,env(safe-area-inset-top))}

      .error{color:var(--error-color,#c63040);font-size:12px;margin:5px 0}.error:empty{display:none}
      @container(max-width:480px){ha-card{padding:10px}.stage{aspect-ratio:4/3;min-height:230px}.joysticks{left:8px;right:8px;bottom:10px}.stick{--size:clamp(86px,28cqw,124px)}.stop{font-size:11px;padding:6px;min-width:50px;min-height:50px}.status{gap:4px}h2{font-size:16px}.section-title{margin:10px 0 6px}.action{font-size:12px;min-height:48px}.grid .action{min-height:48px}.maintenance-panel{padding:10px}.maintenance-actions{grid-template-columns:1fr 1.5fr}.speed-control{margin:8px 0}.speed-control input{height:32px}}
      @container(max-width:320px){.stick{--size:78px}.stage{min-height:210px}.stick-caption{font-size:9px}.stop{min-width:46px;min-height:46px}.brand{gap:4px}.brand>ha-icon{--mdc-icon-size:22px}.status{font-size:11px}}

      </style>
      <ha-card>
        <header><div class="brand"><ha-icon icon="mdi:gamepad-variant-outline"></ha-icon><h2 id="title"></h2></div><div class="status" id="status"><i class="dot"></i><span id="connection">Offline</span><ha-icon icon="mdi:battery"></ha-icon><span class="battery" id="battery">–</span></div></header>
        <section class="stage" id="stage" tabindex="0" aria-label="Kamera und Fahrsteuerung. Pfeiltasten oder WASD.">
          <img id="image" alt="Sumo Kamerabild" hidden><div class="empty" id="empty"><ha-icon icon="mdi:video-off-outline"></ha-icon><span>Kamera nicht verfügbar</span></div>
          <div class="overlay-top"><span id="live" class="live">KAMERA</span><span class="top-actions"><span id="posture" class="posture">Position –</span><button class="expand" id="expand" aria-label="Vollbild" title="Vollbild"><ha-icon icon="mdi:fullscreen"></ha-icon></button></span></div>
          <div class="joysticks">${stick('speed','Fahren','arrow-up-down')}<button id="stop" class="stop" type="button"><ha-icon icon="mdi:stop-circle-outline"></ha-icon>STOP</button>${stick('turn','Lenken','arrow-left-right')}</div>
        </section>
        <div class="speed-control"><label for="speed">Tempo</label><input id="speed" type="range" min="10" max="40" step="5" value="20"><span class="speed-value" id="speedLabel">–</span></div>
        <div class="primary-actions">${actions.slice(1,3).map(btn).join('')}</div>
        <div class="section-title">Positionen</div><div class="grid">${actions.slice(3,6).map(btn).join('')}</div>
        <details><summary>Tricks</summary><div class="grid">${actions.slice(6,-1).map(btn).join('')}</div></details>
        <section class="maintenance-panel"><div class="maintenance-title"><span>Sumo WLAN-Update</span><ha-icon icon="mdi:update"></ha-icon></div>
        <div class="versions"><div class="version-box"><small>Installiert</small><strong id="installed">Nicht geprüft</strong></div><div class="version-box"><small>Verfügbar</small><strong id="latest">–</strong></div></div>
        <p class="maintenance-state" id="maintenanceStatus" role="status">–</p><div class="progress" id="progress" hidden><i></i></div>
        <div class="maintenance-actions"><button class="action" id="wifi_check"><ha-icon icon="mdi:magnify"></ha-icon>Prüfen</button><button class="action" id="wifi_update"><ha-icon icon="mdi:download"></ha-icon><span>Update installieren</span></button></div><p class="hint">WLAN-Startskripte, keine komplette Firmware. Zugangsdaten bleiben erhalten.</p></section>
        <p id="error" class="error" role="status"></p><p class="hint">Joysticks halten · Loslassen stoppt · Pfeiltasten / WASD bei fokussierter Kamera</p>
      </ha-card>`;
      this._el=id=>this.shadowRoot.getElementById(id);this._el('title').textContent=this.config.title;
      for(const stick of this.shadowRoot.querySelectorAll('.stick')){
        const axis=stick.dataset.axis;
        stick.addEventListener('pointerdown',e=>{
          if(e.button!==0||!this._canDrive()||this._pointers.has(axis))return;
          e.preventDefault();this._keys.clear();this._pointers.set(axis,e.pointerId);stick.setPointerCapture(e.pointerId);this._pointerAxis(stick,e);
        });
        stick.addEventListener('pointermove',e=>{if(this._pointers.get(axis)===e.pointerId)this._pointerAxis(stick,e);});
        for(const event of ['pointerup','pointercancel','lostpointercapture'])stick.addEventListener(event,e=>{
          if(this._pointers.get(axis)!==e.pointerId)return;this._pointers.delete(axis);this._axes[axis]=0;this._changed();
        });
        stick.addEventListener('contextmenu',e=>e.preventDefault());
      }
      this._el('stage').addEventListener('keydown',e=>{
        if(e.key==='Escape'||(e.key===' '&&e.target===this._el('stage'))){e.preventDefault();this._release(true);if(e.key==='Escape'&&this.hasAttribute('immersive')){this._el('stage').classList.remove('immersive');this.removeAttribute('immersive');}return;}
        const key=keyOf(e);if(!keys[key]||!this._canDrive()||this._pointers.size)return;
        e.preventDefault();this._keys.add(key);this._keyboardAxes();
      });
      this._el('stage').addEventListener('focusout',e=>{if(!this._el('stage').contains(e.relatedTarget)&&this._keys.size)this._release();});
      this._el('stop').addEventListener('click',()=>this._release(true));
      this._el('expand').addEventListener('click',async()=>{
        this._release();const stage=this._el('stage');
        if(document.fullscreenElement){await document.exitFullscreen().catch(()=>{});return;}
        if(stage.classList.contains('immersive')){stage.classList.remove('immersive');this.removeAttribute('immersive');return;}
        if(stage.requestFullscreen){try{await stage.requestFullscreen();return;}catch{}}
        this.setAttribute('immersive','');stage.classList.add('immersive');
      });
      this._el('wifi_check').addEventListener('click',()=>{if(!this._driving&&!this._pending)this._press('wifi_check').catch(e=>this._error(e));});
      for(const [id,label] of actions.slice(1))this._el(id).addEventListener('click',async()=>{
        if(this._driving||this._pending||!(id==='wifi_update'?(this._available('wifi_scripts')||this._available(id)):this._available(id)))return;
        const message=id==='wifi_update'?'WLAN-Startskript aktualisieren? Sumo steht still, Stromversorgung ist stabil. Kein automatischer Neustart.':label+' auslösen? Nur bei freier Umgebung und intaktem Akku.';
        if(!window.confirm(message))return;try{
          if(id==='wifi_update'&&this._available('wifi_scripts'))await this._hass.callService('update','install',{entity_id:this._ids.wifi_scripts});
          else await this._press(id);
        }catch(e){this._error(e);}
      });
      this._el('speed').addEventListener('input',e=>{this._el('speedLabel').textContent=e.target.value+' %';});
      this._el('speed').addEventListener('change',e=>{if(this._available('speed'))this._hass.callService('number','set_value',{entity_id:this._ids.speed,value:Number(e.target.value)}).catch(e=>this._error(e));});
      const image=this._el('image');
      image.addEventListener('load',()=>{this._cameraPending=0;if(!this._available('camera'))return;image.hidden=false;this._el('empty').hidden=true;this._el('live').textContent='LIVE';this._el('live').classList.add('on');});
      image.addEventListener('error',()=>{this._cameraPending=0;this._hideCamera();});
    }
    _pointerAxis(stick,e){
      const axis=stick.dataset.axis,r=stick.getBoundingClientRect();
      const delta=axis==='speed'?r.top+r.height/2-e.clientY:e.clientX-r.left-r.width/2;
      this._axes[axis]=axisValue(delta,(axis==='speed'?r.height:r.width)*.35);this._changed();
    }
    _keyboardAxes(){
      if(this._pointers.size)return;
      this._axes={speed:0,turn:0};
      for(const key of this._keys){const [axis,n]=keys[key];this._axes[axis]+=n;}
      for(const axis of ['speed','turn'])this._axes[axis]=Math.max(-1,Math.min(1,this._axes[axis]));
      this._changed();
    }
    _changed(){
      this._drawSticks();
      if(!this._canDrive()||(!this._axes.speed&&!this._axes.turn)){if(this._driving)this._releaseDrive();return;}
      if(!this._driving){this._driving=true;this._el('error').textContent='';this._pulse();}
    }
    _drawSticks(){
      if(!this._el)return;
      for(const stick of this.shadowRoot.querySelectorAll('.stick')){
        const axis=stick.dataset.axis,n=this._axes[axis]||0,px=n*stick.clientWidth*.25;
        stick.classList.toggle('active',n!==0);stick.setAttribute('aria-valuenow',String(Math.round(n*100)));
        stick.querySelector('.knob').style.transform=`translate(calc(-50% + ${axis==='turn'?px:0}px),calc(-50% + ${axis==='speed'?-px:0}px))`;
      }
    }
    async _pulse(){
      if(!this._driving||this._pending||!this._canDrive()||document.hidden)return;
      const max=Math.min(40,Math.max(10,Number(this._state('speed')?.state)||20));
      const v=[Math.round(this._axes.speed*max),Math.round(this._axes.turn*max),Date.now()].join(',');
      this._pending=true;
      try{await this._hass.callService('text','set_value',{entity_id:this._ids.joystick,value:v});}
      catch(e){this._error(e);this._release();}
      finally{
        if(this._stopAfterPending){const entity_id=this._stopAfterPending;this._stopAfterPending=null;await this._hass.callService('button','press',{entity_id}).catch(()=>{});}
        this._pending=false;
        if(this._driving)this._timer=setTimeout(()=>this._pulse(),100);
      }
    }
    _releaseDrive(force=false){
      const was=this._driving;this._driving=false;clearTimeout(this._timer);
      if(was||force){if(this._pending)this._stopAfterPending=this._ids.stop;this._press('stop').catch(()=>{});}
    }
    _release(force=false){
      this._pointers.clear();this._keys.clear();this._axes={speed:0,turn:0};this._releaseDrive(force);this._drawSticks();
    }
    _press(id){
      if(!this._available(id)||!this._hass)return Promise.reject(Error('Steuerung nicht verfügbar'));
      return Promise.resolve(this._hass.callService('button','press',{entity_id:this._ids[id]}));
    }
    _error(e){if(this._el)this._el('error').textContent=e?.message||String(e);}
    _hideCamera(){
      if(!this._el)return;this._el('image').hidden=true;this._el('empty').hidden=false;
      this._el('live').textContent='KAMERA';this._el('live').classList.remove('on');
    }
    _refreshCamera(){
      if(!this._el||document.hidden||!this._available('camera'))return;
      if(this._cameraPending&&Date.now()-this._cameraPending<2500)return;
      const pic=this._state('camera')?.attributes?.entity_picture;
      if(!pic||!pic.startsWith('/')||pic.startsWith('//'))return;
      this._cameraPending=Date.now();
      this._el('image').src=pic+(pic.includes('?')?'&':'?')+'_sumo='+Date.now();
    }
    _update(){
      if(!this._el||!this.config)return;
      const online=this._online();this._el('status').classList.toggle('on',online);
      this._el('connection').textContent=online?'Online':'Offline';
      this._el('battery').textContent=this._available('battery')?this._state('battery').state+' %':'–';
      this._el('posture').textContent=this._available('posture')?this._state('posture').state:'Position –';
      const slider=this._el('speed');slider.disabled=!online||!this._available('speed');
      if(this._available('speed')&&this.shadowRoot.activeElement!==slider){slider.value=this._state('speed').state;this._el('speedLabel').textContent=slider.value+' %';}
      else if(!this._available('speed'))this._el('speedLabel').textContent='–';
      const canDrive=this._canDrive();
      for(const stick of this.shadowRoot.querySelectorAll('.stick'))stick.setAttribute('aria-disabled',String(!canDrive));
      if(!canDrive&&this._driving)this._release();
      for(const [id] of actions)this._el(id).disabled=!online||!this._available(id);
      const maintenance=this._state('wifi_update_status')?.state,detail=this._state('wifi_update_status')?.attributes||{},native=this._state('wifi_scripts')?.attributes||{};
      const busy=['running','checking'].includes(maintenance);
      const installed=detail.installed_version||native.installed_version;
      this._el('installed').textContent=installed&&installed!=='unverified'?installed==='not installed'?'Nicht installiert':installed:'Nicht geprüft';
      this._el('latest').textContent=detail.latest_version||native.latest_version||'–';
      const status=this._el('maintenanceStatus');status.dataset.status=maintenance||'idle';
      const enabled=detail.enabled!==false&&(this._available('wifi_update')||this._available('wifi_scripts')||this._available('wifi_check')||busy);
      status.textContent=maintenance==='failed'?'Fehler: '+(detail.message||'App-Protokoll prüfen.'):maintenance==='success'?(detail.message||'Erfolgreich. Manuell neu starten.'):busy?(detail.message||'Update läuft…')+' ('+(detail.progress||0)+' %)':
        !online?'Sumo ist offline – verbinden, um das WLAN-Update zu prüfen.':!enabled?'In der App enable_maintenance aktivieren und App neu starten.':
        maintenance==='current'?'Aktuelle Version installiert.':maintenance==='available'?'Ein Update ist verfügbar.':detail.message||'Bereit zum Prüfen oder Installieren.';
      const bar=this._el('progress');bar.hidden=!busy;bar.querySelector('i').style.width=Math.max(0,Math.min(100,Number(detail.progress)||0))+'%';
      this._el('wifi_check').disabled=!online||busy||!this._available('wifi_check');
      this._el('wifi_update').disabled=!online||busy||maintenance==='current'||maintenance==='success'||!(this._available('wifi_scripts')||this._available('wifi_update'));
      this._el('wifi_update').querySelector('span').textContent=maintenance==='running'?'Installiere…':maintenance==='current'?'Aktuell':maintenance==='success'?'Installiert':'Update installieren';
      if(!this._available('camera'))this._hideCamera();else if(!this._el('image').getAttribute('src'))this._refreshCamera();
      if(online&&!this._ids.joystick)this._error('Joystick-Entität fehlt. App ab Version 0.2.0 aktualisieren.');
    }
  }
  class Editor extends HTMLElement{
    setConfig(config){this.config={...config};this._render();}
    set hass(hass){this._hass=hass;if(this.picker)this.picker.hass=hass;}
    _render(){
      if(!this.picker){
        this.picker=document.createElement('ha-entity-picker');this.picker.label='Sumo-Verbindungsentität';this.picker.includeDomains=['binary_sensor'];
        this.picker.addEventListener('value-changed',e=>{
          const entity=e.detail?.value;if(!entity)return;this.config={...this.config,entity};
          this.dispatchEvent(new CustomEvent('config-changed',{detail:{config:this.config},bubbles:true,composed:true}));
        });
        this.append(this.picker);
      }
      this.picker.hass=this._hass;this.picker.value=this.config.entity||defaultAnchor;
    }
  }
  if(!customElements.get('parrot-sumo-controller'))customElements.define('parrot-sumo-controller',ParrotSumoController);
  if(!customElements.get('parrot-sumo-controller-editor'))customElements.define('parrot-sumo-controller-editor',Editor);
  window.customCards=window.customCards||[];
  if(!window.customCards.some(x=>x.type==='parrot-sumo-controller'))window.customCards.push({type:'parrot-sumo-controller',name:'Parrot Sumo Controller',description:'Live-Kamera, zwei Joysticks, Tricks und WLAN-Update. Eine Entität auswählen.'});
})();
