"""为每把枪搜出全面战场下“有意义”的满改配装，写到 public/data/loadouts_mp.json。

用法：
    python3 -I scripts/fetch_data.py --shards --combat
    python3 -I scripts/build_loadouts.py

做法：
1. 沿槽位树逐个槽位做动态规划：会影响 TTK 的修正（射程、初速、射速、扳机、伤害、弹匣……）
   合成“配装特征”，同一特征只留面板属性加权分最高的组合。加权分分两种偏好各算一遍：
   开镜 = 后坐力控制 + 据枪稳定性 + 半份操控速度，腰射 = 腰际射击精度 + 操控速度 + 半份后坐力控制。
   遭遇战（TTK 含开镜时间）另算一遍：先让开镜最快，开镜一样快再按开镜偏好挑。
   处理槽位联动（装上某枪管会强制换护木）、额外占用（一体套件占掉枪托等槽位）和枪管长度调校（取初速最高）。
2. 每个特征用 dfttk_engine 精确算出实战参数，再去掉被全面压制的组合
   （射程、初速、射速、扳机、弹匣都不比另一套好；遭遇战另外保留开镜更快的取舍）。
3. 网页在当前距离、命中、权重下从这些候选里挑综合分最高的一套，就是“满改”。

瞄具（瞄准镜、侧瞄具等）按个人习惯选，不参与搜索；战术设备开启后才生效的属性不计入。
"""

import json
import os
import sys
import time
from itertools import product

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from dfttk_engine import MODE, RAW, ROOT, WeaponData, all_weapon_ids, load  # noqa: E402

OUT = os.path.join(ROOT, "public", "data", "loadouts_mp.json")
WEAPONS = os.path.join(ROOT, "public", "data", "weapons_mp.json")

OPTIC = {"瞄准镜", "侧瞄具", "增高座瞄具", "上副瞄具", "护木瞄具", "后瞄准镜", "副镜", "镜座", "遮光罩", "弓瞄具"}
SKIP = {"挂饰", "冲突点"}
REL = {
    "WeaponMainAttribute.MainAttrValues.2", "GBullet_OnlyRange", "GBullet_Range", "GBullet_Velocity",
    "FireInterval", "FireCD", "GRateOfFire", "FireRateMode", "FireDelayTime", "ChamberTime", "GMagCapacity",
    "DamagePointId.HeadDamageRate", "BulletFlyingId_Breakthrough", "AttackerValueId",
    "AttackerValueId.DamageIdGameMode01", "AttackerValueId.DamageIdGameMode02", "AttackerValueId.DefaultDamageId",
}
PANEL = ("3", "4", "5", "6")
RECOIL = ("autoV", "autoH", "singleV", "singleH")  # 后坐力控制、腰际射击精度、操控速度、据枪稳定性
# 不影响 TTK 的配件按哪种玩法挑：面板属性加权求和，取最高
# 开镜：后坐力控制、据枪稳定性各 1 份，操控速度（影响开镜速度）半份，腰射不算
# 腰射：腰际射击精度、操控速度各 1 份，后坐力控制半份，据枪稳定性不算
# 多出的 0.01 只用来在同分时分出先后
AIMS = {
    "ads": {"3": 1.01, "6": 1, "5": 0.51, "4": 0},
    "hip": {"4": 1.01, "5": 1, "3": 0.51, "6": 0},
}
# 遭遇战：TTK 含开镜时间，不影响 TTK 的配件先让开镜最快，开镜一样快再按开镜偏好挑
# （网页的打法只有 架枪 / 遭遇战 / 腰射 三种，腰射不开镜，不需要遭遇战挑法）
MEET = {"ads": "meetAds"}
# 开镜时间 = 曲线(操控速度主属性) × (1 + Σ开镜时间 Mult_A)；69 把枪的曲线都随操控单调下降，
# 配件对它的影响只有这两种（操控主属性 Addend、开镜时间 Mult_A）
HANDLING = "WeaponMainAttribute.MainAttrValues.5"
ADS_T = "GAiming_ADSTime"


def add(a, b):
    return tuple(x + y for x, y in zip(a, b))


def better(a, b):
    """分数元组按字典序比较：a 是否明显优于 b"""
    for x, y in zip(a, b):
        if x > y + 1e-9:
            return True
        if x < y - 1e-9:
            return False
    return False

