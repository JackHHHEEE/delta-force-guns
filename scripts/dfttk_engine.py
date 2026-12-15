"""按 dfttk.com 网页里的计算逻辑，算出一把枪在某套配装下（全面战场 mp）的实战参数。

只实现和 TTK、弹匣、面板属性有关的部分，公式对照 dfttk 前端的
weaponBuilderV3FireControl / combatRuntimeV3 模块：

- 修正值分桶：最终值 = ((替换值 或 基础值) + Σ加值) × (1 + ΣMult_A) × ΠMult_C
- 主属性 2（射程）改变时，同样的修正也作用到初速（directRuleTargets），
  射程本身按曲线映射后再按“当前有效射程 / 基础有效射程”缩放全部衰减距离
- 枪管长度等调校单独成桶，最后乘到初速上
- 射速 = 60 / (射击间隔 × GRateOfFire)，并处理连发、前几发高射速、间隔序列等特殊射击机制
- 主属性 2~6 按 attributeRules 的曲线映射（AbsoluteMapping / AbsoluteMappingThenScale / DeltaMapping /
  DeltaMappingThenScale）写回对应属性，对照 weaponBuilderV3FireControl 的 R()；
  开镜时间、连射/单点后坐倍率对照 weaponBuilderV3AttributeCalculator
"""

import glob
import json
import math
import os
import struct

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, "raw_data", "dfttk")
MODE = "mp"

FIRE_TARGETS = ("FireCD", "FireInterval", "SuppportFireModes", "GFiremode", "DefaultFireMode", "FireRateMode",
                "bEnableVariableFireRate")


def load(*parts):
    with open(os.path.join(RAW, *parts), encoding="utf-8") as f:
        return json.load(f)


_SHARED = {}


def shared_effects():
    """配件分片里的全部修正项：{配件ID: {模式: [修正项]}}"""
    if not _SHARED:
        for f in sorted(glob.glob(os.path.join(RAW, "packs", "build-shared", "shards", "*.json"))):
            with open(f, encoding="utf-8") as fh:
                _SHARED.update(json.load(fh)["payload"].get("effectsByItemId", {}))
    return _SHARED


_CURVES = {}


def shared_curves():
    """配件分片里共用的曲线（操控、后坐力控制等默认曲线）"""
    if not _CURVES:
        for f in sorted(glob.glob(os.path.join(RAW, "packs", "build-shared", "shards", "*.json"))):
            with open(f, encoding="utf-8") as fh:
                _CURVES.update(json.load(fh)["payload"].get("curves") or {})
    return _CURVES


def fround(x):
    """JS 的 Math.fround：转成 32 位浮点"""
    return struct.unpack("f", struct.pack("f", x))[0]


def curve_at(curve, x):
    """对照 dfttk 的曲线取值 E()：RCIM_Cubic 段用 Hermite 三次插值，其余线性"""
    pts = sorted((curve or {}).get("points", []), key=lambda p: p["inputValue"])
    if not pts:
        return 0.0
    if x <= pts[0]["inputValue"]:
        return pts[0]["outputValue"]
    if x >= pts[-1]["inputValue"]:
        return pts[-1]["outputValue"]
    for a, b in zip(pts, pts[1:]):
        if x <= b["inputValue"]:
            span = b["inputValue"] - a["inputValue"]
            if span <= 0:
                return a["outputValue"]
            t = (x - a["inputValue"]) / span
            if a.get("interpolationMode") != "RCIM_Cubic":
                return a["outputValue"] + (b["outputValue"] - a["outputValue"]) * t
            t2, t3 = t * t, t * t * t
            return ((2 * t3 - 3 * t2 + 1) * a["outputValue"] + (t3 - 2 * t2 + t) * span * a.get("leaveTangent", 0)
                    + (-2 * t3 + 3 * t2) * b["outputValue"] + (t3 - t2) * span * b.get("arriveTangent", 0))
    return pts[-1]["outputValue"]


