<?php
header('Content-Type: text/plain; charset=UTF-8');
$action = $_POST['action'] ?? '';
if (!in_array($action, ['save', 'list', 'devices', 'status', 'apply'], true)) {
    http_response_code(400);
    exit("Invalid action\n");
}

if ($action === 'save') {
    $configDir = '/boot/config/plugins/liquidctl';
    $configFile = $configDir.'/liquidctl.cfg';
    $commandsFile = $configDir.'/startup.conf';
    $enabled = ($_POST['ENABLED'] ?? 'no') === 'yes' ? 'yes' : 'no';
    $extraArgs = trim(str_replace(["\r", "\n"], '', (string) ($_POST['EXTRA_ARGS'] ?? '')));
    $commands = str_replace(["\r\n", "\r"], "\n", (string) ($_POST['STARTUP_COMMANDS'] ?? ''));

    if (!is_dir($configDir) && !mkdir($configDir, 0755, true)) {
        http_response_code(500);
        exit("Unable to create configuration directory.\n");
    }

    $quotedArgs = '"'.addcslashes($extraArgs, "\\\"$`").'"';
    $config = "ENABLED=\"$enabled\"\nEXTRA_ARGS=$quotedArgs\n";
    if (file_put_contents($configFile, $config, LOCK_EX) === false ||
        file_put_contents($commandsFile, $commands, LOCK_EX) === false) {
        http_response_code(500);
        exit("Unable to save liquidctl settings.\n");
    }

    echo "liquidctl settings saved.\n";
    exit;
}

$control = '/usr/local/emhttp/plugins/liquidctl/scripts/liquidctlctl';

if ($action === 'devices' || $action === 'status') {
    // Keep stderr (e.g. locale/device warnings) separate from structured JSON.
    // Array form avoids invoking a shell and all actions are allowlisted above.
    $env = getenv();
    $env['LC_ALL'] = 'C';
    $process = proc_open([$control, $action], [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']], $pipes, null, $env);
    if (!is_resource($process)) {
        http_response_code(500);
        exit("Unable to start liquidctl.\n");
    }
    fclose($pipes[0]);
    $json = stream_get_contents($pipes[1]);
    $error = stream_get_contents($pipes[2]);
    fclose($pipes[1]);
    fclose($pipes[2]);
    $status = proc_close($process);
    $result = json_decode($json, true);
    if ($status !== 0 || !is_array($result) || !array_is_list($result)) {
        http_response_code(500);
        exit(trim($error ?: $json ?: 'Unable to read liquidctl data.')."\n");
    }
    header('Content-Type: application/json; charset=UTF-8');
    echo json_encode($result, JSON_INVALID_UTF8_SUBSTITUTE);
    exit;
}

passthru(escapeshellarg($control).' '.escapeshellarg($action).' 2>&1', $status);
http_response_code($status === 0 ? 200 : 500);