names = load("locales", "zh-CN", "items.json")["items"]
socket_names = load("locales", "zh-CN", "sockets.json")["sockets"]
providers, display, occupancy = {}, {}, {}
for f in sorted(os.listdir(os.path.join(RAW, "packs", "build-shared", "shards"))):
    p = load("packs", "build-shared", "shards", f)["payload"]
    providers.update(p.get("assembly", {}).get("socketProviders", {}))
    occupancy.update(p.get("assembly", {}).get("extraOccupancy", {}))
    display.update(p.get("display", {}).get("objects", {}))


def slot_name(sid):
    n = socket_names.get(str(sid), f"槽位{sid}")
    return "前导轨" if n == "前导轨test" else n


def usable(iid):
    d = display.get(iid)
    n = names.get(iid)
    return bool(d and d.get("playerSelectable") and not d.get("selectionDisabledReason") and n and not n.startswith("内部配件"))


def on(sock):
    return "modes" not in sock or MODE in sock["modes"]


def merge_sig(a, b):
    out = dict(a)
    for k, v in b.items():
        kind = k[0]
        if kind in ("Addend", "Mult_A", "TUNE"):
            out[k] = round(out.get(k, 0) + v, 9)
            if abs(out[k]) < 1e-12:
                del out[k]
        elif kind == "Mult_C":
            out[k] = round(out.get(k, 1) * v, 9)
        else:
            out[k] = v
    return out


def key_of(sig):
    return tuple(sorted(sig.items()))


