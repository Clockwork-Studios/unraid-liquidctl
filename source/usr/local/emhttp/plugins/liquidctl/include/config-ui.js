/* Visual editor for the existing line-oriented liquidctl startup configuration. */
(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LiquidctlUI = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';

  const allowedOrientations = [0, 90, 180, 270];
  const whole = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
  const number = value => String(value).trim() === '' ? NaN : Number(value);

  function parseLine(line) {
    const text = line.trim();
    if (!text || text.startsWith('#')) return null;
    if (/^initialize\s+all$/.test(text)) return {kind:'initialize'};
    const speed = /^set\s+(fan|pump)\s+speed\s+([\d\s]+)$/.exec(text);
    if (speed) {
      const values = speed[2].trim().split(/\s+/).map(Number);
      const base = {kind:'speed', channel:speed[1]};
      const model = values.length === 1 ? {...base, mode:'fixed', percent:values[0]} :
        values.length % 2 === 0 ? {...base, mode:'curve', points:values.reduce((arr,n,i) => {
          if (i % 2 === 0) arr.push([n,values[i+1]]);
          return arr;
        }, [])} : null;
      if (model && !validate(model)) return model;
    }
    const lcd = /^set\s+lcd\s+screen\s+(orientation|brightness)\s+(\d+)$/.exec(text);
    if (lcd) {
      const model = {kind:lcd[1], value:Number(lcd[2])};
      if (!validate(model)) return model;
    }
    return {kind:'raw', text:line};
  }
  function validate(m) {
    if (!m) return 'Invalid command.';
    if (m.kind === 'speed') {
      if (!['fan','pump'].includes(m.channel)) return 'Choose a supported channel.';
      if (m.mode === 'fixed') return whole(m.percent,0,100) ? '' : 'Enter an integer percentage from 0 to 100.';
      if (m.mode !== 'curve' || !Array.isArray(m.points) || m.points.length < 2) return 'Add at least two curve points.';
      if (m.points.some(p => !whole(p[0],0,100) || !whole(p[1],0,100))) return 'Temperatures and duties must be integers from 0 to 100.';
      if (m.points.some((p,i) => i && p[0] <= m.points[i-1][0])) return 'Temperatures must increase strictly.';
      return '';
    }
    if (m.kind === 'orientation') return allowedOrientations.includes(m.value) ? '' : 'Choose 0°, 90°, 180° or 270°.';
    if (m.kind === 'brightness') return whole(m.value,0,100) ? '' : 'Enter a brightness from 0 to 100.';
    return m.kind === 'initialize' || m.kind === 'raw' ? '' : 'Unsupported command.';
  }
  function serialize(m) {
    const error = validate(m);
    if (error) throw new Error(error);
    switch(m.kind) {
      case 'initialize': return 'initialize all';
      case 'speed': return 'set '+m.channel+' speed '+(m.mode === 'fixed' ? m.percent : m.points.flat().join(' '));
      case 'orientation': case 'brightness': return 'set lcd screen '+m.kind+' '+m.value;
      case 'raw': return m.text;
      default: throw new Error('Unsupported command.');
    }
  }
  function appendLine(text,line) {
    return text ? text+(text.endsWith('\n') ? '' : '\n')+line : line;
  }
  function replaceLine(text,index,line) {
    const lines=text.split('\n');
    if(index<0 || index>=lines.length) throw new Error('Invalid command index.');
    if(line === null) lines.splice(index,1); else lines[index]=line;
    return lines.join('\n');
  }
  function preset(kind) {
    if(kind==='fan' || kind==='pump') return {kind:'speed',channel:kind,mode:'fixed',percent:100};
    if(kind==='initialize') return {kind};
    if(kind==='orientation') return {kind,value:0};
    if(kind==='brightness') return {kind,value:50};
    throw new Error('Unsupported preset.');
  }
  function mount(container) {
    if(!container || container.dataset.lcMounted) return;
    container.dataset.lcMounted='1';
    const doc=container.ownerDocument;
    const find = selector => container.querySelector(selector);
    const raw=find('#startupCommands'), cards=find('#lcCards'), output=find('#liquidctlOutput'),
      enabled=find('[name="ENABLED"]'), args=find('[name="EXTRA_ARGS"]'),
      dirty=find('#lcDirty'), save=find('#lcSave'), run=find('#lcRun'),
      refresh=find('#lcRefresh'), devices=find('#lcDevices');
    let saved=snapshot(), busy=false, invalid=new Set();
    function snapshot() { return JSON.stringify([enabled.value,args.value,raw.value]); }
    function el(tag,text,cls) {
      const node=doc.createElement(tag);
      if(text!==undefined) node.textContent=text;
      if(cls) node.className=cls;
      return node;
    }
    function button(text,fn) {
      const node=el('button',text);node.type='button';node.addEventListener('click',fn);return node;
    }
    function input(value,min,max,type='number') {
      const node=el('input');node.type=type;node.min=min;node.max=max;node.step='1';node.value=value;return node;
    }
    function label(text,child) {
      const node=el('label',text);node.append(child);return node;
    }
    function select(values,current) {
      const node=el('select');
      values.forEach(([value,text])=>{const option=el('option',text);option.value=value;node.append(option);});
      node.value=current;return node;
    }
    function state() {
      const changed=snapshot()!==saved;
      dirty.textContent=invalid.size?'Fix invalid fields before saving.':changed?'Unsaved changes':'Configuration saved';
      save.disabled=busy||invalid.size>0||!changed;
      run.disabled=busy||invalid.size>0||changed;
      refresh.disabled=busy;
    }
    function plot(points) {
      const ns='http://www.w3.org/2000/svg';
      const svg=doc.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 300 130');
      svg.setAttribute('class','lc-plot');svg.setAttribute('role','img');
      svg.setAttribute('aria-label','Cooling curve: temperature in degrees Celsius against duty percentage');
      const temperatures=points.map(p=>p[0]).filter(t=>whole(t,0,100));
      const min=temperatures.length?Math.max(0,Math.floor(Math.min(...temperatures)/10)*10-10):0;
      const max=temperatures.length?Math.min(100,Math.ceil(Math.max(...temperatures)/10)*10+10):100;
      const x=t=>28+((t-min)/(max-min||1))*260, y=p=>108-(p/100)*92;
      function shape(tag,attrs,text) {
        const item=doc.createElementNS(ns,tag);
        Object.entries(attrs).forEach(([k,v])=>item.setAttribute(k,v));
        if(text!==undefined)item.textContent=text;
        svg.append(item);return item;
      }
      [0,25,50,75,100].forEach(p=>{
        shape('line',{x1:28,y1:y(p),x2:288,y2:y(p),stroke:'currentColor','stroke-opacity':'.18'});
        shape('text',{x:24,y:y(p)+3,'text-anchor':'end','font-size':9,fill:'currentColor'},p+'%');
      });
      for(let t=min;t<=max;t+=Math.max(5,Math.ceil((max-min)/50)*10))shape('text',{x:x(t),y:124,'text-anchor':'middle','font-size':9,fill:'currentColor'},t+'°');
      if(points.every(p=>whole(p[0],0,100)&&whole(p[1],0,100))) {
        shape('polyline',{points:points.map(p=>x(p[0])+','+y(p[1])).join(' '),fill:'none',stroke:'#2e9bc8','stroke-width':2.5,'stroke-linejoin':'round'});
        points.forEach(p=>shape('circle',{cx:x(p[0]),cy:y(p[1]),r:3.5,fill:'#2e9bc8'}));
      }
      return svg;
    }
    function render() {
      cards.replaceChildren();invalid.clear();
      raw.value.split('\n').forEach((line,index)=>{
        const model=parseLine(line);
        if(!model)return;
        const card=el('section',undefined,'lc-card');
        const header=el('header');
        const title=model.kind==='speed'?(model.channel==='fan'?'Fan speed':'Pump speed'):
          ({initialize:'Initialize devices',orientation:'LCD orientation',brightness:'LCD brightness',raw:'Advanced command'})[model.kind];
        header.append(el('h4',title),button('Remove',()=>{
          if(invalid.size){output.textContent='Fix invalid fields or edit the raw commands before removing commands.';return;}
          raw.value=replaceLine(raw.value,index,null);render();
        }));
        card.append(header);
        const body=el('div'),error=el('p','','lc-error');
        error.setAttribute('role','alert');
        card.append(body,error);
        function update() {
          const problem=validate(model);
          if(problem){invalid.add(index);error.textContent=problem;}
          else {
            invalid.delete(index);error.textContent='';
            raw.value=replaceLine(raw.value,index,serialize(model));
          }
          state();return !problem;
        }
        function drawFields() {
          body.replaceChildren();
          if(model.kind==='raw'){
            body.append(el('p',model.text,'lc-raw'),button('Edit in advanced editor',()=>{find('#lcAdvanced').open=true;raw.focus();}));return;
          }
          if(model.kind==='initialize'){
            body.append(el('p','Initialize all selected devices before applying other commands.'));return;
          }
          const fields=el('div',undefined,'lc-fields');
          if(model.kind==='speed'){
            const mode=select([['fixed','Fixed duty'],['curve','Temperature curve']],model.mode);
            mode.addEventListener('change',()=>{
              model.mode=mode.value;
              if(model.mode==='curve'&&!model.points)model.points=[[20,100],[40,100]];
              if(model.mode==='fixed'&&model.percent===undefined)model.percent=100;
              update();drawFields();
            });
            fields.append(label('Mode ',mode));body.append(fields);
            if(model.mode==='fixed'){
              const n=input(model.percent,0,100),slider=input(model.percent,0,100,'range');
              slider.setAttribute('aria-label',title+' percentage');
              const f=el('div',undefined,'lc-fields');
              f.append(label('Duty % ',n),slider);body.append(f);
              n.addEventListener('input',()=>{model.percent=number(n.value);if(whole(model.percent,0,100))slider.value=model.percent;update();});
              slider.addEventListener('input',()=>{n.value=slider.value;model.percent=number(slider.value);update();});
            }else{
              let graph=plot(model.points);body.append(graph);
              function renderGraph(){const newGraph=plot(model.points);graph.replaceWith(newGraph);graph=newGraph;}
              const table=el('table',undefined,'lc-curve'),thead=el('thead'),hr=el('tr'),tbody=el('tbody');
              ['Temperature °C','Duty %',''].forEach(t=>hr.append(el('th',t)));thead.append(hr);table.append(thead,tbody);
              model.points.forEach((point,i)=>{
                const tr=el('tr'),t=input(point[0],0,100),p=input(point[1],0,100);
                t.setAttribute('aria-label','Point '+(i+1)+' temperature');p.setAttribute('aria-label','Point '+(i+1)+' duty');
                t.addEventListener('input',()=>{point[0]=number(t.value);update();renderGraph();});
                p.addEventListener('input',()=>{point[1]=number(p.value);update();renderGraph();});
                const remove=button('−',()=>{model.points.splice(i,1);update();drawFields();});
                remove.setAttribute('aria-label','Remove point '+(i+1));remove.disabled=model.points.length<=2;
                [t,p,remove].forEach(node=>{const td=el('td');td.append(node);tr.append(td);});tbody.append(tr);
              });
              body.append(table,button('Add point',()=>{
                const last=model.points[model.points.length-1];
                model.points.push([last[0]<100?Math.min(last[0]+5,100):last[0],last[1]]);
                update();drawFields();
              }));
            }
          }else if(model.kind==='orientation'){
            const rotation=select(allowedOrientations.map(n=>[n,n+'°']),model.value);
            rotation.addEventListener('change',()=>{model.value=number(rotation.value);update();});
            fields.append(label('Rotation ',rotation));body.append(fields);
          }else if(model.kind==='brightness'){
            const n=input(model.value,0,100),slider=input(model.value,0,100,'range');
            slider.setAttribute('aria-label','LCD brightness percentage');
            fields.append(label('Brightness % ',n),slider);body.append(fields);
            n.addEventListener('input',()=>{model.value=number(n.value);if(whole(model.value,0,100))slider.value=model.value;update();});
            slider.addEventListener('input',()=>{n.value=slider.value;model.value=number(slider.value);update();});
          }
        }
        drawFields();cards.append(card);
      });
      if(!cards.children.length)cards.append(el('p','No active startup commands. Add a command below or use the advanced editor.'));
      state();
    }
    function request(action,data={}) {
      return new Promise((resolve,reject)=>{
        const payload={...data,action};
        if(typeof window.csrf_token==='string')payload.csrf_token=window.csrf_token;
        window.jQuery.ajax({url:'/plugins/liquidctl/include/execute.php',method:'POST',data:payload,dataType:'text'})
          .done(resolve).fail(xhr=>reject(new Error(xhr.responseText||'Request failed.')));
      });
    }
    async function scan() {
      busy=true;state();devices.replaceChildren(el('p','Reading detected devices and status…'));
      try {
        const list=JSON.parse(await request('devices'));
        if(!Array.isArray(list))throw new Error('Unable to parse device list.');
        let values=[],statusError='';
        if(list.length){
          try {values=JSON.parse(await request('status'));if(!Array.isArray(values))throw new Error('Unexpected status response.');}
          catch(e){statusError=e.message;values=[];}
        }
        devices.replaceChildren();
        if(!list.length)devices.append(el('p','No compatible liquidctl devices detected.'));
        list.forEach(device=>{
          const panel=el('section',undefined,'lc-device');
          panel.append(el('h4',device.description||'Liquidctl device'));
          panel.append(el('small',[device.driver,device.bus].filter(Boolean).join(' · ')));
          const metricGrid=el('div',undefined,'lc-metrics');
          const match=values.find(v=>v.address===device.address&&v.bus===device.bus);
          if(match&&Array.isArray(match.status)){
            match.status.forEach(item=>{
              const metric=el('div',undefined,'lc-metric');
              metric.append(el('small',item.key),el('strong',String(item.value)+' '+(item.unit||'')));
              metricGrid.append(metric);
            });
          }
          if(metricGrid.children.length)panel.append(metricGrid);
          else panel.append(el('p','No current telemetry available.'));
          devices.append(panel);
        });
        if(statusError)devices.append(el('p','Status could not be read: '+statusError,'lc-error'));
        if(list.length>1)devices.append(el('p','Multiple devices detected. Use Global device arguments or the advanced editor to select the intended device(s).','lc-hint'));
      } catch(e){devices.replaceChildren(el('p','Device scan failed: '+e.message,'lc-error'));}
      finally {busy=false;state();}
    }
    enabled.addEventListener('change',state);args.addEventListener('input',state);raw.addEventListener('input',render);
    find('#lcAdd').addEventListener('click',()=>{
      if(invalid.size){output.textContent='Fix invalid fields before adding commands.';return;}
      raw.value=appendLine(raw.value,serialize(preset(find('#lcAddKind').value)));render();
    });
    refresh.addEventListener('click',scan);
    save.addEventListener('click',async()=>{
      if(invalid.size||busy)return;
      const pending=snapshot();busy=true;state();output.textContent='Saving…';
      try {output.textContent=await request('save',{ENABLED:enabled.value,EXTRA_ARGS:args.value,STARTUP_COMMANDS:raw.value});saved=pending;}
      catch(e){output.textContent=e.message;}
      finally{busy=false;state();}
    });
    run.addEventListener('click',async()=>{
      if(busy||invalid.size||snapshot()!==saved)return;
      if(!window.confirm('Apply the saved startup commands to the physical cooling device(s) now?'))return;
      busy=true;state();output.textContent='Running saved commands…';
      try {output.textContent=await request('apply');}catch(e){output.textContent=e.message;}
      finally{busy=false;state();}
    });
    render();
  }
  return {parseLine,validate,serialize,appendLine,replaceLine,preset,mount};
});
