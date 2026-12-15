"""把 public/data/attachments_mp.json 导出成 Excel 对照表（只用标准库）。

用法：python3 -I scripts/export_attachments_xlsx.py
输出：exports/三角洲全面战场_枪械配件对照表.xlsx

工作表：
- 说明：来源、口径、品质颜色
- 按枪列表：每把枪每个槽位一行，配件名用“、”连起来
- 配件明细：每把枪 × 槽位 × 配件一行，可筛选
- 汇总：每把枪各槽位的配件数量（COUNTIFS 公式，同时写入缓存值）
"""

import json
import os
import zipfile
from xml.sax.saxutils import escape

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ATT = os.path.join(ROOT, "public", "data", "attachments_mp.json")
WEAPONS = os.path.join(ROOT, "public", "data", "weapons_mp.json")
OUT = os.path.join(ROOT, "exports", "三角洲全面战场_枪械配件对照表.xlsx")

DETAIL = "配件明细"
SUMMARY_SLOTS = [
    "枪口", "枪管", "护木", "前握把", "导轨脚架", "瞄准镜", "侧瞄具", "增高座瞄具", "上副瞄具",
    "遮光罩", "战术设备", "上导轨", "左导轨", "右导轨", "上贴片", "左贴片", "右贴片",
    "弹匣", "弹匣座", "子弹", "后握把", "后握贴片", "握把座", "枪托", "枪托套件", "托腮板",
]

# 样式编号（对应 styles.xml 里 cellXfs 的顺序）
S_NORMAL, S_HEAD, S_WRAP, S_BOLD, S_TITLE, S_NOTE, S_NUM = 0, 1, 2, 3, 4, 5, 6
RARITY_STYLE = {"红": 7, "紫": 8, "蓝": 9, "绿": 10, "白": 11, "金": 12}
RARITY_RGB = {"红": "FFD9433B", "紫": "FF7C3AED", "蓝": "FF2563EB", "绿": "FF16A34A", "白": "FF8A8A8A", "金": "FFB7880F"}


def col(n):
    s = ""
    n += 1
    while n:
        n, r = divmod(n - 1, 26)
        s = chr(65 + r) + s
    return s


def cell(ref, v, style=0):
    if v is None or v == "":
        return f'<c r="{ref}" s="{style}"/>' if style else ""
    if isinstance(v, tuple):  # (公式, 缓存值)
        f, cached = v
        return f'<c r="{ref}" s="{style}"><f>{escape(f)}</f><v>{cached}</v></c>'
    if isinstance(v, (int, float)):
        return f'<c r="{ref}" s="{style}"><v>{v}</v></c>'
    return f'<c r="{ref}" s="{style}" t="inlineStr"><is><t xml:space="preserve">{escape(str(v))}</t></is></c>'


def sheet_xml(rows, widths, freeze=None, autofilter=False, heights=None):
    """rows: [[(value, style) | value, ...], ...]"""
    out = []
    for r, row in enumerate(rows):
        cells = []
        for c, v in enumerate(row):
            val, st = v if isinstance(v, list) else (v, 0)
            cells.append(cell(f"{col(c)}{r + 1}", val, st))
        ht = f' ht="{heights[r]}" customHeight="1"' if heights and heights.get(r) else ""
        out.append(f'<row r="{r + 1}"{ht}>{"".join(cells)}</row>')
    ncol = max(len(r) for r in rows)
    view = '<sheetView workbookViewId="0"'
    pane = ""
    if freeze:
        fr, fc = freeze  # 冻结的行数、列数
        tl = f"{col(fc)}{fr + 1}"
        attrs = (f' xSplit="{fc}"' if fc else "") + (f' ySplit="{fr}"' if fr else "")
        active = "bottomRight" if fr and fc else ("bottomLeft" if fr else "topRight")
        pane = f'<pane{attrs} topLeftCell="{tl}" activePane="{active}" state="frozen"/><selection pane="{active}"/>'
    view += f">{pane}</sheetView>"
    cols = "".join(f'<col min="{i + 1}" max="{i + 1}" width="{w}" customWidth="1"/>' for i, w in enumerate(widths))
    af = f'<autoFilter ref="A1:{col(ncol - 1)}{len(rows)}"/>' if autofilter else ""
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        f'<dimension ref="A1:{col(ncol - 1)}{len(rows)}"/>'
        f"<sheetViews>{view}</sheetViews>"
        '<sheetFormatPr defaultRowHeight="16"/>'
        f"<cols>{cols}</cols><sheetData>{''.join(out)}</sheetData>{af}"
        '<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>'
        "</worksheet>"
    )