class Search:
    """fast=False：同一配装特征留面板加权分最高的组合。
    fast=True（遭遇战）：开镜时间 Mult_A 也算进特征，同一特征先比操控主属性（越高开镜越快），再比面板加权分。"""

    def __init__(self, wd, weights, fast=False):
        self.wd = wd
        self.weights = weights
        self.fast = fast
        self.zero = (0.0, 0.0) if fast else (0.0,)
        wid = wd.id
        # 选配包（selection）只列影响伤害计算的配件，这里用核心包的完整槽位与联动规则
        asm = wd.core["assembly"]
        sel = wd.selection["assembly"]
        self.providers = dict(providers)
        self.providers.update(asm["socketProviders"])
        self.root = [s for s in self.providers[wid]["sockets"] if on(s)]
        rules = {json.dumps(r, sort_keys=True): r for r in
                 asm["coupling"].get(wid, {}).get("rules", []) + (sel.get("coupling") or {}).get(wid, {}).get("rules", [])}
        self.rules = {}
        for r in rules.values():
            self.rules.setdefault(r["targetSocketId"], []).append(r)
        self.occupy = {}
        for src in (occupancy, asm.get("extraOccupancy") or {}, sel.get("extraOccupancy") or {}):
            for k, v in src.items():
                self.occupy.setdefault(k, set()).update(v.get("occupiedSocketIds") or [])
        self._contrib = {}
        self._memo = {}

    def sockets_of(self, iid):
        return [s for s in (self.providers.get(iid) or {}).get("sockets", []) if on(s)]

    def contrib(self, iid):
        """配件对“配装特征”和面板分的贡献。"""
        if iid in self._contrib:
            return self._contrib[iid]
        sig, panel, handling = {}, 0.0, 0.0
        for o in self.wd.part_ops(iid):
            t, m, v = o["target"], o.get("modifier"), o.get("value")
            if t.startswith("DisplayAttrValues.") and t.rsplit(".", 1)[1] in PANEL and m == "Addend":
                panel += self.weights.get(t.rsplit(".", 1)[1], 0) * float(v)
            if self.fast and o.get("operation") == "StaticAttributeModify":
                if t == HANDLING and m == "Addend":
                    handling += float(v)
                elif t == ADS_T and m == "Mult_A" and float(v) != 0:
                    sig = merge_sig(sig, {("Mult_A", ADS_T): float(v)})
            if t not in REL:
                continue
            if m in ("Addend", "Mult_A"):
                if float(v) != 0:
                    sig = merge_sig(sig, {(m, t): float(v)})
            elif m == "Mult_C":
                if float(v) != 1:
                    sig = merge_sig(sig, {(m, t): float(v)})
            else:
                sig = merge_sig(sig, {("Initial", t): v})
        if iid in self.wd.overrides:
            sig = merge_sig(sig, {("OV", iid): 1})
        if self.wd.bound_ammo(iid):
            sig = merge_sig(sig, {("AMMO", iid): 1})
        tune = self.wd.best_tune(iid)
        if tune:
            gain = sum(o["value"] for o in self.wd.tune_ops(iid, tune) if o["target"] == "GBullet_Velocity")
            sig = merge_sig(sig, {("TUNE", "vel"): gain})
        self._contrib[iid] = (sig, (handling, panel) if self.fast else (panel,), tune)
        return self._contrib[iid]

    def options(self, sock, ancestors):
        sid = sock["socketId"]
        name = slot_name(sid)
        rules = self.rules.get(sid, [])
        hit = lambda r: any(i in ancestors for i in r["condition"].get("itemIds") or [])
        forced = [r for r in rules if r["condition"]["type"] == "anyMounted" and r["mountPolicy"] == "forced" and hit(r)]
        forced += [r for r in rules if r["condition"]["type"] == "always" and r["mountPolicy"] == "forced"]
        if forced:
            item = forced[0]["mountedItemId"]
            if name in OPTIC or name in SKIP:
                return [item], name
            return list(dict.fromkeys([item] + [i for i in sock["optionItemIds"] if usable(i)])), name
        default = next((r["mountedItemId"] for r in rules if r["condition"]["type"] == "anyMounted" and hit(r)), None)
        default = default or next((r["mountedItemId"] for r in rules if r["condition"]["type"] == "always"), None)
        if name in OPTIC or name in SKIP:
            return [default], name
        opts = [i for i in sock["optionItemIds"] if usable(i)]
        if default:
            return list(dict.fromkeys([default] + opts)), name
        return [None] + opts, name

    def companions(self, iid, siblings=()):
        """装上 iid 后兄弟槽位被强制换成的配件：[(槽位ID, [强制件, 玩家可改选的配件...])]。"""
        own = {s["socketId"] for s in self.sockets_of(iid)}
        sib = {s["socketId"]: s for s in siblings}
        out = []
        for sid, rules in self.rules.items():
            if sid in own:
                continue
            for r in rules:
                if r["condition"]["type"] == "anyMounted" and r["mountPolicy"] == "forced" and iid in (r["condition"].get("itemIds") or []):
                    alts = [i for i in (sib.get(sid) or {}).get("optionItemIds", []) if usable(i)]
                    out.append((sid, list(dict.fromkeys([r["mountedItemId"]] + alts))))
                    break
        return out

    def solve_list(self, socks, ancestors):
        """依次决定同一宿主下的一组槽位。
        状态：(被占用的槽位, 被强制指定的槽位→配件, 配装特征) → (面板分, 配装, 特征)"""
        socks = self._order(socks)
        empty = (self.zero, (), {})
        states = {(frozenset(), frozenset(), ()): empty}
        for s in socks:
            sid = s["socketId"]
            nxt = {}
            for (blk, frc, _), (pan, build, sigd) in states.items():
                if sid in blk:
                    choices = [((frozenset(), frozenset(), ()), empty)]
                else:
                    choices = list(self.solve_socket(s, ancestors, tuple(socks), dict(frc).get(sid)).items())
                for (b2, f2, _), (p2, build2, sig2) in choices:
                    nsig = merge_sig(sigd, sig2)
                    k = (blk | b2, frc | f2, key_of(nsig))
                    val = (add(pan, p2), build + build2, nsig)
                    if k not in nxt or better(val[0], nxt[k][0]):
                        nxt[k] = val
            states = nxt
        return states

    def _order(self, socks):
        """会占用/强制改动同级槽位的槽位先决定（拓扑排序，出现环时按原顺序）。"""
        ids = [s["socketId"] for s in socks]
        edges = {sid: set() for sid in ids}
        for s in socks:
            for i in s["optionItemIds"]:
                tgt = set(self.occupy.get(i, set())) | {t for t, _ in self.companions(i, socks)}
                edges[s["socketId"]] |= (tgt & set(ids)) - {s["socketId"]}
        indeg = {sid: 0 for sid in ids}
        for a, bs in edges.items():
            for b in bs:
                indeg[b] += 1
        order, left = [], list(socks)
        while left:
            nxt = next((s for s in left if indeg[s["socketId"]] == 0), left[0])
            left.remove(nxt)
            order.append(nxt)
            for b in edges[nxt["socketId"]]:
                indeg[b] -= 1
        return order

    def solve_socket(self, sock, ancestors, siblings=(), forced=None):
        """一个槽位的所有选择。forced：同级别的配件强制指定的配件（玩家仍可改装其他可选件）。"""
        mk = (sock["socketId"], tuple(sock["optionItemIds"]), ancestors, tuple(s["socketId"] for s in siblings), forced)
        if mk in self._memo:
            return self._memo[mk]
        opts, name = self.options(sock, ancestors)
        if forced:
            keep = [] if name in OPTIC or name in SKIP else [i for i in sock["optionItemIds"] if usable(i)]
            opts = list(dict.fromkeys([forced] + keep))
        res = {}
        for iid in opts:
            if iid is None:
                cand = {(frozenset(), frozenset(), ()): (self.zero, (), {})}
            else:
                sig, pan, tune = self.contrib(iid)
                blocked = frozenset(self.occupy.get(iid, set()))
                frc = frozenset((tsid, alts[0]) for tsid, alts in self.companions(iid, siblings))
                build = ((name, iid, tuple(sorted(tune.items()))),)
                children = list(self.sockets_of(iid))
                kids = self.solve_list(children, ancestors + (iid,)) if children else {(frozenset(), frozenset(), ()): (self.zero, (), {})}
                cand = {}
                for _, (p2, build2, sig2) in kids.items():
                    nsig = merge_sig(sig, sig2)
                    k = (blocked, frc, key_of(nsig))
                    val = (add(pan, p2), build + build2, nsig)
                    if k not in cand or better(val[0], cand[k][0]):
                        cand[k] = val
            for k, v in cand.items():
                if k not in res or better(v[0], res[k][0]):
                    res[k] = v
        self._memo[mk] = res
        return res

    def run(self):
        states = self.solve_list(self.root, (self.wd.id,))
        return [v for v in states.values()]


