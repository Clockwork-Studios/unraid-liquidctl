const assert=require('node:assert/strict');
const fs=require('node:fs');
const {JSDOM}=require('jsdom');
const api=require('../source/usr/local/emhttp/plugins/liquidctl/include/config-ui.js');

async function main(){
  const html=fs.readFileSync(process.argv[2],'utf8');
  const dom=new JSDOM(html,{url:'http://lunala.test/Settings/liquidctl',runScripts:'outside-only'});
  const {window}=dom;const doc=window.document;
  // Config UI uses the ambient browser window for jQuery and confirmation.
  global.window=window;
  const requests=[];
  const responses={
    devices:JSON.stringify([{description:'Kraken 2024 Plus',driver:'KrakenZ3',address:'/dev/hidraw2',bus:'hid'}]),
    status:JSON.stringify([{address:'/dev/hidraw2',bus:'hid',status:[{key:'Liquid temperature',value:26,unit:'°C'},{key:'Pump speed',value:2393,unit:'rpm'}]}]),
    save:'Saved.',apply:'Applied.'
  };
  window.jQuery={ajax(opts){requests.push(opts.data);return {done(fn){queueMicrotask(()=>fn(responses[opts.data.action]));return this;},fail(){return this;}};}};
  window.confirm=()=>false;
  const mount=doc.querySelector('#lcConfig');
  api.mount(mount);
  const raw=doc.querySelector('#startupCommands'),original=raw.value;
  const cards=()=>[...doc.querySelectorAll('#lcCards .lc-card')];
  assert.equal(cards().length,5);
  assert.equal(doc.querySelectorAll('svg.lc-plot').length,2);
  assert.deepEqual([...doc.querySelectorAll('.lc-order')].map(x=>x.textContent),['01','02','03','04','05']);
  assert.equal(doc.querySelectorAll('.lc-drag-point').length,8);
  assert.equal(doc.querySelector('#lcSave').disabled,true);
  const pump=cards().find(c=>c.querySelector('h4').textContent==='Pump speed');
  const duty=pump.querySelector('input[aria-label="Point 1 duty"]');
  duty.value='101';duty.dispatchEvent(new window.Event('input'));
  assert.equal(doc.querySelector('#lcRun').disabled,true);
  assert.match(pump.querySelector('.lc-error').textContent,/20–100/);
  assert.equal(raw.value,original);
  duty.value='55';duty.dispatchEvent(new window.Event('input'));
  assert.equal(raw.value,original.replace('set pump speed 20 50','set pump speed 20 55'));
  assert.equal(doc.querySelector('#lcSave').disabled,false);
  assert.equal(doc.querySelector('#lcRun').disabled,true);
  doc.querySelector('#lcSave').click();
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(requests[0].action,'save');
  assert.equal(requests[0].STARTUP_COMMANDS,raw.value);
  assert.equal(doc.querySelector('#lcRun').disabled,false);
  doc.querySelector('#lcRun').click();
  assert.equal(requests.length,1,'cancelled confirmation must not send apply');
  doc.querySelector('#lcRefresh').click();
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.deepEqual(requests.map(r=>r.action),['save','devices','status']);
  assert.match(doc.querySelector('#lcDevices').textContent,/Kraken 2024 Plus/);
  assert.match(doc.querySelector('#lcDevices').textContent,/26 °C/);
  assert.match(doc.querySelector('#lcDevices').textContent,/2393 rpm/);
  // Verify the visual graph manipulates the same startup command, without
  // making any server request until an explicit save.
  const currentPump=cards().find(c=>c.querySelector('h4').textContent==='Pump speed');
  const graph=currentPump.querySelector('svg');
  graph.getBoundingClientRect=()=>({left:0,top:0,width:300,height:165});
  graph.querySelector('[data-point-index="1"]').dispatchEvent(new window.MouseEvent('pointerdown',{bubbles:true}));
  const min=Number(graph.dataset.tempMin),max=Number(graph.dataset.tempMax);
  graph.dispatchEvent(new window.MouseEvent('pointermove',{bubbles:true,clientX:28+(31-min)/(max-min)*260,clientY:143-80*1.3}));
  graph.dispatchEvent(new window.MouseEvent('pointerup',{bubbles:true}));
  assert.match(raw.value,/set pump speed 20 55 31 80/);
  const pick=doc.querySelector('#lcAddKind');
  for(const kind of ['speed','color','screen','list','status','--version','--help']){
    pick.value=kind;doc.querySelector('#lcAdd').click();
  }
  assert.match(raw.value,/set external color fixed ffffff/);
  assert.match(raw.value,/set lcd screen liquid/);
  assert.equal(cards().length,12);
  const colorCard=cards().find(c=>c.querySelector('h4').textContent==='Native RGB lighting');
  colorCard.querySelector('.lc-options').value='--speed slow';
  colorCard.querySelector('.lc-options').dispatchEvent(new window.Event('input'));
  assert.match(raw.value,/--speed slow set external color fixed ffffff/);
  const beforeMove=raw.value;
  colorCard.querySelector('[aria-label="Move command up"]').click();
  assert.notEqual(raw.value,beforeMove);
  assert.equal(cards().length,12);
  assert.equal(requests.length,3,'new cards and drag remain local until saved');
  console.log('DOM integration passed: existing curves, draggable points, new presets, order, validation, save-only, run confirmation, read-only telemetry.');
  dom.window.close();
}
main().catch(e=>{console.error(e);process.exitCode=1;});