class Buckets(dict):
    def add(self, target, modifier, value):
        try:
            v = float(value)
        except (TypeError, ValueError):
            return
        if not math.isfinite(v):
            return
        b = self.setdefault(target, {"initial": None, "addend": 0.0, "multA": 0.0, "multC": 1.0})
        if modifier in ("Initial", "final"):
            b["initial"] = v
        elif modifier == "Addend":
            b["addend"] += v
        elif modifier == "Mult_A":
            b["multA"] += v
        elif modifier == "Mult_C":
            b["multC"] *= v

    def value(self, target, base):
        b = self.get(target)
        if not b:
            return float(base or 0)
        start = float(base or 0) if b["initial"] is None else b["initial"]
        return (start + b["addend"]) * (1 + b["multA"]) * b["multC"]

    def value_with(self, target, extra, base):
        """对照 dfttk 的 j()：把 extra 桶的 Mult_A 加到 target 上（单点后坐 = 连射后坐 + 单点/连发修正）"""
        b = self.get(target)
        a = (self.get(extra) or {}).get("multA", 0.0)
        if not b:
            return float(base or 0) * (1 + a)
        start = float(base or 0) if b["initial"] is None else b["initial"]
        return (start + b["addend"]) * (1 + b["multA"] + a) * b["multC"]


