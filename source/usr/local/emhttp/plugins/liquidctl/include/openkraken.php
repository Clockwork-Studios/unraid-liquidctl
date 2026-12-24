<?php
header('Content-Type: application/json; charset=UTF-8');
$control = '/usr/local/emhttp/plugins/liquidctl/scripts/openkrakenctl';
$action = $_POST['action'] ?? '';
if (!is_string($action) || !in_array($action, ['state','enable','disable','preview','start','stop','rgb-info','rgb-fixed'], true)) {
    http_response_code(400);
    exit(json_encode(['error'=>'Invalid action']));
}
$cmd = [$control, $action];
if ($action === 'preview' || $action === 'start') {
    $style=$_POST['style'] ?? 'liquid_ring';
    $interval=$_POST['interval'] ?? '10';
    $color=$_POST['color'] ?? '7c3aed';
    if (!is_string($style) || !in_array($style,['liquid_ring','cpu_gpu','triple','dual_ring','bars'],true) ||
        !is_string($interval) || !in_array($interval,['5','10','15','30'],true) ||
        !is_string($color) || !preg_match('/^[0-9a-fA-F]{6}$/D',$color)) {
        http_response_code(400);
        exit(json_encode(['error'=>'Invalid display settings']));
    }
    array_push($cmd,$style,$interval,$color);
}
if ($action === 'rgb-fixed') {
    $color=$_POST['color'] ?? '';
    $brightness=$_POST['brightness'] ?? '';
    if (!is_string($color) || !preg_match('/^[0-9a-fA-F]{6}$/D',$color) ||
        !is_string($brightness) || !preg_match('/^(?:[0-9]|[1-9][0-9]|100)$/D',$brightness)) {
        http_response_code(400);
        exit(json_encode(['error'=>'Invalid fan colour or brightness']));
    }
    array_push($cmd,$color,$brightness);
}
$env=getenv(); $env['LC_ALL']='C';
$process=proc_open($cmd,[0=>['pipe','r'],1=>['pipe','w'],2=>['pipe','w']],$pipes,null,$env);
if (!is_resource($process)) {
    http_response_code(500);
    exit(json_encode(['error'=>'Unable to start OpenKraken controller']));
}
fclose($pipes[0]);
// Drain both output pipes concurrently to avoid a blocked logging pipe.
stream_set_blocking($pipes[1],false);
stream_set_blocking($pipes[2],false);
$out=''; $err='';
while (!feof($pipes[1]) || !feof($pipes[2])) {
    $read=[];
    if (!feof($pipes[1])) $read[]=$pipes[1];
    if (!feof($pipes[2])) $read[]=$pipes[2];
    if (!$read) break;
    $write=null; $except=null;
    $ready=stream_select($read,$write,$except,5);
    if ($ready===false) break;
    foreach ($read as $pipe) {
        $chunk=fread($pipe,8192);
        if ($pipe===$pipes[1]) $out.=$chunk; else $err.=$chunk;
    }
}
fclose($pipes[1]); fclose($pipes[2]); $status=proc_close($process);
if ($status!==0) {
    http_response_code(500);
    exit(json_encode(['error'=>trim($err ?: $out ?: 'OpenKraken operation failed')],JSON_INVALID_UTF8_SUBSTITUTE));
}
if ($action==='state') {
    $lines=explode("\n",trim($out));
    $runtime='/var/run/liquidctl-openkraken/state.json';
    $detail=is_file($runtime)?json_decode((string)file_get_contents($runtime),true):null;
    $rgbFile='/boot/config/plugins/liquidctl/openkraken-rgb.json';
    $rgb=is_file($rgbFile)?json_decode((string)file_get_contents($rgbFile),true):null;
    echo json_encode(['enabled'=>($lines[0]??'')==='enabled','running'=>($lines[1]??'')==='running','detail'=>$detail,'rgb'=>$rgb]);
} elseif ($action==='rgb-info' || $action==='rgb-fixed') {
    $data=json_decode($out,true);
    if (!is_array($data)||!isset($data['led_count'])) {http_response_code(500);exit(json_encode(['error'=>'Invalid RGB response']));}
    if ($action==='rgb-fixed') {
        $path='/boot/config/plugins/liquidctl/openkraken-rgb.json';
        $last=['color'=>$data['color'],'brightness'=>$data['brightness'],'led_count'=>$data['led_count']];
        // Record the last requested colour, not claimed physical readback.
        if (file_put_contents($path.'.new',json_encode($last),LOCK_EX)===false || !rename($path.'.new',$path)) {
            $data['message'].=' Unable to save last requested colour.';
        }
    }
    echo json_encode($data);
} elseif ($action==='preview') {
    $data=json_decode($out,true);
    if (!is_array($data)||!isset($data['png'])) {http_response_code(500);exit(json_encode(['error'=>'Invalid preview response']));}
    echo json_encode($data);
} else {
    echo json_encode(['message'=>trim($out)]);
}
