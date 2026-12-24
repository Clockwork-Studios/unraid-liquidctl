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
  assert.equal(doc.querySelector('#lcSave').disabled,true);
  const pump=cards().find(c=>c.querySelector('h4').textContent==='Pump speed');
  const duty=pump.querySelector('input[aria-label="Point 1 duty"]');
  duty.value='101';duty.dispatchEvent(new window.Event('input'));
  assert.equal(doc.querySelector('#lcRun').disabled,true);
  assert.match(pump.querySelector('.lc-error').textContent,/0 to 100/);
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
  console.log('DOM integration passed: existing curves, validation, save-only, run confirmation, read-only telemetry.');
  dom.window.close();
}
main().catch(e=>{console.error(e);process.exitCode=1;});