class WeaponData:
    """一把枪在 dfttk 里的全部资料：战斗包、选配包、核心包。"""

    def __init__(self, wid):
        self.id = wid
        self.combat = load("packs", "combat", "weapons", f"{wid}.json")
        self.selection = load("packs", "selection", "weapons", f"{wid}.json")
        self.core = load("packs", "build-shared", "cores", f"{wid}.json")["payload"]
        c = self.combat
        self.weapon = c["weapon"]
        self.sdk = self.weapon["fireControl"].get("sdkTiming")
        self.special = c["combat"].get("specialFire") or {}
        self.overrides = self.special.get("itemOverrides") or {}
        # 主属性 2~6 的映射规则：核心包里是全的（战斗包只留了射程）
        rules = self.core.get("attributeRules") or c.get("attributeRules") or {}
        self.rules = dict(rules.get("defaults") or {})
        self.rules.update(rules.get("weaponOverrides") or {})
        self.curves = {**shared_curves(), **(self.core.get("curves") or {}), **(c.get("curves") or {})}
        self.handling = self.core.get("handling") or {}
        self.core_weapon = self.core.get("weapon") or self.weapon
        self._part_cache = {}
        self.weapon_ops = [o for o in self._weapon_ops_raw() if not self._skip(o, wid, "weapon")]
        # dfttk 的特例：这两把机枪要扣掉参考枪托给操控速度加的值
        ref = {"18040000002": "13120000268", "18040000004": "13120000336"}.get(wid)
        if ref:
            for o in self._ops(ref):
                if (o.get("operation") == "StaticAttributeModify" and o.get("modifier") == "Addend"
                        and o.get("target") == "WeaponMainAttribute.MainAttrValues.5"):
                    self.weapon_ops.append(dict(o, value=-float(o["value"])))

    # —— 修正项 ——
    def _weapon_ops_raw(self):
        """武器自身的修正项：核心包里是全的（含操控、腰射等主属性），战斗包只留了伤害相关的"""
        e = ((self.core.get("effectsByItemId") or {}).get(self.id) or {}).get(MODE)
        return list(e) if isinstance(e, list) else self._ops(self.id)

    def _ops(self, item_id):
        """战斗包只留了影响伤害的修正项；配件分片里是完整的（含面板属性），两者在伤害相关项上一致。"""
        e = None
        if item_id != self.id:
            e = (shared_effects().get(item_id) or {}).get(MODE)
        if not isinstance(e, list):
            e = (self.combat.get("effectsByItemId") or {}).get(item_id, {}).get(MODE)
        return list(e) if isinstance(e, list) else []

    def _skip(self, op, item_id, kind):
        """对照 dfttk 的 E()：哪些修正项不参与计算。"""
        target = op.get("target", "")
        fire = any(t.lower() in target.lower() for t in FIRE_TARGETS)
        if kind == "weapon":
            if op.get("scope") == "TacticalEffective":
                return True
            return fire and not (self.sdk and target in ("FireCD", "FireRateMode", "FireInterval"))
        ov = self.overrides.get(item_id)
        if not ov:
            return False
        if target.lower() in ("fireinterval", "grateoffire"):
            return (ov.get("baseStatModifiers") or {}).get("fireRate") is not None
        if fire:
            return not (self.sdk and target in ("FireCD", "FireRateMode"))
        bsm = ov.get("baseStatModifiers") or {}
        if bsm.get("muzzleVelocity") is not None and target.lower() == "gbullet_velocity":
            return True
        if target in ("BulletFlyingId", "BulletFlyingId_Breakthrough") and bsm.get("muzzleVelocity") is None:
            return False
        import re
        return bool(ov.get("combatOverride")) and bool(
            re.search(r"(?:DefaultDamageId|DamageIdGameMode0[12]|AttackerValueId|BulletFlyingId|GBullet_Range|DamagePointId)", target, re.I))

    def part_ops(self, item_id):
        """配件自身的修正项（不含战术设备开启时才生效的部分）。"""
        if item_id not in self._part_cache:
            self._part_cache[item_id] = [
                o for o in self._ops(item_id)
                if o.get("scope") != "TacticalEffective" and not self._skip(o, item_id, "part")
            ]
        return self._part_cache[item_id]

    def tune_ids(self, item_id):
        p = (self.combat.get("parts") or {}).get(item_id) or {}
        return p.get("tuneIds") or []

    def best_tune(self, item_id):
        """每个调校取对初速最有利的值（目前数据里的调校只有枪管长度 → 初速）。返回 {tuneId: value}。"""
        out = {}
        for tid in self.tune_ids(item_id):
            t = (self.combat.get("tunes") or {}).get(tid)
            if not t:
                continue
            rng = t.get("range") or {}
            lo, hi, step = rng.get("minValue", 0), rng.get("maxValue", 0), rng.get("step") or 1
            best, best_gain = None, 0.0
            n = int(round((hi - lo) / step)) if step else 0
            for k in range(n + 1):
                x = lo + k * step
                gain = 0.0
                for fn in t.get("functions") or []:
                    if fn.get("target") == "GBullet_Velocity" and fn.get("modifier") == "Mult_A":
                        gain += curve_at(self.combat["curves"].get(fn["curveId"]), x)
                if gain > best_gain + 1e-12:
                    best, best_gain = round(x, 4), gain
            if best is not None:
                out[tid] = best
        return out

    def tune_ops(self, item_id, values):
        ops = []
        for tid, x in (values or {}).items():
            t = (self.combat.get("tunes") or {}).get(tid)
            for fn in (t or {}).get("functions") or []:
                v = curve_at(self.combat["curves"].get(fn["curveId"]), x)
                ops.append({"operation": "StaticAttributeModify", "target": fn["target"], "modifier": fn["modifier"],
                            "value": v, "scope": "NONE", "tune": True})
        return ops

    def bound_ammo(self, item_id):
        p = (self.combat.get("parts") or {}).get(item_id) or {}
        return (p.get("boundAmmoByMode") or {}).get(MODE)

    # —— 计算 ——
    def _buckets(self, ops):
        b = Buckets()
        for o in ops:
            if o.get("operation") not in ("StaticAttributeModify", "StaticAttributeReplace"):
                continue
            t = o["target"]
            b.add(t, o.get("modifier"), o.get("value"))
            if t == "GBullet_OnlyRange":
                b.add("GBullet_Range", o.get("modifier"), o.get("value"))
            if t == "SprintToFireSpeed":
                b.add("GSprintToFireTime", o.get("modifier"), o.get("value"))
            if t.startswith("WeaponMainAttribute.MainAttrValues."):
                rule = self.rules.get(t.rsplit(".", 1)[1])
                if rule and rule.get("directRuleTargets"):
                    mapped = {m["target"] for m in rule.get("curveMappings") or []}
                    for dt in rule["directRuleTargets"]:
                        if dt not in mapped:
                            b.add(dt, o.get("modifier"), o.get("value"))
        attrs = self.weapon["attributes"]
        main = {k: b.value(f"WeaponMainAttribute.MainAttrValues.{k}", attrs["mainAttrValues"].get(k)) for k in "23456"}
        disp = {k: b.value(f"DisplayAttrValues.{k}", attrs["displayAttrValues"].get(k)) for k in "23456"}
        return b, main, disp

    def compute(self, mounted, tunes=None):
        """mounted: 已安装的配件 ID 列表；tunes: {配件ID: {调校ID: 值}}。"""
        c = self.combat
        cb = c["combat"]
        ops = list(self.weapon_ops)
        tune_ops = []
        for iid in mounted:
            ops += self.part_ops(iid)
            tune_ops += self.tune_ops(iid, (tunes or {}).get(iid))
        bound = [a for a in (self.bound_ammo(i) for i in mounted) if a]
        ammo = bound[0] if bound else None
        if ammo and (not ammo.get("supportedModes") or MODE in ammo["supportedModes"]):
            ops += ammo.get("operations") or []
        else:
            ammo = None

        refs = self.weapon["references"]["modes"][MODE]
        attackers = cb.get("attackerProfiles", {}).get(MODE, {})
        damage_id = attackers.get(refs["attackerProfileId"], {}).get("damageProfileId")
        bullet_id = refs["bulletProfileId"]
        for o in ops:
            if o.get("operation") != "StaticAttributeReplace":
                continue
            t, v = o["target"], str(o.get("value"))
            if t == "BulletFlyingId_Breakthrough":
                bullet_id = v
            elif any(k in t for k in ("DefaultDamageId", "DamageIdGameMode01", "DamageIdGameMode02")):
                damage_id = v
            elif t == "AttackerValueId":
                damage_id = attackers.get(v, {}).get("damageProfileId") or damage_id
        if ammo and (ammo.get("referenceOverrides") or {}).get("bulletProfileId"):
            bullet_id = ammo["referenceOverrides"]["bulletProfileId"]
        dmg_p = cb["damageProfiles"][damage_id]
        bul_p = cb["bulletProfiles"][bullet_id]

        main_b, main_attr, disp_attr = self._buckets(ops)
        tune_b = self._buckets(tune_ops)[0] if tune_ops else None

        base_range = bul_p.get("validDistanceCm") or next((d for d in bul_p.get("attenuationDistancesCm", []) if d > 0), 0)
        base_vel = bul_p.get("initialSpeedCmPerSecond") or 0
        aiming = (self.handling.get("aimingProfiles") or {}).get(self.core_weapon["references"].get("aimingProfileId")) or {}
        base_ads = aiming.get("adsOnTimeSeconds") or 0
        # 各属性的基础值（对照 dfttk 的 L()），AbsoluteMappingThenScale 按它缩放
        base_targets = {"GBullet_Range": base_range, "GBullet_Velocity": base_vel, "GAiming_ADSTime": base_ads,
                        "GSprintToFireTime": self.core_weapon.get("timings", {}).get("sprintToFireSeconds") or 0,
                        "GRecoil_H": 1, "GRecoil_V": 1}
        # 主属性 2~6 → 曲线映射（对照 dfttk 的 R()）
        independent = bool(self.core_weapon.get("attributes", {}).get("independentCurve"))
        base_main = self.weapon["attributes"]["mainAttrValues"]
        for k in "23456":
            cur, base = main_attr[k], base_main.get(k)
            for m in (self.rules.get(k) or {}).get("curveMappings") or []:
                curve = self.curves.get((m.get("curveIds") or {}).get(MODE))
                if not curve:
                    continue
                kind, tg = m.get("mappingType"), m["target"]
                if kind == "AbsoluteMapping":
                    main_b.add(tg, "Initial", curve_at(curve, cur))
                elif kind == "AbsoluteMappingThenScale":
                    ref = curve_at(curve, base)
                    scale = (base_targets.get(tg) or 0) / ref if ref else 1
                    main_b.add(tg, "Initial", curve_at(curve, cur) * scale)
                elif kind in ("DeltaMapping", "DeltaMappingThenScale"):
                    zero = 0.0 if kind == "DeltaMapping" else 1.0
                    shift = 0.0
                    if not independent:
                        pts = [p for p in curve.get("points") or [] if abs(p["outputValue"] - zero) < 1e-9]
                        pts.sort(key=lambda p: abs(p["inputValue"]))
                        shift = pts[0]["inputValue"] if pts else 0.0
                    v = curve_at(curve, cur - base + shift)
                    main_b.add(tg, "Addend" if kind == "DeltaMapping" else "Mult_C", v)

        def value(target, base):
            v = main_b.value(target, base)
            return tune_b.value(target, v) if tune_b else v

        range_scale = value("GBullet_Range", base_range) / base_range if base_range else 1.0

        # 物品级特殊覆盖（换射击模式、整套伤害等）
        active = [
            (iid, self.overrides[iid]) for iid in mounted
            if iid in self.overrides and all(r in mounted for r in self.overrides[iid].get("requiresItemIds") or [])
        ]
        active.sort(key=lambda kv: len(kv[1].get("requiresItemIds") or []))
        combat_ov = [ov["combatOverride"] for _, ov in active if ov.get("combatOverride")]
        hit = dict(dmg_p["hitboxMultipliers"])
        base_damage = dmg_p["baseDamage"]
        valid_cm = bul_p.get("validDistanceCm") or 0
        att_d = list(bul_p.get("attenuationDistancesCm") or [])
        att_r = list(bul_p.get("attenuationRates") or [])
        if combat_ov:
            co = combat_ov[-1]
            base_damage = co["damage"]
            hit = {"head": co["headMultiplier"], "upperChest": co["chestMultiplier"], "lowerChest": co["abdomenMultiplier"],
                   "upperArm": co["upperArmMultiplier"], "lowerArm": co["lowerArmMultiplier"],
                   "thigh": co["thighMultiplier"], "lowerLeg": co["calfMultiplier"]}
            segs = [(float(co.get(f"range{i}") or 0), float(co.get(f"decay{i}") or 0)) for i in range(1, 6)]
            segs = [s for s in segs if s[0] > 0]
            first = segs[0] if segs else (valid_cm / 100, 1)
            valid_cm = first[0] * 100
            att_d = [s[0] * 100 for s in segs[1:]]
            att_r = [s[1] for s in segs[1:]]
        head = value("DamagePointId.HeadDamageRate", hit["head"])

        r3 = lambda v: round(v + 2 ** -52, 3)
        valid_m = r3(valid_cm * range_scale / 100)
        falloff, prev = [{"from": 0, "to": valid_m, "rate": 1}], valid_m
        for i, d in enumerate(att_d):
            to = r3(d * range_scale / 100)
            rate = att_r[i] if i < len(att_r) else (att_r[-1] if att_r else 1)
            falloff.append({"from": prev, "to": to, "rate": rate})
            prev = to

        fire_rate_mul = 1.0
        vel_mul = 1.0
        for _, ov in active:
            bsm = ov.get("baseStatModifiers") or {}
            fire_rate_mul *= 1 + float(bsm.get("fireRate") or 0)
            vel_mul *= 1 + float(bsm.get("muzzleVelocity") or 0)
        fc = self.weapon["fireControl"]
        base_interval = fc["fireIntervalSeconds"]
        interval = value("FireInterval", base_interval) * value("GRateOfFire", 1)
        legacy_rpm = 60 / interval * fire_rate_mul if interval > 0 else 0
        base_rpm = 60 / base_interval if base_interval > 0 else 0
        vel = value("GBullet_Velocity", base_vel) * vel_mul / 100

        fire = self._fire(mounted, active, value, legacy_rpm / base_rpm if base_rpm else 1, legacy_rpm)

        pellets = (self.weapon["ammunition"].get("baseProjectileCount") or 1) * float((ammo or {}).get("projectileMultiplier") or 1)
        mag = math.floor(value("GMagCapacity", self.weapon["ammunition"]["clipCapacity"]) + 1e-9)
        ammo_mul = float((ammo or {}).get("damageMultiplier") or 1)
        limb_mul = float((ammo or {}).get("limbDamageMultiplier") or 1)
        return {
            "dmg": base_damage * ammo_mul,
            "mult": {
                "head": head,
                "upper": hit["upperChest"],
                "lower": hit["lowerChest"],
                "arm": hit["upperArm"] * limb_mul,
                "leg": hit["lowerLeg"] * limb_mul,
            },
            "rpm": fire["rpm"],
            "triggerMs": fire["triggerMs"],
            "mech": fire["mech"],
            "mode": fire["mode"],
            "pellets": pellets,
            "vel": vel,
            "range": valid_m,
            "rangeScale": range_scale,
            "falloff": falloff,
            "mag": mag,
            "panel": {k: round(disp_attr[k]) for k in "23456"},
            "panelRaw": disp_attr,
            "main": main_attr,
            # 开镜时间（毫秒，dfttk 取整方式：floor(fround(秒) × 1000)）
            "adsMs": math.floor(fround(value("GAiming_ADSTime", base_ads)) * 1000),
            "adsSec": value("GAiming_ADSTime", base_ads),
            # 后坐力原始倍率；网页显示的是相对裸枪的比值
            "recoil": {
                "autoV": value("GRecoil_V", 1), "autoH": value("GRecoil_H", 1),
                "singleV": main_b.value_with("GRecoil_V", "GRecoil_V_singleorburst", 1),
                "singleH": main_b.value_with("GRecoil_H", "GRecoil_H_singleorburst", 1),
            },
        }

    def _fire(self, mounted, active, value, ratio, legacy_rpm):
        wp = self.special.get("weaponProfile") or {}
        modes = list(wp.get("supportedModes") or self.weapon["fireControl"]["supportedModes"])
        rules = list(wp.get("fireScheduleRules") or [])
        unmod = self.special.get("explicitlyUnmodeled") or {}
        status = wp.get("scheduleStatus") or ("unmodeled" if unmod.get("weapon") else "ordinary")
        delay = float(wp.get("triggerDelayMs") or 0)
        for _, ov in active:
            if ov.get("supportedModes"):
                modes = list(ov["supportedModes"])
            pol = ov.get("schedulePolicy")
            if pol == "clear":
                rules = []
            elif pol == "replace":
                rules = list(ov.get("fireScheduleRules") or [])
            if pol == "clear":
                status = "ordinary"
            elif rules:
                status = "modeled"
            delay += float(ov.get("triggerDelayModifierMs") or 0)
        if any(i in (unmod.get("items") or {}) for i in mounted):
            status = "unmodeled"

        scaled = []
        for r in rules:
            r = dict(r)
            if r["mode"] == "intervalScaleSequence" or r.get("scaleWithFireRateModifier") is False:
                pass
            elif r["mode"] == "repeatedBurst":
                r["rpm"] *= ratio
                r["interBurstIntervalMs"] /= ratio
            else:
                r["rpm"] *= ratio
                if r.get("sustainedRpm"):
                    r["sustainedRpm"] *= ratio
            scaled.append(r)

        sdk = self.sdk
        sdk_state = None
        if sdk:
            rate_mode = "Burst" if value("FireRateMode", 1 if sdk.get("fireRateMode") == "Burst" else 0) == 1 else "Auto"
            fi = value("FireInterval", sdk["fireInterval"])
            rs = value("GRateOfFire", 1)
            n = sdk.get("burstCount") or 0
            shot = (((n - 1) * sdk["burstFireInterval"] + sdk["burstFireCd"]) / n if rate_mode == "Burst" and n else fi) * rs
            sdk_state = {"rateMode": rate_mode, "fireInterval": fi, "rateScale": rs, "shot": shot,
                         "fireDelayTime": value("FireDelayTime", sdk.get("fireDelayTime") or 0)}

        status_for_pick = "modeled" if sdk_state and sdk_state["rateMode"] == "Burst" and status != "unmodeled" else status
        if "Auto" in modes:
            mode = "Auto"
        elif "Burst" in modes and (status_for_pick == "modeled" or any(r["mode"] == "repeatedBurst" for r in scaled)):
            mode = "Burst"
        else:
            mode = modes[0] if modes else None

        def keep(r):
            if r["mode"] == "repeatedBurst":
                return mode == "Burst"
            if r["mode"] in ("firstShotsRpm", "intervalScaleSequence"):
                return mode == "Auto"
            return True

        chosen = [r for r in scaled if keep(r)]
        special = (any(ov.get("fireScheduleRules") for _, ov in active)
                   or any(r["mode"] in ("firstShotsRpm", "intervalScaleSequence") for r in rules) or status == "unmodeled")

        if sdk_state and not special:
            s = sdk_state
            burst = mode == "Burst" and s["rateMode"] == "Burst"
            single_iv = sdk.get("autoFireSingleInterval") if mode == "Single" and s["rateMode"] == "Burst" else s["fireInterval"] * s["rateScale"]
            shot = s["shot"] if burst else single_iv
            mech = {"type": "normal"}
            if burst and (sdk.get("burstCount") or 0) > 1 and sdk.get("burstFireInterval", 0) > 0 and sdk.get("burstFireCd", 0) > 0:
                mech = {"type": "burst", "size": sdk["burstCount"], "innerRpm": 60 / (sdk["burstFireInterval"] * s["rateScale"]),
                        "gapMs": sdk["burstFireCd"] * s["rateScale"] * 1000}
            return {"rpm": 60 / shot if shot > 0 else legacy_rpm, "triggerMs": max(0.0, s["fireDelayTime"] * 1000),
                    "mech": mech, "mode": mode}

        mech = {"type": "normal"}
        for r in chosen:
            if r["mode"] == "repeatedBurst":
                mech = {"type": "burst", "size": int(r["shots"]), "innerRpm": r["rpm"], "gapMs": r["interBurstIntervalMs"]}
            elif r["mode"] == "firstShotsRpm":
                mech = {"type": "firstShots", "count": int(r["shots"]), "rpm": r["rpm"],
                        "laterRpm": r.get("sustainedRpm") or round(legacy_rpm)}
            elif r["mode"] == "intervalScaleSequence":
                mech = {"type": "scaled", "scales": r["intervalScales"], "sustained": r["sustainedIntervalScale"]}
        return {"rpm": round(legacy_rpm), "triggerMs": max(0.0, delay), "mech": mech, "mode": mode}


def all_weapon_ids():
    return sorted(os.path.basename(f)[:-5] for f in glob.glob(os.path.join(RAW, "packs", "combat", "weapons", "*.json")))
