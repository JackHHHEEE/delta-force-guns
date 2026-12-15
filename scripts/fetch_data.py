"""按 Excel「Manifest资源索引」里的地址，下载武器配件数据到 raw_data/dfttk/。

用法：
  python3 -I scripts/fetch_data.py            # 武器核心包 + 中文字典
  python3 -I scripts/fetch_data.py --shards   # 另外下载 47 个配件分片
  python3 -I scripts/fetch_data.py --shards --combat   # 再加每把枪的战斗参数包（配件改伤害/弹道时要用）

- 并发 4，已下载且校验通过的文件会跳过（断点续传）
- 每个文件按 URL 里的 ?v=<sha256> 校验，并确认能解析成 JSON
"""
import hashlib
import json
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_db import MAIN_XLSX, read_xlsx  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "raw_data" / "dfttk"
WANT = ("packs/build-shared/cores/", "locales/zh-CN/items.json", "locales/zh-CN/sockets.json", "locales/zh-CN/tune.json")
SHARDS = "packs/build-shared/shards/"
COMBAT = ("packs/combat/weapons/", "packs/selection/weapons/", "library/mp.json", "catalog/weapons.json", "catalog/ammo.json", "common.json", "locales/zh-CN/common.json")


def wanted(path, shards, combat=False):
    return (path.startswith(WANT[0]) or path in WANT[1:] or (shards and path.startswith(SHARDS))
            or (combat and (path.startswith(COMBAT[:2]) or path in COMBAT[2:])))


def fetch(item):
    rel, url = item
    sha = url.rsplit("?v=", 1)[-1]
    dest = OUT / rel
    if dest.exists() and hashlib.sha256(dest.read_bytes()).hexdigest() == sha:
        return rel, "跳过"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (data fetch script)"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                body = r.read()
            break
        except Exception as e:  # 网络抖动时重试
            if attempt == 2:
                return rel, f"失败：{e}"
            time.sleep(1.5 * (attempt + 1))
    got = hashlib.sha256(body).hexdigest()
    try:
        json.loads(body)
    except ValueError:
        return rel, "失败：不是合法 JSON"
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(body)
    return rel, "完成" if got == sha else "完成（哈希与清单不一致）"


def main():
    shards = "--shards" in sys.argv
    combat = "--combat" in sys.argv
    rows = read_xlsx(MAIN_XLSX)["Manifest资源索引"][1:]
    items = [(r[0], r[4]) for r in rows if r and r[0] and wanted(r[0], shards, combat)]
    print(f"需要 {len(items)} 个文件 -> {OUT.relative_to(ROOT)}")
    with ThreadPoolExecutor(max_workers=4) as ex:
        results = list(ex.map(fetch, items))
    stat = {}
    for rel, s in results:
        stat[s.split("：")[0]] = stat.get(s.split("：")[0], 0) + 1
        if not s.startswith(("完成", "跳过")) or "不一致" in s:
            print(f"  {rel}: {s}")
    print("结果：", "，".join(f"{k} {v}" for k, v in stat.items()))
    cores = len(list((OUT / WANT[0]).glob("*.json"))) if (OUT / WANT[0]).exists() else 0
    print(f"武器核心包 {cores}/69")
    sys.exit(0 if all(s.startswith(("完成", "跳过")) for _, s in results) else 1)


if __name__ == "__main__":
    main()