def styles_xml():
    fonts = [
        '<font><sz val="10"/><name val="Arial"/></font>',
        '<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font>',
        '<font><b/><sz val="10"/><name val="Arial"/></font>',
        '<font><b/><sz val="14"/><name val="Arial"/></font>',
        '<font><sz val="10"/><color rgb="FF5F655F"/><name val="Arial"/></font>',
    ] + [f'<font><b/><sz val="10"/><color rgb="{RARITY_RGB[k]}"/><name val="Arial"/></font>' for k in RARITY_STYLE]
    xfs = [
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top"/></xf>',
        '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center"/></xf>',
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>',
        '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top"/></xf>',
        '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>',
        '<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf>',
        '<xf numFmtId="1" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="center" vertical="top"/></xf>',
    ] + [
        f'<xf numFmtId="0" fontId="{5 + i}" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment vertical="top"/></xf>'
        for i in range(len(RARITY_STYLE))
    ]
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        f'<fonts count="{len(fonts)}">{"".join(fonts)}</fonts>'
        '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>'
        '<fill><patternFill patternType="solid"><fgColor rgb="FF323B35"/><bgColor indexed="64"/></patternFill></fill></fills>'
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>'
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
        f'<cellXfs count="{len(xfs)}">{"".join(xfs)}</cellXfs>'
        '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>'
        "</styleSheet>"
    )


