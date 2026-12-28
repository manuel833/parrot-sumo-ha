/* Parrot Sumo controller card — uses existing HA MQTT entities only. */
(() => {
  const dirs=['forward','left','right','backward'];
  const tricks=[['posture_standing','Balance','human-handsup'],['posture_jumper','Jumper','arrow-up-bold-box'],['posture_kicker','Kicker','soccer'],['trick_spin','Drehung','rotate-right'],['trick_tap','Klopfen','gesture-tap'],['trick_slow_shake','Wackeln','vibrate'],['trick_metronome','Metronom','metronome'],['trick_ondulation','Welle','wave'],['trick_spiral','Spirale','spiral'],['trick_slalom','Slalom','sine-wave'],['trick_spin_posture','Dreh-Position','rotate-3d-variant'],['trick_spin_jump','Dreh-Sprung','rotate-orbit']];
  const actions=['stop','jump_high','jump_long',...tricks.map(t=>t[0])];
  const labels={forward:'Vorwärts',left:'Links',right:'Rechts',backward:'Rückwärts'};
  const keys={ArrowUp:'forward',ArrowLeft:'left',ArrowRight:'right',ArrowDown:'backward',w:'forward',a:'left',d:'right',s:'backward'};
  class ParrotSumoController extends HTMLElement {
    constructor(){
      super();
      this.attachShadow({mode:'open'});
      this._active=null;this._pending=false;this._timer=null;this._pointer=null;
      this._blur=()=>this._release();this._visibility=()=>{if(document.hidden)this._release();};
      this._keyUp=e=>{if(keys[e.key]===this._active||keys[e.key.toLowerCase()]===this._active)this._release();};
    }
    static getStubConfig(){return {title:'Parrot Sumo'};}
    setConfig(config){
      this._release();
      this.config={title:'Parrot Sumo',camera:'camera.parrot_sumo_camera',battery:'sensor.parrot_sumo_battery',online:'binary_sensor.parrot_sumo_online',speed:'number.parrot_sumo_speed',posture:'sensor.parrot_sumo_posture',
        buttons:Object.fromEntries([...dirs,...actions].map(x=>[x,'button.parrot_sumo_'+x])),...config};
      this.config.buttons={...Object.fromEntries([...dirs,...actions].map(x=>[x,'button.parrot_sumo_'+x])),...(config.buttons||{})};
      this._render();this._update();
    }
    getCardSize(){return 12;}
    connectedCallback(){
      window.addEventListener('blur',this._blur);
      window.addEventListener('keyup',this._keyUp);
      document.addEventListener('visibilitychange',this._visibility);
      this._cameraTimer=setInterval(()=>this._refreshCamera(),1000);
    }
    disconnectedCallback(){
      this._release();clearInterval(this._cameraTimer);
      window.removeEventListener('blur',this._blur);
      window.removeEventListener('keyup',this._keyUp);
      document.removeEventListener('visibilitychange',this._visibility);
    }
    set hass(hass){this._hass=hass;this._update();}
    _state(id){return this._hass?.states?.[id];}
    _available(id){
      const s=this._state(id);
      // HA buttons remain "unknown" until their first press; unavailable is the actual block.
      return !!s&&s.state!=='unavailable'&&(id.startsWith('button.')||s.state!=='unknown');
    }
    _online(){return this._state(this.config?.online)?.state==='on';}
    _render(){
      const dir=(id,icon)=>`<button class="direction ${id}" data-dir="${id}" aria-label="${labels[id]}"><ha-icon icon="mdi:${icon}"></ha-icon><small>${labels[id]}</small></button>`;
      const trick=([id,label,icon])=>`<button id="${id}" type="button"><ha-icon icon="mdi:${icon}"></ha-icon><span>${label}</span></button>`;
      this.shadowRoot.innerHTML=`
        <style>
          :host{display:block;color:var(--primary-text-color);font-family:inherit}
          ha-card{overflow:hidden;padding:18px;border-radius:20px;box-sizing:border-box}
          .header{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:16px}
          .brand{display:flex;align-items:center;gap:11px;min-width:0}
          .robot{display:grid;place-items:center;background:color-mix(in srgb,var(--primary-color) 17%,transparent);color:var(--primary-color);width:42px;height:42px;border-radius:13px;flex-shrink:0}
          h2{font-size:20px;margin:0;font-weight:700;line-height:1.2}.sub{color:var(--secondary-text-color);font-size:12px;margin-top:3px}
          .connection{display:flex;gap:6px;align-items:center;border:1px solid var(--divider-color);border-radius:20px;padding:7px 10px;font-size:12px;font-weight:600;white-space:nowrap}
          .dot{width:8px;height:8px;background:#a0a0a0;border-radius:50%}.connection.on .dot{background:#33be78;box-shadow:0 0 0 4px #33be7820}
          .layout{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr));gap:16px}
          .camera{position:relative;background:#14191c;aspect-ratio:4/3;min-height:180px;border-radius:15px;overflow:hidden;display:grid;place-items:center;color:#fff}
          .camera img{width:100%;height:100%;object-fit:contain;position:absolute;inset:0}.camera img[hidden]{display:none}
          .placeholder{display:grid;justify-items:center;gap:8px;color:#a8b4bc;font-size:13px;text-align:center;padding:20px}
          .placeholder ha-icon{--mdc-icon-size:38px}.placeholder[hidden]{display:none}
          .camlabel{position:absolute;top:10px;left:10px;background:#10171bc9;color:white;font-size:11px;font-weight:600;padding:5px 8px;border-radius:6px}
          .telemetry{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}
          .stat{background:var(--secondary-background-color);border-radius:12px;padding:12px;min-width:0}
          .stat-label{color:var(--secondary-text-color);font-size:11px;display:flex;align-items:center;gap:5px}.stat-label ha-icon{--mdc-icon-size:16px}
          .stat-value{margin-top:5px;font-weight:700;font-size:20px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.stat-value.small{font-size:15px;padding-top:4px}
          .controls{display:flex;flex-direction:column;gap:13px;min-width:0}.speed{border:1px solid var(--divider-color);border-radius:14px;padding:12px}
          .speed-head{display:flex;justify-content:space-between;align-items:center;font-size:13px;font-weight:600}.speed-val{font-size:20px;font-variant-numeric:tabular-nums;color:var(--primary-color)}
          input[type=range]{width:100%;accent-color:var(--primary-color);margin:10px 0 2px;box-sizing:border-box}.range{display:flex;justify-content:space-between;color:var(--secondary-text-color);font-size:10px}
          .pad{display:grid;grid-template-columns:repeat(3,1fr);grid-template-areas:". forward ." "left stop right" ". backward .";gap:7px;max-width:330px;width:100%;align-self:center;touch-action:none;user-select:none;outline:none}
          button{font:inherit;cursor:pointer;border:1px solid var(--divider-color);border-radius:13px;background:var(--secondary-background-color);color:var(--primary-text-color);transition:background .1s,transform .1s;touch-action:none;user-select:none;-webkit-touch-callout:none}
          button:focus-visible,.pad:focus-visible{outline:2px solid var(--primary-color);outline-offset:3px}button:disabled{opacity:.42;cursor:not-allowed}
          .direction{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;min-height:76px;padding:5px}
          .direction ha-icon{--mdc-icon-size:30px;color:var(--primary-color)}.direction small{font-size:10px;font-weight:600}
          .direction.active{background:var(--primary-color);color:var(--text-primary-color,#fff);transform:scale(.97)}.direction.active ha-icon{color:inherit}
          .forward{grid-area:forward}.left{grid-area:left}.right{grid-area:right}.backward{grid-area:backward}
          .stop{grid-area:stop;background:#be2839;border-color:#be2839;color:white;font-size:12px;font-weight:800;display:grid;place-content:center;justify-items:center;gap:4px;min-height:76px}.stop ha-icon{--mdc-icon-size:28px}.stop:active{background:#96202e}
          .jump{display:grid;grid-template-columns:1fr 1fr;gap:8px}.jump button{min-height:43px;display:flex;justify-content:center;align-items:center;gap:6px;font-size:12px;font-weight:600;padding:7px}.jump ha-icon{--mdc-icon-size:19px;color:var(--primary-color)}
          .trick-section{border-top:1px solid var(--divider-color);padding-top:15px;margin-top:16px}
          .trick-section h3{margin:0 0 9px;font-size:15px}.trick-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}
          .trick-grid button{min-height:54px;padding:8px 4px;display:grid;place-items:center;gap:4px;font-size:11px;font-weight:600;line-height:1.2}
          .trick-grid ha-icon{--mdc-icon-size:24px;color:var(--primary-color)}
          .help{margin:0;color:var(--secondary-text-color);text-align:center;font-size:11px;line-height:1.5}.error{color:var(--error-color,#c63040);min-height:0;font-size:12px;text-align:center}.error:empty{display:none}
          @media(max-width:350px){ha-card{padding:10px}.direction,.stop{min-height:64px}.header h2{font-size:17px}.jump button{font-size:11px}}
        </style>
        <ha-card>
          <div class="header"><div class="brand"><div class="robot"><ha-icon icon="mdi:robot"></ha-icon></div><div><h2 id="title"></h2><div class="sub">Fernsteuerung</div></div></div><div id="connection" class="connection"><i class="dot"></i><span>Offline</span></div></div>
          <div class="layout">
            <section><div class="camera"><img id="image" alt="Sumo Kamerabild" hidden><div class="placeholder" id="placeholder"><ha-icon icon="mdi:video-off-outline"></ha-icon><span>Kamera nicht verfügbar</span></div><div class="camlabel">KAMERA</div></div>
              <div class="telemetry"><div class="stat"><div class="stat-label"><ha-icon icon="mdi:battery"></ha-icon>Akku</div><div class="stat-value" id="battery">–</div></div><div class="stat"><div class="stat-label"><ha-icon icon="mdi:robot-outline"></ha-icon>Position</div><div class="stat-value small" id="posture">–</div></div></div>
            </section>
            <section class="controls">
              <div class="speed"><div class="speed-head"><span>Geschwindigkeit</span><strong class="speed-val" id="speedLabel">–</strong></div><input id="speed" type="range" min="10" max="40" step="5" value="20" aria-label="Geschwindigkeit"><div class="range"><span>10 %</span><span>40 %</span></div></div>
              <div class="pad" id="pad" tabindex="0" aria-label="Steuerkreuz, Pfeiltasten oder WASD">${dir('forward','arrow-up-bold')}${dir('left','arrow-left-bold')}<button class="stop" id="stop" aria-label="Sofort stoppen"><ha-icon icon="mdi:stop-circle-outline"></ha-icon>STOP</button>${dir('right','arrow-right-bold')}${dir('backward','arrow-down-bold')}</div>
              <div class="jump"><button id="jump_high"><ha-icon icon="mdi:arrow-up-bold-box-outline"></ha-icon>Hochsprung</button><button id="jump_long"><ha-icon icon="mdi:arrow-right-bold-box-outline"></ha-icon>Weitsprung</button></div>
              <p class="help">Gedrückt halten zum Fahren · Loslassen zum Stoppen<br>Am PC: Steuerkreuz fokussieren, Pfeiltasten / WASD</p><div class="error" id="error" role="status"></div>
            </section>
          </div>
          <div class="trick-section"><h3>Positionen</h3><div class="trick-grid">${tricks.slice(0,3).map(trick).join('')}</div></div>
          <div class="trick-section"><h3>Tricks</h3><div class="trick-grid">${tricks.slice(3).map(trick).join('')}</div></div>
        </ha-card>`;
      this._el=id=>this.shadowRoot.getElementById(id);
      this._el('title').textContent=this.config.title;
      for(const b of this.shadowRoot.querySelectorAll('[data-dir]')){
        b.addEventListener('pointerdown',e=>{if(e.button!==0||b.disabled)return;e.preventDefault();b.focus();b.setPointerCapture(e.pointerId);this._pointer=e.pointerId;this._start(b.dataset.dir);});
        for(const ev of ['pointerup','pointercancel','lostpointercapture'])b.addEventListener(ev,e=>{if(this._pointer===e.pointerId)this._release();});
        b.addEventListener('pointermove',e=>{if(this._pointer!==e.pointerId)return;const r=b.getBoundingClientRect();if(e.clientX<r.left-12||e.clientX>r.right+12||e.clientY<r.top-12||e.clientY>r.bottom+12)this._release();});
        b.addEventListener('contextmenu',e=>e.preventDefault());
        b.addEventListener('click',e=>{if(e.detail===0&&!this._active&&!b.disabled){this._start(b.dataset.dir);setTimeout(()=>this._release(),220);}});
      }
      this._el('pad').addEventListener('keydown',e=>{const d=keys[e.key]||keys[e.key.toLowerCase()];if(d){e.preventDefault();if(!e.repeat&&!this._active)this._start(d);}else if(e.key==='Escape'||(e.key===' '&&e.target===this._el('pad'))){e.preventDefault();this._release(true);}});
      this._el('pad').addEventListener('focusout',e=>{if(!this._el('pad').contains(e.relatedTarget))this._release();});
      this._el('stop').addEventListener('click',()=>this._release(true));
      for(const id of ['jump_high','jump_long'])this._el(id).addEventListener('click',()=>{if(this._active||this._pending)return;if(window.confirm('Sprung wirklich auslösen? Nur bei freier Umgebung und intaktem Akku.'))this._press(id).catch(e=>this._error(e));});
      for(const [id,label] of tricks)this._el(id).addEventListener('click',()=>{
        if(this._active||this._pending||!this._available(this.config.buttons[id]))return;
        if(!window.confirm(label+' auslösen? Nur bei freier Umgebung und intaktem Akku.'))return;
        this._press(id).catch(e=>this._error(e));
      });
      this._el('speed').addEventListener('input',e=>{this._el('speedLabel').textContent=e.target.value+' %';});
      this._el('speed').addEventListener('change',e=>{if(this._available(this.config.speed))this._hass.callService('number','set_value',{entity_id:this.config.speed,value:Number(e.target.value)}).catch(e=>this._error(e));});
      this._el('image').addEventListener('load',()=>{if(!this._available(this.config.camera))return;this._el('image').hidden=false;this._el('placeholder').hidden=true;});
      this._el('image').addEventListener('error',()=>{this._el('image').hidden=true;this._el('placeholder').hidden=false;});
    }
    _error(e){if(this._el)this._el('error').textContent=e?.message||String(e);}
    _update(){
      if(!this._el||!this.config)return;
      const online=this._online();const connection=this._el('connection');
      connection.classList.toggle('on',online);connection.querySelector('span').textContent=online?'Verbunden':'Offline';
      const bat=this._state(this.config.battery);this._el('battery').textContent=this._available(this.config.battery)?bat.state+' %':'–';
      this._el('posture').textContent=this._available(this.config.posture)?this._state(this.config.posture).state:'–';
      const speed=this._el('speed');
      speed.disabled=!online||!this._available(this.config.speed);
      if(this._available(this.config.speed)&&this.shadowRoot.activeElement!==speed){speed.value=this._state(this.config.speed).state;this._el('speedLabel').textContent=speed.value+' %';}
      else if(!this._available(this.config.speed))this._el('speedLabel').textContent='–';
      for(const b of this.shadowRoot.querySelectorAll('[data-dir]')){b.disabled=!online||!this._available(this.config.buttons[b.dataset.dir]);b.classList.toggle('active',this._active===b.dataset.dir);}
      for(const id of actions)this._el(id).disabled=!online||!this._available(this.config.buttons[id]);
      if(this._active&&(!online||!this._available(this.config.buttons[this._active])))this._release();
      if(!this._available(this.config.camera)){this._el('image').hidden=true;this._el('placeholder').hidden=false;}
      else if(!this._el('image').getAttribute('src'))this._refreshCamera();
    }
    _refreshCamera(){
      if(!this._el||!this._available(this.config?.camera)||document.hidden)return;
      const pic=this._state(this.config.camera)?.attributes?.entity_picture;
      if(!pic||!pic.startsWith('/'))return;
      this._el('image').src=pic+(pic.includes('?')?'&':'?')+'_sumo='+Date.now();
    }
    _press(id){
      const entity=this.config.buttons[id];
      if(!this._available(entity))return Promise.reject(new Error('Steuerung nicht verfügbar'));
      return Promise.resolve(this._hass.callService('button','press',{entity_id:entity}));
    }
    _start(dir){
      if(this._active||this._pending||!this._online()||!this._available(this.config.buttons[dir]))return;
      this._el('error').textContent='';this._active=dir;this._update();this._pulse();
    }
    async _pulse(){
      if(!this._active||this._pending||document.hidden)return;
      const dir=this._active;this._pending=true;
      try{await this._press(dir);}
      catch(e){this._error(e);this._release();}
      finally{
        this._pending=false;
        if(this._active===dir)this._timer=setTimeout(()=>this._pulse(),180);
        else if(!this._active)this._press('stop').catch(()=>{});
      }
    }
    _release(force=false){
      const was=this._active;this._active=null;this._pointer=null;clearTimeout(this._timer);
      if((was||force)&&this.config&&this._hass)this._press('stop').catch(e=>this._error(e));
      if(was)this._update();
    }
  }
  if(!customElements.get('parrot-sumo-controller'))customElements.define('parrot-sumo-controller',ParrotSumoController);
  window.customCards=window.customCards||[];
  if(!window.customCards.some(x=>x.type==='parrot-sumo-controller'))window.customCards.push({type:'parrot-sumo-controller',name:'Parrot Sumo Controller',description:'Fernsteuerung mit Kamera, Steuerkreuz, Positionen und Tricks'});
})();
