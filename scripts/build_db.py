"""把 raw_data/ 里的 Excel 清洗成前端用的 public/data/weapons_mp.json。

用法：python3 scripts/build_db.py
只用 Python 标准库。游戏热更后，替换 raw_data/ 里的 Excel 再跑一次即可。
"""
import json
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MAIN_XLSX = ROOT / "raw_data" / "三角洲行动_完整实测数据总表.xlsx"
V2_XLSX = ROOT / "raw_data" / "三角洲行动_全面战场全枪械数据表-v2.xlsx"  # 可选：补充弹匣与兵种
OUT = ROOT / "public" / "data" / "weapons_mp.json"

NS = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
      "r": "http://schemas.openxmlformats.org/officeDocument/2006/relationships"}


def read_xlsx(path):
    """返回 {工作表名: [[单元格...], ...]}，只读缓存值。"""
    z = zipfile.ZipFile(path)
    strings = []
    if "xl/sharedStrings.xml" in z.namelist():
        for si in ET.fromstring(z.read("xl/sharedStrings.xml")).findall("m:si", NS):
            strings.append("".join(t.text or "" for t in si.iter("{%s}t" % NS["m"])))
    wb = ET.fromstring(z.read("xl/workbook.xml"))
    rels = {r.get("Id"): r.get("Target") for r in ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))}

    def col(ref):
        n = 0
        for ch in re.match(r"[A-Z]+", ref).group():
            n = n * 26 + ord(ch) - 64
        return n - 1

    sheets = {}
    for s in wb.find("m:sheets", NS):
        target = rels[s.get("{%s}id" % NS["r"])].lstrip("/").replace("xl/", "")
        root = ET.fromstring(z.read("xl/" + target))
        rows = []
        for r in root.iter("{%s}row" % NS["m"]):
            row = {}
            for c in r.findall("m:c", NS):
                v, t = c.find("m:v", NS), c.get("t")
                if t == "s" and v is not None:
                    val = strings[int(v.text)]
                elif t == "inlineStr":
                    val = "".join(x.text or "" for x in c.iter("{%s}t" % NS["m"]))
                elif v is not None and v.text is not None:
                    try:
                        f = float(v.text)
                        val = int(f) if f.is_integer() else f
                    except ValueError:
                        val = v.text
                else:
                    val = None
                row[col(c.get("r"))] = val
            if row:
                rows.append([row.get(i) for i in range(max(row) + 1)])
        sheets[s.get("name")] = rows
    return sheets


def parse_falloff(text):
    """'0-25m:100% | 25-40m:85% | 80-∞:60%' -> [{from,to,rate}]"""
    segs = []
    for part in str(text).split("|"):
        m = re.match(r"\s*([\d.]+)-([\d.]+|∞)m?\s*:\s*([\d.]+)%", part)
        if not m:
            raise ValueError(f"无法解析衰减段: {part!r}")
        to = None if m.group(2) == "∞" else float(m.group(2))
        segs.append({"from": float(m.group(1)), "to": to, "rate": float(m.group(3)) / 100})
    return segs


def parse_mech(text):
    t = str(text or "常规")
    m = re.match(r"(\d+)连发\(内射速([\d.]+)RPM,间隔([\d.]+)ms\)", t)
    if m:
        return {"type": "burst", "size": int(m.group(1)), "innerRpm": float(m.group(2)), "gapMs": float(m.group(3))}
    m = re.match(r"前(\d+)发([\d.]+)RPM,后续([\d.]+)RPM", t)
    if m:
        return {"type": "firstShots", "count": int(m.group(1)), "rpm": float(m.group(2)), "laterRpm": float(m.group(3))}
    if t != "常规":
        raise ValueError(f"未知射击机制: {t!r}")
    return {"type": "normal"}