def intervals(st, n=8):
    m, out = st["mech"], []
    for i in range(2, n + 1):
        if m["type"] == "firstShots":
            out.append(60000 / (m["rpm"] if i <= m["count"] else m["laterRpm"]))
        elif m["type"] == "burst":
            out.append(m["gapMs"] if (i - 1) % m["size"] == 0 else 60000 / m["innerRpm"])
        elif m["type"] == "scaled":
            sc = m["scales"][i - 2] if i - 2 < len(m["scales"]) else m["sustained"]
            out.append(60000 / st["rpm"] * sc)
        else:
            out.append(60000 / st["rpm"])
    cum, t = [], 0.0
    for x in out:
        t += x
        cum.append(t)
    return cum


MAG_AT = 3  # perf() 里弹匣的位置


def perf(st):
    return [st["rangeScale"], st["vel"], -st["triggerMs"], st["mag"]] + [-x for x in intervals(st)]


def dominated(a, b):
    """b 是否全面不差于 a 且至少一项更好"""
    ge = all(y >= x - 1e-9 for x, y in zip(a, b))
    gt = any(y > x + 1e-9 for x, y in zip(a, b))
    return ge and gt


TUNE_LABEL = {"length": "枪管长度"}


def tune_text(t):
    """调校写成可读文字，如“枪管长度 +10”"""
    out = []
    for k, v in sorted(dict(t).items()):
        kind = k.split(":")[-2] if k.count(":") >= 2 else k
        out.append(f"{TUNE_LABEL.get(kind, kind)} {float(v):+g}")
    return "，".join(out)


def stats_out(st):
    keep = {k: st[k] for k in ("dmg", "mult", "rpm", "triggerMs", "mech", "pellets", "vel", "range", "falloff", "mag", "mode")}
    keep["rpm"] = round(keep["rpm"], 4)
    keep["vel"] = round(keep["vel"], 3)
    keep["triggerMs"] = round(keep["triggerMs"], 3)
    keep["mult"] = {k: round(v, 4) for k, v in keep["mult"].items()}
    if keep["mech"]["type"] in ("burst", "firstShots"):
        keep["mech"] = {k: (round(v, 4) if isinstance(v, float) else v) for k, v in keep["mech"].items()}
    last = keep["falloff"][-1]
    if last["to"] is not None and last["to"] >= 999:
        last = dict(last, to=None)
        keep["falloff"] = keep["falloff"][:-1] + [last]
    return keep


