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

  const namePattern=/^[a-zA-Z0-9_-]+$/;
  const optionValues=new Set(['-m','--match','-n','--pick','-d','--device','--vendor','--product','--release','--serial','--bus','--address','--usb-port','--speed','--time-per-color','--time-off','--alert-threshold','--alert-color','--direction','--start-led','--maximum-leds','--pump-mode','--fan-mode','--temperature-sensor','--unsafe']);
  const optionFlags=new Set(['-v','--verbose','-g','--debug','--json','--single-12v-ocp','--legacy-690lc','--non-volatile','--direct-access']);
  const colorPattern=/^(?:0x)?[0-9a-fA-F]{6}$|^(?:rgb|hsv|hsl)\([\d.,%\s+-]+\)$/i;
  // Parse literal shell words only. Preserve shell expansions, comments and
  // unsupported syntax in the raw editor instead of silently changing them.
  function words(text) {
    let result=[],token='',quote='',begun=false;
    for(let i=0;i<text.length;i++){
      const c=text[i];
      if(quote){
        if(c===quote){quote='';continue;}
        if(quote==='"'&&(c==='$'||c==='\x60'))throw new Error('Shell expansion');
        if(quote==='"'&&c==='\\'){
          const next=text[++i];if(next===undefined)throw new Error('Unclosed escape');
          if(!['"','\\','$','\x60'].includes(next))token+='\\';
          token+=next;continue;
        }
        token+=c;continue;
      }
      if(/\s/.test(c)){if(begun){result.push(token);token='';begun=false;}continue;}
      if(c==="'"||c==='"'){quote=c;begun=true;continue;}
      if(c==='\\'){if(++i>=text.length)throw new Error('Unclosed escape');token+=text[i];begun=true;continue;}
      if(/[;$\x60|&<>*?\[\]{}()#]/.test(c))throw new Error('Shell syntax');
      token+=c;begun=true;
    }
    if(quote)throw new Error('Unclosed quote');
    if(begun)result.push(token);
    return result;
  }
  function quoteWord(w) {
    w=String(w);
    return /^[a-zA-Z0-9_./+=,:@%-]+$/.test(w)?w:"'"+w.replace(/'/g,"'\\''")+"'";
  }
  function optionTokens(input, offset=0) {
    const out=[];let i=offset;
    while(i<input.length&&input[i].startsWith('-')){
      const t=input[i],eq=t.indexOf('='),k=eq===-1?t:t.slice(0,eq);
      if(optionFlags.has(k)&&eq===-1){out.push(t);i++;continue;}
      if(optionValues.has(k)){
        if(eq>=0){if(!t.slice(eq+1))throw new Error('Missing option value');out.push(t);i++;continue;}
        if(i+1>=input.length || input[i+1].startsWith('-'))throw new Error('Missing option value');
        out.push(t,input[i+1]);i+=2;continue;
      }
      break;
    }
    return {out,next:i};
  }
  function validateOptions(options) {
    if(!options)return '';
    if(/[\r\n\x00]/.test(options))return 'Options cannot contain line breaks.';
    try {const tokens=words(options),parsed=optionTokens(tokens);return parsed.next===tokens.length?'':'Unrecognized option. Use the advanced editor for custom syntax.';}
    catch{return 'Enter complete, quoted option arguments.';}
  }
  function parseLine(line) {
    const text=line.trim();
    if(!text||text.startsWith('#'))return null;
    const raw={kind:'raw',text:line};
    try{
      const tokens=words(text);
      if(tokens.length===1&&['--version','--help'].includes(tokens[0]))return {kind:'diagnostic',command:tokens[0]};
      const leading=optionTokens(tokens);
      const remaining=tokens.slice(leading.next);
      const end=remaining.findIndex((v,i)=>i>0&&(v.startsWith('--')||/^-[a-z]$/.test(v)));
      const cmd=end<0?remaining:remaining.slice(0,end);
      const trailing=end<0?{out:[],next:0}:optionTokens(remaining,end);
      if(end>=0&&trailing.next!==remaining.length)return raw;
      const opts=[...leading.out,...trailing.out].map(quoteWord).join(' ');
      let model=null;
      if(cmd[0]==='initialize'&&(cmd.length===1||cmd.length===2&&cmd[1]==='all'))model={kind:'initialize',all:cmd[1]==='all'};
      else if(['list','status'].includes(cmd[0])&&cmd.length===1)model={kind:'diagnostic',command:cmd[0]};
      else if(cmd[0]==='set'&&namePattern.test(cmd[1]||'')){
        const [,channel,type,...rest]=cmd;
        if(type==='speed'&&rest.length&&rest.every(v=>/^\d+$/.test(v))){
          const values=rest.map(Number),base={kind:'speed',channel};
          model=values.length===1?{...base,mode:'fixed',percent:values[0]}:
          values.length%2===0?{...base,mode:'curve',points:values.reduce((arr,n,i)=>{if(i%2===0)arr.push([n,values[i+1]]);return arr;},[])}:null;
        }else if(type==='color'&&rest.length>=1)model={kind:'color',channel,mode:rest[0],colors:rest.slice(1)};
        else if(type==='screen'&&rest.length>=1&&rest.length<=2){
          if(channel==='lcd'&&['orientation','brightness'].includes(rest[0])&&/^\d+$/.test(rest[1]||''))model={kind:rest[0],value:Number(rest[1])};
          else if(!['orientation','brightness'].includes(rest[0]))model={kind:'screen',channel,mode:rest[0],value:rest[1]||''};
        }
      }
      if(model&&opts)model.options=opts;
      return model&&!validate(model)?model:raw;
    }catch{return raw;}
  }
  function validate(m) {
    if(!m)return 'Invalid command.';
    const optionError=validateOptions(m.options);
    if(optionError)return optionError;
    if(['speed','color','screen'].includes(m.kind)&&!namePattern.test(m.channel||''))return 'Enter a valid channel name (letters, digits, hyphens or underscores).';
    if(m.kind==='speed'){
      const min=m.channel==='pump'?20:0;
      if(m.mode==='fixed')return whole(m.percent,min,100)?'':'Enter an integer duty from '+min+' to 100%.';
      if(m.mode!=='curve'||!Array.isArray(m.points)||m.points.length<2)return 'Add at least two curve points.';
      if(m.points.some(p=>!whole(p[0],0,100)||!whole(p[1],min,100)))return 'Temperatures must be 0–100°C and duties '+min+'–100%.';
      if(m.points.some((p,i)=>i&&p[0]<=m.points[i-1][0]))return 'Temperatures must increase strictly.';
      return '';
    }
    if(m.kind==='color'){
      if(!namePattern.test(m.mode||''))return 'Enter a valid lighting mode.';
      if(!Array.isArray(m.colors)||m.colors.length>40||m.colors.some(c=>!colorPattern.test(c)))return 'Use hex RGB or rgb(), hsv(), hsl() colour values.';
      if(m.mode==='fixed'&&!m.colors.length)return 'Fixed lighting requires a colour.';
      if(m.mode==='off'&&m.colors.length)return 'Off mode does not take colours.';
      return '';
    }
    if(m.kind==='screen'){
      if(!namePattern.test(m.mode||''))return 'Enter a valid screen mode.';
      if(/[\r\n\x00]/.test(m.value||''))return 'Screen value must be a single line.';
      if(['static','gif'].includes(m.mode)&&!m.value)return 'Choose an image or GIF path.';
      if(m.mode==='liquid'&&m.value)return 'Liquid temperature mode does not take a value.';
      if(m.mode==='brightness'&&(!/^\d+$/.test(m.value)||!whole(Number(m.value),0,100)))return 'Enter a brightness from 0 to 100.';
      if(m.mode==='orientation'&&(!/^\d+$/.test(m.value)||!allowedOrientations.includes(Number(m.value))))return 'Choose 0°, 90°, 180° or 270°.';
      return '';
    }
    if(m.kind==='diagnostic')return ['list','status','--version','--help'].includes(m.command)?'':'Choose a diagnostic command.';
    if(m.kind==='orientation')return allowedOrientations.includes(m.value)?'':'Choose 0°, 90°, 180° or 270°.';
    if(m.kind==='brightness')return whole(m.value,0,100)?'':'Enter a brightness from 0 to 100.';
    return m.kind==='initialize'||m.kind==='raw'?'':'Unsupported command.';
  }
  function serialize(m) {
    const error=validate(m);
    if(error)throw new Error(error);
    const prefix=m.options?words(m.options).map(quoteWord).join(' ')+' ':'';
    switch(m.kind){
      case 'initialize':return prefix+'initialize'+(m.all===false?'':' all');
      case 'speed':return prefix+'set '+m.channel+' speed '+(m.mode==='fixed'?m.percent:m.points.flat().join(' '));
      case 'color':return prefix+'set '+m.channel+' color '+m.mode+(m.colors.length?' '+m.colors.map(quoteWord).join(' '):'');
      case 'screen':return prefix+'set '+m.channel+' screen '+m.mode+(m.value?' '+quoteWord(m.value):'');
      case 'diagnostic':return prefix+m.command;
      case 'orientation':case 'brightness':return prefix+'set lcd screen '+m.kind+' '+m.value;
      case 'raw':return m.text;
      default:throw new Error('Unsupported command.');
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
    if(['fan','pump','speed'].includes(kind))return {kind:'speed',channel:kind==='speed'?'fan':kind,mode:'fixed',percent:100};
    if(kind==='initialize')return {kind,all:true};
    if(kind==='orientation')return {kind,value:0};
    if(kind==='brightness')return {kind,value:50};
    if(kind==='color')return {kind,channel:'external',mode:'fixed',colors:['ffffff']};
    if(kind==='screen')return {kind,channel:'lcd',mode:'liquid',value:''};
    if(['list','status','--version','--help'].includes(kind))return {kind:'diagnostic',command:kind};
    throw new Error('Unsupported preset.');
  }
  // Liquid-temperature presets from OpenKraken curves.py (MIT).
  const profiles={
    silent:{pump:[[20,40],[34,50],[40,60],[46,85],[50,100]],fan:[[20,20],[34,30],[40,45],[46,70],[50,100]]},
    balanced:{pump:[[20,50],[33,60],[40,75],[46,90],[50,100]],fan:[[20,30],[33,40],[40,60],[45,80],[50,100]]},
    performance:{pump:[[20,70],[30,80],[38,95],[42,100]],fan:[[20,50],[30,65],[38,85],[44,100]]}
  };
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
      const svg=doc.createElementNS(ns,'svg');svg.setAttribute('viewBox','0 0 300 165');
      svg.setAttribute('class','lc-plot');svg.setAttribute('role','img');
      svg.setAttribute('aria-label','Cooling curve: temperature in degrees Celsius against duty percentage');
      const temperatures=points.map(p=>p[0]).filter(t=>whole(t,0,100));
      const min=temperatures.length?Math.max(0,Math.floor(Math.min(...temperatures)/10)*10-10):0;
      const max=temperatures.length?Math.min(100,Math.ceil(Math.max(...temperatures)/10)*10+10):100;
      const x=t=>28+((t-min)/(max-min||1))*260, y=p=>143-(p/100)*130;
      svg.dataset.tempMin=min; svg.dataset.tempMax=max;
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
      for(let t=min;t<=max;t+=Math.max(5,Math.ceil((max-min)/50)*10))shape('text',{x:x(t),y:159,'text-anchor':'middle','font-size':9,fill:'currentColor'},t+'°');
      if(points.every(p=>whole(p[0],0,100)&&whole(p[1],0,100))) {
        const line=points.map(p=>x(p[0])+','+y(p[1])).join(' ');
        shape('polygon',{points:x(points[0][0])+',143 '+line+' '+x(points.at(-1)[0])+',143',fill:'#7c3aed','fill-opacity':'.19','data-curve-area':'1'});
        shape('polyline',{points:line,fill:'none',stroke:'#8b5cf6','stroke-width':2.5,'stroke-linejoin':'round','data-curve-line':'1'});
        points.forEach((p,i)=>shape('circle',{cx:x(p[0]),cy:y(p[1]),r:5,fill:'#f3e8ff',stroke:'#8b5cf6','stroke-width':2,'data-point-index':i,'class':'lc-drag-point'}));
      }
      return svg;
    }
    function render() {
      cards.replaceChildren();invalid.clear();
      const lines=raw.value.split('\n'),active=lines.map((line,index)=>({line,index,model:parseLine(line)})).filter(x=>x.model);
      active.forEach(({line,index,model},order)=>{
        const card=el('section',undefined,'lc-card');
        const header=el('header');
        function titleText() {
          if(model.kind==='speed')return model.channel==='fan'?'Fan speed':model.channel==='pump'?'Pump speed':model.channel+' speed';
          return ({initialize:'Initialize devices',orientation:'LCD orientation',brightness:'LCD brightness',raw:'Advanced command',color:'Native RGB lighting',screen:'Screen mode',diagnostic:'Diagnostic command'})[model.kind];
        }
        const title=titleText(),heading=el('h4',title);
        const headingBox=el('div',undefined,'lc-card-heading');
        headingBox.append(el('span',String(order+1).padStart(2,'0'),'lc-order'),heading);
        const actions=el('div',undefined,'lc-card-actions');
        function move(direction){
          if(invalid.size)return;
          const other=active[order+direction];if(!other)return;
          const current=raw.value.split('\n');
          [current[index],current[other.index]]=[current[other.index],current[index]];
          raw.value=current.join('\n');render();
        }
        const up=button('↑',()=>move(-1)),down=button('↓',()=>move(1));
        up.setAttribute('aria-label','Move command up');down.setAttribute('aria-label','Move command down');
        up.disabled=order===0;down.disabled=order===active.length-1;
        actions.append(up,down,button('Remove',()=>{
          if(invalid.size){output.textContent='Fix invalid fields or edit the raw commands before removing commands.';return;}
          raw.value=replaceLine(raw.value,index,null);render();
        }));
        header.append(headingBox,actions);
        card.append(header);
        const body=el('div',undefined,'lc-card-body'),error=el('p','','lc-error');
        error.setAttribute('role','alert');
        card.append(body,error);
        function update() {
          const problem=validate(model);
          if(problem){invalid.add(index);error.textContent=problem;}
          else {
            invalid.delete(index);error.textContent='';
            raw.value=replaceLine(raw.value,index,serialize(model));heading.textContent=titleText();
            const profileControl=body.querySelector('.lc-profile');
            if(profileControl)profileControl.value=Object.keys(profiles).find(k=>model.mode==='curve'&&JSON.stringify(profiles[k][model.channel])===JSON.stringify(model.points))||'custom';
          }
          state();return !problem;
        }
        function drawFields() {
          body.replaceChildren();
          if(model.kind==='raw'){
            body.append(el('p',model.text,'lc-raw'),button('Edit in advanced editor',()=>{find('#lcAdvanced').open=true;raw.focus();}));return;
          }
          function textInput(value,placeholder='',list=[]){
            const n=el('input');n.type='text';n.value=value||'';n.placeholder=placeholder;
            if(list.length){
              const d=el('datalist');d.id='lc-list-'+index+'-'+body.querySelectorAll('datalist').length;
              list.forEach(v=>{const op=el('option');op.value=v;d.append(op);});
              n.setAttribute('list',d.id);body.append(d);
            }
            return n;
          }
          const fields=el('div',undefined,'lc-fields');
          if(['speed','color','screen'].includes(model.kind)){
            const channel=textInput(model.channel,'Channel',['fan','pump','external','ring','sync','lcd']);
            channel.addEventListener('input',()=>{model.channel=channel.value.trim();update();});
            channel.addEventListener('change',()=>drawFields());
            fields.append(label('Channel ',channel));
          }
          if(model.kind==='initialize'){
            const selectAll=select([['all','All selected devices'],['single','Single selected device']],model.all===false?'single':'all');
            selectAll.addEventListener('change',()=>{model.all=selectAll.value==='all';update();});
            fields.append(label('Initialize ',selectAll));body.append(fields,el('p','Initialize before applying settings if the device requires it.','lc-hint'));
          }else if(model.kind==='diagnostic'){
            const command=select([['list','List devices'],['status','Read status'],['--version','Version'],['--help','Help']],model.command);
            command.addEventListener('change',()=>{model.command=command.value;if(model.command.startsWith('--'))model.options='';update();drawFields();});
            fields.append(label('Command ',command));body.append(fields,el('p','Read-only diagnostic command.','lc-hint'));
          }else if(model.kind==='speed'){
            const mode=select([['fixed','Fixed duty'],['curve','Temperature curve']],model.mode);
            mode.addEventListener('change',()=>{
              model.mode=mode.value;
              if(model.mode==='curve'&&!model.points)model.points=[[20,100],[40,100]];
              if(model.mode==='fixed'&&model.percent===undefined)model.percent=100;
              update();drawFields();
            });
            fields.append(label('Mode ',mode));body.append(fields);
            if(['fan','pump'].includes(model.channel)){
              const current=Object.keys(profiles).find(k=>JSON.stringify(profiles[k][model.channel])===JSON.stringify(model.points)&&model.mode==='curve')||'custom';
              const profile=select([['custom','Custom'],['silent','Silent'],['balanced','Balanced'],['performance','Performance']],current);profile.className='lc-profile';
              profile.addEventListener('change',()=>{
                if(profile.value==='custom'||!profiles[profile.value]?.[model.channel])return;
                model.mode='curve';model.points=profiles[profile.value][model.channel].map(p=>p.slice());update();drawFields();
              });
              fields.append(label('Profile ',profile));
            }
            body.append(el('p','Curve input: liquid temperature (firmware). Select presets only if appropriate for your cooling system.','lc-hint'));
            if(model.mode==='fixed'){
              const min=model.channel==='pump'?20:0; const n=input(model.percent,min,100),slider=input(model.percent,min,100,'range');
              slider.setAttribute('aria-label',title+' percentage');
              const f=el('div',undefined,'lc-fields');
              f.append(label('Duty % ',n),slider);body.append(f);
              n.addEventListener('input',()=>{model.percent=number(n.value);if(whole(model.percent,0,100))slider.value=model.percent;update();});
              slider.addEventListener('input',()=>{n.value=slider.value;model.percent=number(slider.value);update();});
            }else{
              const grid=el('div',undefined,'lc-curve-grid'),chart=el('div',undefined,'lc-chart');
              let graph=plot(model.points);chart.append(graph,el('small','Drag a point to adjust its temperature and duty.','lc-hint'));grid.append(chart);
              const pointsInputs=[];
              function bindGraph(){
                let dragging=null;
                graph.addEventListener('pointerdown',e=>{
                  const id=e.target?.getAttribute?.('data-point-index');
                  if(id===null||id===undefined)return;
                  dragging=Number(id);graph.setPointerCapture?.(e.pointerId);e.preventDefault();
                });
                graph.addEventListener('pointermove',e=>{
                  if(dragging===null)return;
                  const rect=graph.getBoundingClientRect();if(!rect.width||!rect.height)return;
                  const min=Number(graph.dataset.tempMin),max=Number(graph.dataset.tempMax);
                  let x=(e.clientX-rect.left)*300/rect.width,y=(e.clientY-rect.top)*165/rect.height;
                  const matrix=graph.getScreenCTM?.();
                  if(matrix&&graph.createSVGPoint){const p=graph.createSVGPoint();p.x=e.clientX;p.y=e.clientY;const local=p.matrixTransform(matrix.inverse());x=local.x;y=local.y;}
                  const lower=dragging?model.points[dragging-1][0]+1:0;
                  const upper=dragging<model.points.length-1?model.points[dragging+1][0]-1:100;
                  const t=Math.max(Math.max(min,lower),Math.min(Math.min(max,upper),Math.round(min+(x-28)/260*(max-min))));
                  const duty=Math.max(model.channel==='pump'?20:0,Math.min(100,Math.round((143-y)/130*100)));
                  model.points[dragging]=[t,duty];pointsInputs[dragging][0].value=t;pointsInputs[dragging][1].value=duty;
                  const coords=model.points.map(p=>[28+(p[0]-min)/(max-min||1)*260,143-p[1]*1.3]);
                  const line=coords.map(p=>p.join(',')).join(' ');
                  graph.querySelector('[data-curve-line]').setAttribute('points',line);
                  graph.querySelector('[data-curve-area]').setAttribute('points',coords[0][0]+',143 '+line+' '+coords.at(-1)[0]+',143');
                  graph.querySelectorAll('[data-point-index]').forEach((node,i)=>{node.setAttribute('cx',coords[i][0]);node.setAttribute('cy',coords[i][1]);});
                  update();
                });
                const finish=()=>{if(dragging!==null){dragging=null;renderGraph();}};
                graph.addEventListener('pointerup',finish);graph.addEventListener('pointercancel',finish);
              }
              function renderGraph(){const newGraph=plot(model.points);graph.replaceWith(newGraph);graph=newGraph;bindGraph();}
              bindGraph();
              const table=el('table',undefined,'lc-curve'),thead=el('thead'),hr=el('tr'),tbody=el('tbody');
              ['Temperature °C','Duty %',''].forEach(t=>hr.append(el('th',t)));thead.append(hr);table.append(thead,tbody);
              model.points.forEach((point,i)=>{
                const tr=el('tr'),t=input(point[0],0,100),p=input(point[1],model.channel==='pump'?20:0,100);pointsInputs.push([t,p]);
                t.setAttribute('aria-label','Point '+(i+1)+' temperature');p.setAttribute('aria-label','Point '+(i+1)+' duty');
                t.addEventListener('input',()=>{point[0]=number(t.value);update();renderGraph();});
                p.addEventListener('input',()=>{point[1]=number(p.value);update();renderGraph();});
                const remove=button('−',()=>{model.points.splice(i,1);update();drawFields();});
                remove.setAttribute('aria-label','Remove point '+(i+1));remove.disabled=model.points.length<=2;
                [t,p,remove].forEach(node=>{const td=el('td');td.append(node);tr.append(td);});tbody.append(tr);
              });
              const pointPanel=el('div');pointPanel.append(table,button('Add point',()=>{
                const last=model.points[model.points.length-1];
                model.points.push([last[0]<100?Math.min(last[0]+5,100):last[0],last[1]]);
                update();drawFields();
              }));grid.append(pointPanel);body.append(grid);
            }
          }else if(model.kind==='color'){
            const modeInput=textInput(model.mode,'Lighting mode',['off','fixed','super-fixed','fading','breathing','pulse','spectrum-wave','rainbow-flow','marquee','alternating','candle','loading','wings']);
            modeInput.addEventListener('change',()=>{
              model.mode=modeInput.value.trim();
              if(model.mode==='off')model.colors=[];
              if(model.mode==='fixed'&&!model.colors.length)model.colors=['ffffff'];
              update();drawFields();
            });
            fields.append(label('Effect ',modeInput));body.append(fields);
            model.colors.forEach((color,i)=>{
              const row=el('div',undefined,'lc-fields');
              const swatch=el('input');swatch.type='color';swatch.value=/^(?:0x)?[a-fA-F0-9]{6}$/.test(color)?'#'+color.replace(/^0x/,''):'#ffffff';
              swatch.setAttribute('aria-label','Colour '+(i+1));
              const value=textInput(color,'RRGGBB or rgb()/hsv()/hsl()');
              value.addEventListener('input',()=>{model.colors[i]=value.value.trim();if(/^(?:0x)?[a-fA-F0-9]{6}$/.test(model.colors[i]))swatch.value='#'+model.colors[i].replace(/^0x/,'');update();});
              swatch.addEventListener('input',()=>{model.colors[i]=swatch.value.slice(1);value.value=model.colors[i];update();});
              row.append(swatch,label('Colour '+(i+1)+' ',value),button('Remove colour',()=>{model.colors.splice(i,1);update();drawFields();}));
              body.append(row);
            });
            if(model.mode!=='off')body.append(button('Add colour',()=>{model.colors.push('ffffff');update();drawFields();}));
            body.append(el('p','Native liquidctl RGB requires a compatible controller. For Kraken Plus radiator fans use the OpenKraken RGB panel below.','lc-hint'));
          }else if(model.kind==='screen'){
            const screenMode=textInput(model.mode,'Screen mode',['liquid','static','gif']);
            const value=textInput(model.value,'Value or absolute image/GIF path');
            screenMode.addEventListener('change',()=>{model.mode=screenMode.value.trim();if(model.mode==='liquid'){model.value='';value.value='';}update();});
            value.addEventListener('input',()=>{model.value=value.value;update();});
            fields.append(label('Mode ',screenMode),label('Value ',value));body.append(fields);
            body.append(el('p','Screen capabilities and supported image modes vary by hardware.','lc-hint'));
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
          if(!(model.kind==='diagnostic'&&model.command.startsWith('--'))){
            const opts=textInput(model.options||'','--match "Kraken" --speed slow');
            opts.className='lc-options';
            opts.addEventListener('input',()=>{model.options=opts.value;update();});
            const optRow=el('div',undefined,'lc-fields');
            optRow.append(label('Command options ',opts));body.append(optRow);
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
