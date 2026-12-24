"""OpenKraken LCD/telemetry adapter for the local authenticated Unraid UI."""
import argparse
import base64
import fcntl
import io
import json
import logging
import os
from pathlib import Path
import re
import signal
import subprocess
import sys
import time

from openkraken.backend import lcd_render
from openkraken.backend.sensors import SystemSensors

ROOT = Path("/usr/local/emhttp/plugins/liquidctl")
RUNTIME = Path("/var/run/liquidctl-openkraken")
LOCK = Path("/var/run/liquidctl-device.lock")
LOG = logging.getLogger("unraid-openkraken")


def configuration(args):
    if args.style not in lcd_render.STYLES:
        raise ValueError("Unknown LCD style")
    if not re.fullmatch(r"[0-9a-fA-F]{6}", args.color):
        raise ValueError("Invalid ring color")
    if args.interval not in (5, 10, 15, 30):
        raise ValueError("Invalid display update interval")
    return tuple(int(args.color[i:i+2], 16) for i in (0, 2, 4))


def device_lock():
    handle = LOCK.open("a")
    try:
        fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        handle.close()
        raise RuntimeError("The cooler is busy. Stop the live display before using other controls.")
    return handle


def make_data(sensors, status, color):
    snap=sensors.read()
    return lcd_render.LcdData(
        liquid_temp=status.get("liquid_temp"), pump_rpm=status.get("pump_rpm"),
        fan_rpm=status.get("fan_rpm"), cpu_temp=snap.cpu_temp, cpu_load=snap.cpu_load,
        gpu_temp=snap.gpu_temp, gpu_load=snap.gpu_load, cpu_vendor=sensors.cpu_vendor,
        gpu_vendor=sensors.gpu_vendor, ring_color=color
    )


def cli_status():
    # Preview must never call initialize() or set a hardware value.
    with device_lock():
        result=subprocess.run([str(ROOT/"bin/liquidctl"),"--json","status"],
                              check=True, capture_output=True, timeout=12)
    readings=json.loads(result.stdout)
    matches=[row for row in readings if "kraken" in row.get("description","").lower()]
    if len(matches)!=1:
        raise RuntimeError("Exactly one detected Kraken is required.")
    values={v.get("key"):v.get("value") for v in matches[0].get("status",[])}
    return {"liquid_temp":values.get("Liquid temperature"),"pump_rpm":values.get("Pump speed"),
            "fan_rpm":values.get("Fan speed")}


def preview(args):
    color=configuration(args)
    data=make_data(SystemSensors(),cli_status(),color)
    image=lcd_render.render(args.style,data)
    buf=io.BytesIO()
    image.save(buf,format="PNG")
    print(json.dumps({"png":base64.b64encode(buf.getvalue()).decode("ascii"),
                      "liquid_temp":data.liquid_temp,"cpu_temp":data.cpu_temp,
                      "gpu_temp":data.gpu_temp,"pump_rpm":data.pump_rpm,"fan_rpm":data.fan_rpm}))


def write_state(**state):
    RUNTIME.mkdir(mode=0o700,parents=True,exist_ok=True)
    tmp=RUNTIME/"state.json.new"
    tmp.write_text(json.dumps({"updated":time.time(),**state}))
    tmp.replace(RUNTIME/"state.json")


def stream(args):
    # Use the upstream wrapper only after an explicit Start request. It opens
    # and initializes the cooler, then exclusively uploads LCD sensor frames.
    # Firmware fan/pump profiles remain the job of liquidctl; no duty writes.
    color=configuration(args)
    from liquidctl import find_liquidctl_devices
    from liquidctl.driver.kraken3 import KrakenZ3
    from openkraken.backend.device import KrakenDevice
    stopping=False
    def stop(signum, frame):
        nonlocal stopping
        stopping=True
    signal.signal(signal.SIGTERM,stop)
    signal.signal(signal.SIGINT,stop)
    with device_lock():
        candidates=[d for d in find_liquidctl_devices()
                    if isinstance(d,KrakenZ3) and getattr(d,"vendor_id",None)==0x1e71]
        if len(candidates)!=1:
            raise RuntimeError("Exactly one supported Kraken is required for live display.")
        device=KrakenDevice()
        sensors=SystemSensors()
        write_state(state="starting",style=args.style)
        try:
            if not device.connect():
                raise RuntimeError("OpenKraken could not initialize the display.")
            # Upstream auto selects static uploads for unverified products,
            # including Lunala's 2024 Plus; no experimental ring force.
            device.lcd_stream_mode="auto"
            failures=0
            while not stopping:
                status=device.get_status()
                if not status.connected:
                    raise RuntimeError("Kraken disconnected.")
                data=make_data(sensors,{"liquid_temp":status.liquid_temp,
                    "pump_rpm":status.pump_rpm,"fan_rpm":status.fan_rpm},color)
                frame=RUNTIME/"frame.png"
                lcd_render.render_to_file(args.style,data,str(frame))
                if device.set_lcd_sensor_frame(str(frame)):
                    failures=0
                    write_state(state="running",style=args.style,liquid_temp=status.liquid_temp,
                                pump_rpm=status.pump_rpm,fan_rpm=status.fan_rpm)
                else:
                    failures+=1
                    if failures>=3 or device.lcd_bulk_unavailable:
                        raise RuntimeError("LCD upload failed; live display stopped.")
                deadline=time.monotonic()+args.interval
                while not stopping and time.monotonic()<deadline:
                    time.sleep(min(.25,max(0,deadline-time.monotonic())))
            if not device.set_lcd_liquid_mode():
                raise RuntimeError("Stopped, but could not restore the firmware liquid display.")
            write_state(state="stopped")
        finally:
            device.disconnect()


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("action",choices=("preview","stream","version","selftest","rgb-info","rgb-fixed"))
    parser.add_argument("--style",default="liquid_ring")
    parser.add_argument("--interval",type=int,default=10)
    parser.add_argument("--color",default="7c3aed")
    parser.add_argument("--brightness",type=int,default=100)
    args=parser.parse_args()
    if args.action=="version":
        print("OpenKraken headless adapter 0.6.1")
        return 0
    if args.action=="selftest":
        # Import the full driver graph without discovering or accessing hardware.
        from liquidctl.driver.kraken3 import KrakenZ3
        from openkraken.backend.device import KrakenDevice
        import hidraw
        import kraken_rgb
        print("OpenKraken device imports OK")
        return 0
    logging.basicConfig(level=logging.INFO,stream=sys.stderr)
    try:
        if args.action in ("rgb-info","rgb-fixed"):
            from kraken_rgb import operate
            with device_lock():
                print(json.dumps(operate(args.action,args.color,args.brightness)))
        else:
            (preview if args.action=="preview" else stream)(args)
        return 0
    except Exception as exc:
        LOG.exception("OpenKraken operation failed")
        if args.action=="stream":
            write_state(state="error",message=str(exc))
        return 1


if __name__=="__main__":
    raise SystemExit(main())
