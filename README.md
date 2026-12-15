# 三角洲行动 · 全面战场算枪

按交火距离、命中设定和权重，从 69 把武器里算出综合 Top 5，并画出 0~100m 距离-TTK 曲线和 5 维得分雷达图。

## 运行

```bash
npm install
npm run dev      # 开发预览
npm run build    # 生产构建，输出到 dist/
npm run check    # 自检：数据抽检、射击机制、排名耗时
```

推送到 `main` 后，GitHub Actions 会自动自检、构建并发布到 GitHub Pages。

## 数据

仓库里只有清洗后的 `public/data/weapons_mp.json`，原始 Excel 不上传。本地把 Excel 放进 `raw_data/`，`npm run data`（`scripts/build_db.py`，只用 Python 标准库）把它清洗成 `public/data/weapons_mp.json`。游戏热更后替换 Excel 再跑一次即可；网页右上角也可以直接导入同格式的 JSON。

## 计算

- 实战 TTK = 扳机延迟 + 击发耗时 + 距离 ÷ 初速
- 击发耗时按“需要开火的发数 = 致死枪数 ÷ 命中率（向上取整）”逐发累计间隔，三连发和“前 3 发高射速”单独处理
- 伤害按多段距离衰减；纯打胸口用上胸倍率；首发爆头第一发用头部倍率
- 霰弹枪：一段射程内弹丸全中，之后按 (一段射程 ÷ 距离)² 估算命中弹丸数
- 综合分 = 实战 TTK、距离容错、弹匣续航、爆头收益、弹道速度 5 项归一化得分的加权平均

源表没有配件属性和后坐力、操控等数值，所以没有满改配装优化，详情页只提供射程/初速倍率的手动模拟。
