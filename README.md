# 甲烷干重整（DRM）知识图谱 · Knowledge Graph

由 **1509 篇 DRM 文献**的结构化抽取表构建的交互式文献知识图谱：暗色学术风单页 + 3D 力导向网络 + 实体/关系逐层筛选，可直接托管在 GitHub Pages。

(https://gjiawei995-droid.github.io/DRM/DRM-KG/)

图谱按三档组织，三档共享同一套实体，只是关系子集不同；

| 档位 | 名称 | 包含的关系 | 规模 |
| --- | --- | --- | --- |
| M01 | 文献与材料基本信息关联网 | 文献 → 研究体系 / 发表年份 / 反应模式；催化剂 → 活性金属 / 载体 / 制备方法 | 2269 实体 / 6880 关系 |
| M02 | 催化剂与技术路线 | 催化剂 → 技术路线 R1–R4 / 组分 / 载量档 · 粒径档 · 比表面档 · 焙烧温度档 | 746 实体 / 4456 关系 |
| M03 | 催化剂—条件—性能—失活 | 催化剂 → 反应温度 / 反应时间 / 催化剂用量 / 空速 / 压力 / 进料比 → CO₂、CH₄ 转化率 / H₂-CO 比 / 稳定性 → 积碳 / 烧结 / 关键中间体 | 581 实体 / 6455 关系 |

## 快速开始

```bash
# 本地预览（浏览器会拦截 file:// 下的 JSON 读取，必须起一个静态服务）
python3 -m http.server 8000
# 打开 http://localhost:8000

# 重新从 Excel 生成图谱数据
python3 build/build_kg.py
```

## 目录结构

```
DRM-KG/
├── index.html                     # 页面骨架（无内联数据）
├── assets/
│   ├── style.css                  # 暗色学术风样式
│   └── app.js                     # 3D 渲染、筛选、标签投影、详情面板
├── data/
│   ├── manifest.json              # 模块统计、类型标签、年份列表
│   ├── M01.json                   # 三档图谱数据
│   ├── M02.json
│   ├── M03.json
│   └── source/
│       └── DRM_Catalyst_Entity_Data_all.xlsx   # 原始抽取表（可复现）
├── build/
│   ├── build_kg.py                # xlsx → 三档 JSON 的构建脚本
│   └── support_ext.py             # 载体归一化映射表（267 条标准族 + 20 条单列缩写）
├── .nojekyll                      # 让 GitHub Pages 跳过 Jekyll
└── README.md
```

## 数据格式

节点：

```json
{ "id": "c_NiAl2O3", "name": "Ni/Al2O3", "type": "catalyst",
  "m": ["M01", "M02"], "props": { "载体": "Al2O3", "活性金属": "Ni" } }
```

连线：

```json
{ "source": "p0021", "target": "c_NiAl2O3", "rel": "研究体系" }
```

- `type` 取值：`paper` 文献、`catalyst` 催化剂、`metal` 活性金属、`support` 载体、`method` 制备方法、`year` 发表年份、`mode` 反应模式、`route` 技术路线、`property` 材料属性档、`condition` 反应条件、`metric` 性能指标、`deact` 失活行为、`intermediate` 关键中间体。
- `m` 决定该实体出现在哪几档；前端按 `m` 过滤后再按关系收敛。
- 颜色映射在 `assets/app.js` 的 `TYPES` 中，新增类型时补一行即可。

## 从原始表到图谱：清洗与归一化规则

源表 `Sheet1` 共 30 列（File / Reaction mode / Year / Catalyst / Reactive metal / Carrier material / Material synthesis methods / Metal loading / Particle size / Specific surface area / Calcination temperature / Calcination time / Catalyst amount / Reaction temperature / Reaction time / Feed ratio / GHSV / Reaction pressure / Key intermediate / Conversion rate of CO₂ / Conversion rate of CH₄ / H₂/CO ratio / Stability / Carbon deposit amount / Degree of sintering / Title / DOI / Others / SI 链接 / SI 状态），1509 行有效记录。

`build/build_kg.py` 做了这些事：

1. **催化剂归一化**：`1349` 种原始写法 → `514` 个实体。规则为先剥掉载量前缀（`5 wt% Ni` → `Ni`），再按 `活性相/载体` 切分；一格多体系（如 `Ni/Al2O3 Ni/Al2O3-MgO / NiAuAl`）只取第一个配方。
2. **载体归一化**：优先读取 `Carrier material` 列，按 267 条映射表收敛到标准载体族（Al₂O₃、SiO₂、CeO₂-ZrO₂ 固溶体、钙钛矿、尖晶石、烧绿石、HAP、分子筛/介孔硅、黏土矿物、碳材料……）；无法识别的自定缩写按原文写法各自单列成一类，不做猜测合并；原文为空或 `—` 的统一标记为「原文未报道」。
3. **制备方法归一化**：`401` 种描述归到 34 类（浸渍法、等体积浸渍、共沉淀、溶胶-凝胶、水热、ALD……），一格多方法取首个主方法。
4. **数值分档**（对应 M02 的材料属性档与 M03 的条件/性能节点）：温度每 50 ℃ 一档、反应时间按 20/50/100 h 分档、催化剂用量按 50/100/200 mg 分档、空速按 12k/24k/48k/96k h⁻¹ 分档、压力归一到 MPa、进料比按 CH₄/CO₂ 归为 1:1 / 富 CH₄ / 富 CO₂，转化率每 10 个百分点一档。
5. **多值取最佳**：一格多值时，转化率、稳定性取最大值，积碳取最小值（“最佳性能”口径）；`749.85 ℃` 这类近似值按分档区间自然归桶。
6. **技术路线判定**：含 Ru/Rh/Pt/Pd/Ir/Au → R3 贵金属；含两种及以上非贵金属 → R2 双金属/合金；钙钛矿、尖晶石、水滑石衍生 → R4；其余 → R1 单金属负载型。属性档（载量、粒径、比表面、焙烧温度）按同一催化剂的文献中位数归档。

## 部署到 GitHub Pages

```bash
git init
git add .
git commit -m "DRM knowledge graph: 1509 papers, M01-M03"
git branch -M main
git remote add origin https://github.com/gjiawei995-droid/drm-kg.git
git push -u origin main
```

然后在仓库 **Settings → Pages** 里把 Source 设为 `Deploy from a branch` → `main` / `root`，一两分钟后访问 `https://gjiawei995-droid.github.io/drm-kg/`。

几个注意点：

- `.nojekyll` 必须保留，否则以 `_` 开头的路径会被 Jekyll 忽略。
- 页面通过 `fetch('data/M01.json')` 读数据，路径是相对路径，因此仓库名可以任意。
- 3d-force-graph 从 jsDelivr CDN 加载（主源 fastly，备用源 cdn），国内访问慢时可以把 `3d-force-graph.min.js` 下载到 `assets/vendor/` 并改 `app.js` 里的 `SRCS`。

## 交互说明

- 左键拖动旋转、滚轮缩放、右键固定/释放节点。
- ① 选档位 → ② 看本档关系结构与计数 → ③ 按实体类型展开，逐个开关实体。
- 「检索与筛选」支持关键词（文献标题、DOI、催化剂名）与反应模式/年份/路线/载体/金属收敛；筛选时保留命中实体及其一跳邻居，便于顺着关系看上下文。
- 「文献节点」按钮控制是否把 1500 篇文献画进场景：文献只出现在 M01，M01 默认显示；M03 已改为以催化剂为起点直连条件与性能，不再挂文献节点，筛选按载体 / 活性金属收敛。

## 已知限制

- 催化剂与载体的归一化基于规则，自定缩写载体按原文写法单列成类，需后续对照原文补全标准名称；「原文未报道」节点代表原表确实未给出载体信息。
- 分档阈值是为可读性设定的，不是文献公认标准；换一套阈值只需改 `build_kg.py` 里的 `bin_*` 函数。
- 图谱只承载「抽取表里有的字段」，没有做语义推断（例如没有自动补全未报道的空速）。

## 数据来源

`data/source/DRM_Catalyst_Entity_Data_all.xlsx`：自行整理的 DRM 文献抽取表（原1874篇，现筛选出1509篇，基本涵盖 DOI 与 SI 核查状态，仍可以进行更新迭代）。若对外发布，请确认所引文献的版权与数据库许可。