def parse_limbs(text):
    """'1x' / '0.8x' / '臂1x/腿0.7x' -> (arm, leg)"""
    t = str(text)
    m = re.match(r"臂([\d.]+)x/腿([\d.]+)x", t)
    if m:
        return float(m.group(1)), float(m.group(2))
    m = re.match(r"([\d.]+)x", t)
    if m:
        v = float(m.group(1))
        return v, v
    raise ValueError(f"无法解析四肢倍率: {t!r}")


def norm_name(n):
    n = re.sub(r"\(.*?\)|（.*?）", "", str(n))
    n = re.sub(r"[\s\-]", "", n).upper()
    for suf in ("突击步枪", "冲锋枪", "霰弹枪", "杠杆步枪"):
        if n.endswith(suf) and len(n) > len(suf):
            n = n[: -len(suf)]
    return n


def main():
    sheets = read_xlsx(MAIN_XLSX)
    rows = sheets["全面战场(MP)全枪械数据"]
    head = rows[0]
    assert head[0] == "武器ID" and head[1] == "枪械名称", head

    extra = {}
    if V2_XLSX.exists():
        for r in read_xlsx(V2_XLSX)["全枪械数据"][1:]:
            extra[norm_name(r[0])] = {"mag": r[12], "role": r[2]}

    weapons, unmatched = [], []
    for r in rows[1:]:
        if not r or not r[0]:
            continue
        arm, leg = parse_limbs(r[8])
        ex = extra.get(norm_name(r[1]))
        if ex is None:
            unmatched.append(r[1])
        weapons.append({
            "id": str(r[0]),
            "name": r[1],
            "cls": r[2],
            "dmg": r[3],
            "mult": {"head": r[4], "upper": r[6], "lower": r[7], "arm": arm, "leg": leg},
            "rpm": r[9],
            "triggerMs": r[10] or 0,
            "pellets": r[11] or 1,
            "vel": r[12],
            "range": r[13],
            "mechText": r[17] or "常规",
            "mech": parse_mech(r[17]),
            "falloff": parse_falloff(r[18]),
            "mag": ex["mag"] if ex else None,
            "role": ex["role"] if ex else None,
        })

    OUT.parent.mkdir(parents=True, exist_ok=True)
    meta = {"source": MAIN_XLSX.name, "mode": "mp", "hp": 100, "count": len(weapons)}
    OUT.write_text(json.dumps({"meta": meta, "weapons": weapons}, ensure_ascii=False, indent=1), encoding="utf-8")

    print(f"写出 {len(weapons)} 把武器 -> {OUT.relative_to(ROOT)}")
    if unmatched:
        print(f"未在 v2 表中找到弹匣/兵种的武器 {len(unmatched)} 把: {', '.join(unmatched)}")

    # 验收抽检
    by_id = {w["id"]: w for w in weapons}
    checks = [
        ("18010000001", "M4A1", dict(dmg=20, rpm=800, range=25), {"head": 1.9}),
        ("18040000003", "M250", dict(dmg=34, range=40, triggerMs=100), {}),
        ("18010000052", "AN94", dict(dmg=25), {}),
    ]
    ok = True
    for wid, label, fields, mult in checks:
        w = by_id.get(wid)
        if not w:
            print(f"  ✗ {label} ({wid}) 不存在"); ok = False; continue
        bad = [k for k, v in fields.items() if w[k] != v] + [k for k, v in mult.items() if w["mult"][k] != v]
        print(f"  {'✓' if not bad else '✗'} {label}: 伤害 {w['dmg']}, 射速 {w['rpm']}, 一段射程 {w['range']}m, "
              f"扳机延迟 {w['triggerMs']}ms, 爆头 {w['mult']['head']}x, 机制 {w['mechText']}")
        ok = ok and not bad
    an = by_id.get("18010000052")
    if not an or an["mech"] != {"type": "firstShots", "count": 3, "rpm": 1800.0, "laterRpm": 600.0}:
        print("  ✗ AN94 射击机制解析不正确"); ok = False
    if len(weapons) != 69:
        print(f"  ✗ 武器数量为 {len(weapons)}，应为 69"); ok = False
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
