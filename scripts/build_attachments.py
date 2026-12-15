"""从 dfttk 配件包整理出每把枪（全面战场）可装的配件，按槽位分组。

用法：
    python3 -I scripts/fetch_data.py --shards   # 先下载数据（见 fetch_data.py）
    python3 -I scripts/build_attachments.py

输出：public/data/attachments_mp.json

做法：
1. 从武器核心包取武器自己的槽位（带 modes 的槽位只保留含 mp 的）。
2. 每个可选配件若自己还提供槽位（例如枪管提供“枪口”、护木提供“导轨”），
   就顺着往下展开，直到没有新的配件。
3. 只保留玩家能选、已命名、没有被停用（限时超时）的配件；内部默认件不列出。
4. 同名槽位合并（例如多个“弹匣”槽位），挂饰与冲突点不列出。
"""

import glob
import json
import os
import sys
from datetime import datetime, timezone

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "raw_data", "dfttk")
OUT = os.path.join(ROOT, "public", "data", "attachments_mp.json")
WEAPONS = os.path.join(ROOT, "public", "data", "weapons_mp.json")

MODE = "mp"
SKIP_SLOTS = {"挂饰", "冲突点"}
SLOT_RENAME = {"前导轨test": "前导轨"}

# 详情页和表格里的槽位顺序（未列出的排在后面）
SLOT_ORDER = [
    "枪口", "枪管", "枪管套件", "护木", "上护木", "护木套件", "前握把", "枪管脚架", "导轨脚架",
    "瞄准镜", "镜座", "增高座瞄具", "上副瞄具", "副镜", "侧瞄具", "护木瞄具", "后瞄准镜",
    "准星", "照门", "遮光罩", "战术设备",
    "上导轨", "下导轨", "左导轨", "右导轨", "前导轨", "后导轨",
    "上贴片", "下贴片", "左贴片", "右贴片", "隔热网",
    "弹匣", "弹匣座", "子弹",
    "后握把", "后握贴片", "握把座",
    "枪托", "枪托套件", "托腮板", "枪托垫",
    "导气", "枪机", "强化枪栓", "击锤", "扳机", "拉机柄", "杠杆", "强化套件", "独特",
    "弓臂", "弓弦", "弓瞄具", "箭台", "稳定杆", "撒放器", "握把片",
]

RARITY_ORDER = {"红": 0, "金": 1, "紫": 2, "蓝": 3, "绿": 4, "白": 5}


def load(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def main():
    cores = sorted(glob.glob(os.path.join(RAW, "packs", "build-shared", "cores", "*.json")))
    shards = sorted(glob.glob(os.path.join(RAW, "packs", "build-shared", "shards", "*.json")))
    if not cores or not shards:
        sys.exit("缺少 dfttk 数据：先运行 python3 -I scripts/fetch_data.py --shards")

    names = load(os.path.join(RAW, "locales", "zh-CN", "items.json"))["items"]
    socket_names = load(os.path.join(RAW, "locales", "zh-CN", "sockets.json"))["sockets"]

    providers, display = {}, {}
    for f in shards:
        payload = load(f)["payload"]
        providers.update(payload.get("assembly", {}).get("socketProviders", {}))
        display.update(payload.get("display", {}).get("objects", {}))

    weapons = load(WEAPONS)["weapons"]
    order = {w["id"]: i for i, w in enumerate(weapons)}

    def slot_name(socket_id):
        name = socket_names.get(str(socket_id), f"槽位{socket_id}")
        return SLOT_RENAME.get(name, name)

    def usable(item_id):
        d = display.get(item_id)
        name = names.get(item_id)
        return bool(
            d and d.get("playerSelectable") and not d.get("selectionDisabledReason")
            and name and not name.startswith("内部配件")
        )

    def socket_on(s):
        return "modes" not in s or MODE in s["modes"]

    items, out, problems = {}, {}, []
    for path in cores:
        core = load(path)
        wid = core["weaponId"]
        payload = core["payload"]
        root = payload["assembly"]["socketProviders"].get(wid, {}).get("sockets", [])
        own = payload["assembly"]["socketProviders"]

        slots, seen = {}, set()
        queue = [s for s in root if socket_on(s)]
        while queue:
            sock = queue.pop()
            name = slot_name(sock["socketId"])
            for it in sock["optionItemIds"]:
                if name not in SKIP_SLOTS and usable(it):
                    slots.setdefault(name, set()).add(it)
                if it in seen:
                    continue
                seen.add(it)
                for sub in (own.get(it) or providers.get(it) or {}).get("sockets", []):
                    if socket_on(sub):
                        queue.append(sub)

        rank = {n: i for i, n in enumerate(SLOT_ORDER)}
        slot_list = []
        for name in sorted(slots, key=lambda n: (rank.get(n, len(rank)), n)):
            ids = sorted(
                slots[name],
                key=lambda i: (RARITY_ORDER.get(display[i].get("rarityId"), 9), names[i], i),
            )
            for i in ids:
                d = display[i]
                items[i] = [names[i], d.get("rarityId") or "", d.get("categoryId") or ""]
            slot_list.append({"name": name, "items": ids})

        total = len({i for s in slot_list for i in s["items"]})
        if wid not in order:
            problems.append(f"{wid} 不在 weapons_mp.json 里")
            continue
        if total == 0:
            problems.append(f"{payload['display']['strings'].get(wid, wid)} 没有可选配件")
        out[wid] = {"total": total, "slots": slot_list}

    missing = [w["name"] for w in weapons if w["id"] not in out]
    if missing:
        problems.append("这些枪没有配件数据：" + "、".join(missing))

    data = {
        "meta": {
            "source": "dfttk.com 配件包（build-shared cores + shards, zh-CN）",
            "mode": "全面战场（mp）",
            "generatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
            "weaponCount": len(out),
            "itemCount": len(items),
            "note": "列出每把枪在全面战场能选的配件，按槽位合并；嵌套槽位（如枪口、导轨）要先装上对应的枪管或护木才可用。",
        },
        "items": dict(sorted(items.items())),
        "weapons": {wid: out[wid] for wid in sorted(out, key=lambda w: order[w])},
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))

    totals = sorted((v["total"], next(w["name"] for w in weapons if w["id"] == k)) for k, v in out.items())
    print(f"写出 {os.path.relpath(OUT, ROOT)}：{len(out)} 把枪，{len(items)} 个配件，"
          f"{os.path.getsize(OUT) // 1024} KB")
    print(f"每把枪配件数：最少 {totals[0][1]} {totals[0][0]}，最多 {totals[-1][1]} {totals[-1][0]}")
    if problems:
        print("问题：\n  " + "\n  ".join(problems))
        sys.exit(1)


if __name__ == "__main__":
    main()
