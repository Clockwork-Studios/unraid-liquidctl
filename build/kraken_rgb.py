"""Focused Kraken Plus RGB control using OpenKraken's HUE2 Direct protocol.

Unlike the Elite, the 2024 Plus reports one lighting channel at mask 0x01.
Use actual accessory discovery, never fallback counts or an assumed Elite ring.
HID only: no LCD bulk connection, initialize(), fan speed or pump commands.
"""
from contextlib import contextmanager
import re
import time

PLUS_FANS = {0x29:16, 0x2A:24}
VENDOR, PRODUCT = 0x1E71, 0x3014


def parse_accessory_report(report):
    if len(report)!=64 or list(report[:2])!=[0x21,0x03]:
        raise ValueError("Invalid lighting discovery reply.")
    if report[14]!=1:
        raise ValueError("Expected the Kraken Plus single lighting channel.")
    ids=[i for i in report[15:21] if i]
    if len(ids)!=1 or ids[0] not in PLUS_FANS or any(report[21:27]):
        raise ValueError("Unrecognized radiator fan accessory. No lighting change sent.")
    return {"channel":0,"mask":1,"accessory":f"0x{ids[0]:02X}","led_count":PLUS_FANS[ids[0]],
            "label":"Radiator fans","device":"Kraken 2024 Plus"}


def fixed_reports(info, color, brightness):
    if not isinstance(color,str) or not re.fullmatch("[0-9a-fA-F]{6}",color):
        raise ValueError("Colour must have six RGB hexadecimal digits.")
    if type(brightness) is not int or not 0<=brightness<=100:
        raise ValueError("Brightness must be 0–100%.")
    count=info.get("led_count")
    if info.get("mask")!=1 or count not in PLUS_FANS.values():
        raise ValueError("Unsupported fan topology.")
    r,g,b=(round(int(color[i:i+2],16)*brightness/100) for i in (0,2,4))
    grb=[g,r,b]*count
    packets=[[0x22,0x10,1,0]+grb[:60]]
    if count>20: packets.append([0x22,0x11,1,0]+grb[60:])
    packets.append([0x22,0xA0,1,0,0x01,0,0,0x28,0,0,0x80,0,0x32,0,0,0x01])
    return [bytes(p+[0]*(64-len(p))) for p in packets]


@contextmanager
def connect():
    import hidraw
    devices=[d for d in hidraw.enumerate(VENDOR,PRODUCT) if d.get("interface_number")==1]
    if len(devices)!=1:
        raise RuntimeError("Exactly one Kraken 2024 Plus HID interface is required.")
    dev=hidraw.device()
    dev.open_path(devices[0]["path"])
    try: yield dev
    finally: dev.close()


def discover(dev):
    dev.set_nonblocking(1)
    for _ in range(30):
        if not dev.read(64):break
    dev.set_nonblocking(0)
    if dev.write(bytes([0x20,0x03]+[0]*62))!=64:
        raise RuntimeError("RGB accessory query failed.")
    deadline=time.monotonic()+4
    while time.monotonic()<deadline:
        report=dev.read(64,300)
        if list(report[:2])==[0x21,0x03]:
            return parse_accessory_report(report)
    raise RuntimeError("The Kraken did not return RGB accessory information.")


def operate(action,color,brightness):
    with connect() as dev:
        info=discover(dev)
        if action=="rgb-fixed":
            reports=fixed_reports(info,color,brightness)
            for report in reports:
                if dev.write(report)!=64:
                    raise RuntimeError("An RGB report was not delivered.")
            info.update({"color":color.lower(),"brightness":brightness,"reports":len(reports),
                         "message":"RGB reports delivered; visually verify the fan colour."})
        return info
