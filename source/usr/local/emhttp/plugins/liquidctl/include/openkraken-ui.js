(function(root){
  'use strict';
  function mount(container){
    const q=s=>container.querySelector(s);
    let busy=false,enabled=false,running=false,rgbInfo=null,rgbLoaded=false;
    const output=q('#okOutput'),controls=q('#okControls'),state=q('#okState');
    function buttons(){
      q('#okEnable').disabled=busy||enabled;
      q('#okDisable').disabled=busy||!enabled;
      q('#okPreview').disabled=busy||!enabled||running;
      q('#okStart').disabled=busy||!enabled||running||!!rgbInfo;
      q('#okStop').disabled=busy||!enabled||!running;
      controls.hidden=!enabled;
      q('#okRgbControls').hidden=!enabled;
      q('#okRgbDetect').disabled=busy||!enabled||running;
      q('#okRgbApply').disabled=busy||!enabled||running||!rgbInfo;
      q('#okRgbOff').disabled=busy||!enabled||running||!rgbInfo;
      if(!enabled)rgbInfo=null;
      drawRgbPreview();
    }
    function drawRgbPreview(){
      const box=q('#okRgbPreview');if(!box)return;
      box.replaceChildren();
      if(!rgbInfo)return;
      const color=q('#okRgbColor').value.slice(1),scale=Number(q('#okRgbBrightness').value)/100;
      const rgb=[0,2,4].map(i=>Math.round(parseInt(color.slice(i,i+2),16)*scale));
      for(let i=0;i<rgbInfo.led_count;i+=8){
        const ring=document.createElement('div');ring.className='lc-fan-ring';
        ring.setAttribute('aria-label','Fan '+(i/8+1)+' illustrative colour');
        for(let j=0;j<Math.min(8,rgbInfo.led_count-i);j++){
          const dot=document.createElement('span');
          const angle=j*Math.PI/4-Math.PI/2;
          dot.style.left=(50+36*Math.cos(angle))+'%';dot.style.top=(50+36*Math.sin(angle))+'%';
          dot.style.backgroundColor='rgb('+rgb.join(',')+')';ring.append(dot);
        }
        box.append(ring);
      }
    }
    function request(action,data={}){
      const payload={action,...data};
      if(typeof window.csrf_token==='string')payload.csrf_token=window.csrf_token;
      return new Promise((resolve,reject)=>window.jQuery.ajax({url:'/plugins/liquidctl/include/openkraken.php',method:'POST',data:payload,dataType:'json'})
        .done(resolve).fail(xhr=>reject(new Error(xhr.responseJSON?.error||xhr.responseText||'OpenKraken request failed.'))));
    }
    const detail=()=>({style:q('#okStyle').value,interval:q('#okInterval').value,color:q('#okColor').value.slice(1)});
    function metrics(data){
      const values=[['Liquid',data.liquid_temp,'°C'],['CPU',data.cpu_temp,'°C'],['GPU',data.gpu_temp,'°C'],['Pump',data.pump_rpm,'rpm'],['Fan',data.fan_rpm,'rpm']];
      q('#okMetrics').replaceChildren();
      values.forEach(([name,value,unit])=>{
        if(value==null)return;
        const item=document.createElement('div');item.className='lc-metric';
        const label=document.createElement('small');label.textContent=name;
        const reading=document.createElement('strong');reading.textContent=value+' '+unit;
        item.append(label,reading);q('#okMetrics').append(item);
      });
    }
    async function check(){
      const result=await request('state');enabled=result.enabled;running=result.running;
      const detail=result.detail||{};
      state.textContent=!enabled?'Disabled':running?(detail.state==='running'?'Live LCD running':'Starting live LCD…'):'Enabled; live LCD stopped';
      if(detail.state==='error'&&!running)state.textContent+=' — '+detail.message;
      if(running&&detail.state==='running')metrics(detail);
      if(result.rgb){
        if(!rgbLoaded){
          q('#okRgbColor').value='#'+result.rgb.color;
          q('#okRgbBrightness').value=result.rgb.brightness;
          q('#okRgbBrightnessValue').textContent=result.rgb.brightness+'%';
          rgbLoaded=true;
        }
        q('#okRgbLast').textContent='Last requested: #'+result.rgb.color.toUpperCase()+' at '+result.rgb.brightness+'% brightness (not physical readback).';
      }
      buttons();
    }
    async function perform(action,data={}){
      if(busy)return;
      busy=true;buttons();output.textContent='Working…';
      try{
        const result=await request(action,data);
        if(action==='preview'){
          q('#okImage').src='data:image/png;base64,'+result.png;q('#okImage').hidden=false;metrics(result);output.textContent='Read-only preview generated.';
        }else if(action==='rgb-info'||action==='rgb-fixed'){
          rgbInfo=result;
          q('#okRgbInfo').textContent=result.label+' · '+result.led_count+' LEDs · accessory '+result.accessory+' · channel '+result.channel;
          output.textContent=result.message||'Fan chain detected. Choose a colour and apply.';
          if(action==='rgb-fixed'){
            q('#okRgbLast').textContent='Last requested: #'+result.color.toUpperCase()+' at '+result.brightness+'% brightness (not physical readback).';
          }
        }else output.textContent=result.message||'Done.';
        await check();
      }catch(e){output.textContent=e.message;}
      finally{busy=false;buttons();}
      if(action==='enable'&&enabled&&!running)perform('rgb-info');
    }
    q('#okEnable').addEventListener('click',()=>perform('enable'));
    q('#okDisable').addEventListener('click',()=>{if(!running||window.confirm('Stop the live LCD and disable OpenKraken?'))perform('disable');});
    q('#okPreview').addEventListener('click',()=>perform('preview',detail()));
    q('#okStart').addEventListener('click',()=>{if(window.confirm('Start live LCD updates? OpenKraken will initialize the cooler and take exclusive device control until stopped.'))perform('start',detail());});
    q('#okStop').addEventListener('click',()=>perform('stop'));
    q('#okRgbDetect').addEventListener('click',()=>perform('rgb-info'));
    q('#okRgbBrightness').addEventListener('input',()=>{q('#okRgbBrightnessValue').textContent=q('#okRgbBrightness').value+'%';drawRgbPreview();});
    q('#okRgbColor').addEventListener('input',drawRgbPreview);
    const rgb=()=>({color:q('#okRgbColor').value.slice(1),brightness:q('#okRgbBrightness').value});
    q('#okRgbApply').addEventListener('click',()=>perform('rgb-fixed',rgb()));
    q('#okRgbOff').addEventListener('click',()=>{q('#okRgbBrightness').value='0';q('#okRgbBrightnessValue').textContent='0%';perform('rgb-fixed',rgb());});
    check().then(()=>{if(enabled&&!running)perform('rgb-info');}).catch(e=>{state.textContent=e.message;buttons();});
    const timer=setInterval(()=>{if(!container.isConnected){clearInterval(timer);return;}if(!busy&&enabled)check().catch(e=>{state.textContent=e.message;});},3000);
  }
  root.OpenKrakenUI={mount};
})(globalThis);