def bare_mounted(wd, search):
    sel = []

    def walk(socks, anc):
        for s in socks:
            name = slot_name(s["socketId"])
            # 裸枪：只装默认件（规则指定的默认件 / 强制件）
            rules = search.rules.get(s["socketId"], [])
            dflt = None
            for r in rules:
                cond = r["condition"]
                if cond["type"] == "always" or any(i in anc for i in cond.get("itemIds") or []):
                    dflt = r["mountedItemId"]
                    if cond["type"] == "anyMounted":
                        break
            if dflt:
                sel.append((name, dflt))
                walk(search.sockets_of(dflt), anc + (dflt,))
    walk(search.root, (wd.id,))
    # 兄弟槽位的强制联动（如枪管 → 护木）
    mounted = [i for _, i in sel]
    for sid, rules in search.rules.items():
        for r in rules:
            if r["condition"]["type"] == "anyMounted" and r["mountPolicy"] == "forced" and any(i in mounted for i in r["condition"].get("itemIds") or []):
                if r["mountedItemId"] not in mounted:
                    sel = [(n, i) for n, i in sel if slot_name(sid) != n] + [(slot_name(sid), r["mountedItemId"])]
                    mounted = [i for _, i in sel]
    return sel


def main():
    t0 = time.time()
    weapons = json.load(open(WEAPONS, encoding="utf-8"))["weapons"]
    order = [w["id"] for w in weapons]
    out, report, used = {}, [], set()
    for wid in order:
        wd = WeaponData(wid)
        kept_by_aim = {}
        jobs = [(aim, weights, False) for aim, weights in AIMS.items()] + [(key, AIMS[aim], True) for aim, key in MEET.items()]
        for aim, weights, fast in jobs:
            s = Search(wd, weights, fast)
            if not fast:
                s_plain = s  # part() 判断“是否影响 TTK”用普通搜索的特征
            cands = []
            for _, build, _ in s.run():
                mounted = [iid for _, iid, _ in build]
                tunes = {iid: dict(t) for _, iid, t in build if t}
                st = wd.compute(mounted, tunes)
                panel = sum(weights.get(k, 0) * st["panelRaw"][k] for k in PANEL)
                # 遭遇战先比开镜时间（越短越好），再比面板加权分
                cands.append((st, (-st["adsSec"], panel) if fast else (panel,), build))
            # 去掉被全面压制的组合；伤害/弹丸/倍率不同的分组比较。同一组 TTK 参数取分数最高的配件
            groups = {}
            for c in cands:
                g = (round(c[0]["dmg"], 6), tuple(sorted(c[0]["mult"].items())), c[0]["pellets"], c[0]["mech"]["type"])
                groups.setdefault(g, []).append(c)
            uniq = {}
            for g, cs in groups.items():
                for c in cs:
                    k = (g, tuple(round(x, 6) for x in perf(c[0])))
                    if k not in uniq or better(c[1], uniq[k][1]):
                        uniq[k] = c
            kept_by_aim[aim] = uniq
        ads, hip = kept_by_aim["ads"], kept_by_aim["hip"]
        meet = {a: kept_by_aim[MEET[a]] for a in MEET}
        if not (set(ads) == set(hip) and all(set(m) == set(ads) for m in meet.values())):
            print("  ！各偏好候选的 TTK 参数不一致：", names.get(wid, wid))
        # 去掉被全面压制的组合（伤害/弹丸/倍率相同的才比较）：
        # 1. 射程、初速、扳机、弹匣、射速都不比另一套好
        # 2. 遭遇战 TTK 含开镜时间：再按遭遇战挑法（开镜最快）的开镜时间补上开镜更快的轻量配法，这部分不比弹匣
        #    （弹匣只影响续航分，大弹匣通常拖慢开镜）
        # 3. 按开镜/腰射挑法的开镜时间补上的那几套也留着；只因第 2 条才留下的标 meet=1，架枪时不参与。
        #    综合分里的“距离容错”不随射击参数单调，多出的候选在架枪时偶尔会胜出，这样架枪结果和以前完全一样
        def front(vec):
            return {k for k in ads if not any(k2[0] == k[0] and dominated(vec[k], vec[k2]) for k2 in ads if k2 != k)}
        no_mag = lambda k: [x for i, x in enumerate(k[1]) if i != MAG_AT]
        keep = front({k: list(k[1]) for k in ads})
        for side in (ads, hip):
            keep |= front({k: no_mag(k) + [-side.get(k, ads[k])[0]["adsMs"]] for k in ads})
        meet_only = set()
        for side in meet.values():
            meet_only |= front({k: no_mag(k) + [-side.get(k, ads[k])[0]["adsMs"]] for k in ads})
        meet_only -= keep
        ads = {k: c for k, c in ads.items() if k in keep or k in meet_only}
        bare_sel = bare_mounted(wd, s_plain)
        bare = wd.compute([i for _, i in bare_sel])

        def part(n, i, t=()):
            used.add(i)
            # 第 3 项：这个配件是否改变 TTK 相关属性（1）还是只加面板（0）
            return [n, i, 1 if s_plain.contrib(i)[0] else 0] + ([tune_text(t)] if t else [])

        def feel(st):
            # 开镜时间（毫秒）和后坐力倍率（相对裸枪：连射垂直、连射水平、单点垂直、单点水平，同 dfttk 保留两位）
            r = [st["recoil"][k] / bare["recoil"][k] if bare["recoil"][k] else 1 for k in RECOIL]
            return {"adsMs": st["adsMs"], "recoil": [round(x, 2) for x in r]}

        def side(c):
            st, _, build = c
            return {"panel": [st["panel"][k] for k in "23456"], **feel(st),
                    "build": [part(n, i, t) for n, i, t in build if usable(i)]}

        variants = []
        for k in sorted(ads, key=lambda k: (-ads[k][0]["rangeScale"], k[1])):
            v = {"stats": stats_out(ads[k][0]), "ads": side(ads[k]), "hip": side(hip.get(k, ads[k]))}
            # 遭遇战挑法和已有的一样时只写名字，省体积
            for a in MEET:
                m = side(meet[a].get(k, ads[k]))
                v[MEET[a]] = next((n for n in ("ads", "hip", "meetAds") if n in v and v[n] == m), m)
            if k in meet_only:
                v["meet"] = 1
            variants.append(v)
        out[wid] = {
            "bare": {"stats": stats_out(bare), "panel": [bare["panel"][k] for k in "23456"], **feel(bare),
                     "build": [part(n, i) for n, i in bare_sel if usable(i)]},
            "variants": variants,
        }
        report.append((len(cands), len(variants), names.get(wid, wid)))
    data = {
        "meta": {
            "source": "dfttk.com 武器战斗包 / 选配包 / 配件分片（全面战场 mp），按 dfttk 网页的计算公式",
            "panel": ["射程", "后坐力控制", "腰际射击精度", "操控速度", "据枪稳定性"],
            "recoil": ["连射垂直后坐倍率", "连射水平后坐倍率", "单点垂直后坐倍率", "单点水平后坐倍率"],
            "note": "候选配装：影响 TTK 的组合都保留；不影响 TTK 的配件分两种偏好挑——开镜（后坐力控制 + 据枪稳定性 + 半份操控速度）和腰射（腰际射击精度 + 操控速度 + 半份后坐力控制），各取加权分最高的；遭遇战（meetAds）先取开镜最快，开镜一样快再按开镜偏好挑。瞄具不参与搜索，战术设备开启后的属性不计入。",
        },
        "items": {i: [names[i], (display.get(i) or {}).get("rarityId") or ""] for i in sorted(used)},
        "weapons": out,
    }
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    report.sort()
    print(f"写出 {os.path.relpath(OUT, ROOT)}：{len(out)} 把枪，{os.path.getsize(OUT) // 1024} KB，用时 {time.time() - t0:.1f}s")
    print("候选数（搜索结果 → 保留）最多：", "，".join(f"{n} {a}→{b}" for a, b, n in report[-6:]))
    print("保留合计：", sum(b for _, b, _ in report))


if __name__ == "__main__":
    main()
