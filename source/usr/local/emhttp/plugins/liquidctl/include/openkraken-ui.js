(function(root){
  'use strict';
  function mount(container){
    const q=s=>container.querySelector(s);
    let busy=false,enabled=false,running=false;
    const output=q('#okOutput'),controls=q('#okControls'),state=q('#okState');
    function buttons(){
      q('#okEnable').disabled=busy||enabled;
      q('#okDisable').disabled=busy||!enabled;
      q('#okPreview').disabled=busy||!enabled||running;
      q('#okStart').disabled=busy||!enabled||running;
      q('#okStop').disabled=busy||!enabled||!running;
      controls.hidden=!enabled;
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
      buttons();
    }
    async function perform(action,data={}){
      if(busy)return;
      busy=true;buttons();output.textContent='Working…';
      try{
        const result=await request(action,data);
        if(action==='preview'){
          q('#okImage').src='data:image/png;base64,'+result.png;q('#okImage').hidden=false;metrics(result);output.textContent='Read-only preview generated.';
        }else output.textContent=result.message||'Done.';
        await check();
      }catch(e){output.textContent=e.message;}
      finally{busy=false;buttons();}
    }
    q('#okEnable').addEventListener('click',()=>perform('enable'));
    q('#okDisable').addEventListener('click',()=>{if(!running||window.confirm('Stop the live LCD and disable OpenKraken?'))perform('disable');});
    q('#okPreview').addEventListener('click',()=>perform('preview',detail()));
    q('#okStart').addEventListener('click',()=>{if(window.confirm('Start live LCD updates? OpenKraken will initialize the cooler and take exclusive device control until stopped.'))perform('start',detail());});
    q('#okStop').addEventListener('click',()=>perform('stop'));
    check().catch(e=>{state.textContent=e.message;buttons();});
    const timer=setInterval(()=>{if(!container.isConnected){clearInterval(timer);return;}if(!busy&&enabled)check().catch(e=>{state.textContent=e.message;});},3000);
  }
  root.OpenKrakenUI={mount};
})(globalThis);
