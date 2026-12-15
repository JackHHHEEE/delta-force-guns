# 三角洲行动 · 全面战场算枪

首页列出全面战场全部 69 把武器（按分类、兵种筛选，点表头排序），右上角“算枪排名”按交火距离、命中设定和权重算出满改（或裸枪）综合排名，并画出 0~100m 距离-TTK 曲线和 5 维得分雷达图。点任意一把枪可以看它的满改配装、参数变化和衰减曲线。

## 运行

```bash
npm install
npm run dev      # 开发预览
npm run build    # 生产构建，输出到 dist/
npm run check    # 自检：数据抽检、射击机制、满改参数、排名耗时
```

推送到 `main` 后，GitHub Actions 会自动自检、构建并发布到 GitHub Pages。

## 数据

仓库里只有清洗后的 `public/data/weapons_mp.json`，原始 Excel 不上传。本地把 Excel 放进 `raw_data/`，`npm run data`（`scripts/build_db.py`，只用 Python 标准库）把它清洗成 `public/data/weapons_mp.json`。游戏热更后替换 Excel 再跑一次即可；网页右上角也可以直接导入同格式的 JSON。

### 配件

`public/data/attachments_mp.json` 是每把枪在全面战场能选的配件，按槽位分组，详情页“可装配件”用它。数据来自 dfttk.com 的配件包：

```bash
python3 -I scripts/fetch_data.py --shards   # 下载武器核心包、配件分片和中文字典到 raw_data/dfttk/（不上传）
npm run attachments                          # 生成 attachments_mp.json，并导出 exports/ 下的 Excel 对照表
```

只列玩家能选、已命名、未停用的配件；枪口、导轨等嵌套槽位顺着枪管、护木往下展开。

### 满改配装

`public/data/loadouts_mp.json` 是每把枪的候选满改配装和算好的实战参数，排名和详情页用它：

```bash
python3 -I scripts/fetch_data.py --shards --combat   # 另外下载武器战斗包、选配包
npm run loadouts                                     # scripts/build_loadouts.py → loadouts_mp.json
```

`scripts/dfttk_engine.py` 按 dfttk 网页的公式把一套配件换算成伤害、部位倍率、射速与射击机制、扳机延迟、射程与衰减、初速、弹匣（射程属性经曲线映射、初速随射程倍率和枪管长度调校变化、射速倍率作用在射击间隔上等）；`scripts/build_loadouts.py` 沿槽位树搜索全部组合（含枪管联动、一体套件占槽、枪管长度调校），只保留在射程、初速、射速、扳机、弹匣上没有被别的组合全面压制的几套，不影响 TTK 的配件（握把、护木片、枪托等）分两种偏好各挑一遍：开镜 = 后坐力控制、据枪稳定性各 1 份 + 操控速度半份，腰射 = 腰际射击精度、操控速度各 1 份 + 后坐力控制半份。网页在当前条件下从这些候选里挑综合分最高的一套，配件偏好可在页面上切换。

裸枪（只装默认件）算出的伤害、射速、射程、初速、衰减与数据表一致，弹匣用游戏默认弹匣。瞄具不参与搜索，战术设备开启后的属性不计，后坐力等面板属性不参与评分。

## 计算

- 实战 TTK = 扳机延迟 + 击发耗时 + 距离 ÷ 初速
- 击发耗时按“需要开火的发数 = 致死枪数 ÷ 命中率（向上取整）”逐发累计间隔，连发、“前几发高射速”和逐发变速单独处理
- 伤害按多段距离衰减；纯打胸口用上胸倍率；首发爆头第一发用头部倍率
- 霰弹枪：一段射程内弹丸全中，之后按 (一段射程 ÷ 距离)² 估算命中弹丸数
- 综合分 = 实战 TTK、距离容错、弹匣续航、爆头收益、弹道速度 5 项归一化得分的加权平均
- 满改：每把枪从候选配装里挑综合分最高的一套，再在选中的配装之间重新归一化排名
