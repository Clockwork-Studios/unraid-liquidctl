import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"build"))
from kraken_rgb import parse_accessory_report,fixed_reports
import unittest


class TestRGB(unittest.TestCase):
    def report(self,accessory):
        data=bytearray(64)
        data[0:2]=b"\x21\x03";data[14]=1;data[15]=accessory
        return data

    def test_360(self):
        info=parse_accessory_report(self.report(0x2A))
        self.assertEqual(info["led_count"],24)
        reports=fixed_reports(info,"0080ff",50)
        self.assertEqual(len(reports),3)
        self.assertEqual(reports[0][:7],bytes([0x22,0x10,1,0,64,0,128]))
        self.assertEqual(reports[1][:16],bytes([0x22,0x11,1,0]+[64,0,128]*4))
        self.assertEqual(reports[2][:8],bytes([0x22,0xA0,1,0,1,0,0,0x28]))
        self.assertTrue(all(len(p)==64 for p in reports))

    def test_240(self):
        info=parse_accessory_report(self.report(0x29))
        self.assertEqual(info["led_count"],16)
        self.assertEqual(len(fixed_reports(info,"ffffff",0)),2)

    def test_reject_unknown_or_multiple(self):
        for x in (0,0x1e,0xff):
            with self.assertRaises(ValueError):parse_accessory_report(self.report(x))
        r=self.report(0x2a);r[14]=2
        with self.assertRaises(ValueError):parse_accessory_report(r)
        with self.assertRaises(ValueError):fixed_reports(parse_accessory_report(self.report(0x2a)),"ffffff",101)


if __name__=="__main__":unittest.main()
