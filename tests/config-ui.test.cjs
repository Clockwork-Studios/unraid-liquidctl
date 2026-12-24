const test=require('node:test');
const assert=require('node:assert/strict');
const {parseLine,serialize,validate,appendLine,replaceLine,preset}=require('../source/usr/local/emhttp/plugins/liquidctl/include/config-ui.js');

test('round-trips existing Kraken startup options',()=>{
  for(const line of ['initialize all','set pump speed 20 50 30 75 35 85 40 100','set fan speed 20 40 30 50 35 75 40 100','set lcd screen orientation 270','set lcd screen brightness 10','set fan speed 45']){
    const model=parseLine(line);
    assert.notEqual(model.kind,'raw');
    assert.equal(serialize(model),line);
  }
});
test('retain unsupported commands, comments, and line order',()=>{
  const raw='# config\ninitialize all\n\nset pump speed 20 50 40 100\n--match Kraken set lcd screen liquid\n';
  assert.equal(parseLine('# comment'),null);
  assert.equal(parseLine('  '),null);
  assert.equal(parseLine('--match Kraken set lcd screen liquid').kind,'screen');
  assert.equal(replaceLine(raw,3,'set pump speed 75'),'# config\ninitialize all\n\nset pump speed 75\n--match Kraken set lcd screen liquid\n');
  assert.equal(replaceLine(raw,3,null),'# config\ninitialize all\n\n--match Kraken set lcd screen liquid\n');
  assert.equal(appendLine(raw,'set fan speed 100'),raw+'set fan speed 100');
});
test('invalid or unusual device commands remain raw; graphical edits validate',()=>{
  assert.equal(parseLine('set fan speed 30 50 20 70').kind,'raw');
  assert.equal(parseLine('set pump speed 40 101').kind,'raw');
  assert.equal(parseLine('set lcd screen orientation 45').kind,'raw');
  assert.equal(parseLine('set lcd screen gif "some file.gif"').kind,'screen');
  assert.match(validate({kind:'speed',channel:'fan',mode:'curve',points:[[20,30],[20,50]]}),/increase/);
  assert.throws(()=>serialize({kind:'speed',channel:'fan',mode:'fixed',percent:NaN}));
  assert.throws(()=>serialize({kind:'brightness',value:101}));
  assert.equal(serialize(preset('pump')),'set pump speed 100');
});

test('all native command shapes and safe option quoting round-trip',()=>{
  for (const [line,expected] of [
    ['initialize','initialize'],
    ['list --verbose','--verbose list'],
    ['--json status','--json status'],
    ['--version','--version'],
    ['set fan2 speed 75','set fan2 speed 75'],
    ['set external color fixed ff0000','set external color fixed ff0000'],
    ['set ring color off','set ring color off'],
    ['set ring color fading "hsv(180, 100%, 80%)" ff0000 --speed slow',"--speed slow set ring color fading 'hsv(180, 100%, 80%)' ff0000"],
    ['--match "NZXT Kraken" set lcd screen static "/mnt/user/my image.png"', "--match 'NZXT Kraken' set lcd screen static '/mnt/user/my image.png'"],
  ]) {
    const model=parseLine(line);
    assert.notEqual(model.kind,'raw',line);
    assert.equal(serialize(model),expected);
  }
  assert.equal(parseLine('set fan speed $DUTY').kind,'raw');
  assert.equal(parseLine('set fan speed 80; echo unsafe').kind,'raw');
  assert.equal(parseLine('set pump speed 10').kind,'raw');
  assert.equal(parseLine('--unrecognized set fan speed 50').kind,'raw');
  assert.equal(parseLine('set lcd screen static "/a path/with apostrophe\'s.png"').kind,'screen');
});