def write_xlsx(path, sheets, filters=()):
    """sheets: [(名称, xml)]；filters: [(工作表序号, 区域)]，自动筛选对应的隐藏名称"""
    ct = "".join(
        f'<Override PartName="/xl/worksheets/sheet{i + 1}.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        for i in range(len(sheets))
    )
    names = "".join(
        f'<definedName name="_xlnm._FilterDatabase" localSheetId="{idx}" hidden="1">{escape(ref)}</definedName>'
        for idx, ref in filters
    )
    names = f"<definedNames>{names}</definedNames>" if names else ""
    wb_sheets = "".join(f'<sheet name="{escape(n)}" sheetId="{i + 1}" r:id="rId{i + 1}"/>' for i, (n, _) in enumerate(sheets))
    rels = "".join(
        f'<Relationship Id="rId{i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{i + 1}.xml"/>'
        for i in range(len(sheets))
    )
    n = len(sheets)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
            f"{ct}</Types>")
        z.writestr("_rels/.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            "</Relationships>")
        z.writestr("xl/workbook.xml",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            f'<bookViews><workbookView activeTab="0"/></bookViews><sheets>{wb_sheets}</sheets>{names}'
            '<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>')
        z.writestr("xl/_rels/workbook.xml.rels",
            '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            f'{rels}<Relationship Id="rId{n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>'
            "</Relationships>")
        z.writestr("xl/styles.xml", styles_xml())
        for i, (_, xml) in enumerate(sheets):
            z.writestr(f"xl/worksheets/sheet{i + 1}.xml", xml)


def main():
    att = json.load(open(ATT, encoding="utf-8"))
    weapons = json.load(open(WEAPONS, encoding="utf-8"))["weapons"]
    items = att["items"]
    guns = [w for w in weapons if w["id"] in att["weapons"]]
    H = lambda v: [v, S_HEAD]

    # 配件明细
    detail = [[H("武器ID"), H("枪械"), H("分类"), H("槽位"), H("配件ID"), H("配件名称"), H("品质")]]
    for w in guns:
        for slot in att["weapons"][w["id"]]["slots"]:
            for iid in slot["items"]:
                name, rarity, _ = items[iid]
                detail.append([w["id"], w["name"], w["cls"], slot["name"], iid, name,
                               [rarity or "—", RARITY_STYLE.get(rarity, S_NORMAL)]])
    n_detail = len(detail)
    rng = lambda c: f"'{DETAIL}'!${c}$2:${c}${n_detail}"

    def count(gun, slot=None):
        rows = [r for r in detail[1:] if r[1] == gun and (slot is None or r[3] == slot)]
        return len(rows)

    # 按枪列表
    by_gun = [[H("枪械"), H("分类"), H("槽位"), H("配件数"), H("可选配件（同槽位按品质从高到低）")]]
    for w in guns:
        for k, slot in enumerate(att["weapons"][w["id"]]["slots"]):
            r = len(by_gun) + 1
            f = f"COUNTIFS({rng('B')},$A{r},{rng('D')},$C{r})"
            by_gun.append([
                [w["name"], S_BOLD], [w["cls"], S_NORMAL], [slot["name"], S_NORMAL],
                [(f, count(w["name"], slot["name"])), S_NUM],
                ["、".join(items[i][0] for i in slot["items"]), S_WRAP],
            ])

    # 汇总
    head = ["枪械", "分类", "配件数（去重）", "槽位条目合计"] + SUMMARY_SLOTS + ["其他槽位"]
    summary = [[H(h) for h in head]]
    first, last = col(4), col(3 + len(SUMMARY_SLOTS))
    for w in guns:
        r = len(summary) + 1
        row = [[w["name"], S_BOLD], [w["cls"], S_NORMAL], [att["weapons"][w["id"]]["total"], S_NUM],
               [(f"COUNTIF({rng('B')},$A{r})", count(w["name"])), S_NUM]]
        listed = 0
        for j, slot in enumerate(SUMMARY_SLOTS):
            c = count(w["name"], slot)
            listed += c
            row.append([(f"COUNTIFS({rng('B')},$A{r},{rng('D')},{col(4 + j)}$1)", c), S_NUM])
        row.append([(f"D{r}-SUM({first}{r}:{last}{r})", count(w["name"]) - listed), S_NUM])
        summary.append(row)

    meta = att["meta"]
    readme = [
        [["三角洲行动 · 全面战场枪械配件对照表", S_TITLE]],
        [""],
        [["数据来源", S_BOLD], [f"{meta['source']}；整理日期 {meta['generatedAt']}", S_WRAP]],
        [["模式", S_BOLD], [meta["mode"], S_WRAP]],
        [["规模", S_BOLD], [f"{len(guns)} 把枪，{meta['itemCount']} 个不同配件，明细 {n_detail - 1} 行", S_WRAP]],
        [["口径", S_BOLD], ["只列玩家能选、已命名、未停用（限时超时）的配件；内部默认件、挂饰不列。同名槽位合并（例如多个“弹匣”槽位）。", S_WRAP]],
        [["嵌套槽位", S_BOLD], ["枪口、导轨、贴片等槽位要先装上提供它的枪管或护木才可用，表里列的是这把枪所有组合下能装上的配件。", S_WRAP]],
        [["去重", S_BOLD], ["同一配件可能出现在多个槽位（例如激光镭指可装上/左/右导轨）。“汇总”里的“配件数（去重）”按配件ID去重，来自源数据；其余数量都是对“配件明细”的 COUNTIF/COUNTIFS 公式。", S_WRAP]],
        [["属性", S_BOLD], ["只含名称与品质，不含配件属性数值。", S_WRAP]],
        [""],
        [["工作表", S_BOLD], ["按枪列表：每把枪每个槽位一行，适合逐把查看", S_WRAP]],
        ["", ["配件明细：每把枪 × 槽位 × 配件一行，可筛选（首行有筛选按钮）", S_WRAP]],
        ["", ["汇总：每把枪各槽位能选几件", S_WRAP]],
        [""],
    ] + [
        [["品质颜色" if i == 0 else "", S_BOLD], [f"{k}色品质", RARITY_STYLE[k]]]
        for i, k in enumerate(["红", "紫", "蓝", "绿", "白"])
    ]

    sheets = [
        ("说明", sheet_xml(readme, [14, 90])),
        ("按枪列表", sheet_xml(by_gun, [14, 10, 12, 8, 110], freeze=(1, 1), autofilter=True)),
        (DETAIL, sheet_xml(detail, [14, 14, 10, 12, 14, 30, 7], freeze=(1, 2), autofilter=True)),
        ("汇总", sheet_xml(summary, [14, 10, 13, 13] + [10] * len(SUMMARY_SLOTS) + [9], freeze=(1, 1))),
    ]
    write_xlsx(OUT, sheets, filters=[
        (1, f"'按枪列表'!$A$1:$E${len(by_gun)}"),
        (2, f"'{DETAIL}'!$A$1:$G${n_detail}"),
    ])
    print(f"写出 {os.path.relpath(OUT, ROOT)}：按枪列表 {len(by_gun) - 1} 行，配件明细 {n_detail - 1} 行，汇总 {len(summary) - 1} 行，"
          f"{os.path.getsize(OUT) // 1024} KB")


if __name__ == "__main__":
    main()
