#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
DRM 文献实体表 → 三模块知识图谱 JSON 构建脚本
================================================
输入：data/source/DRM_Catalyst_Entity_Data_all.xlsx（Sheet1，30 列）
输出：
  data/M01.json   文献与材料基本信息关联网络
  data/M02.json   催化剂与技术路线
  data/M03.json   条件—性能—失活
  data/manifest.json

用法：python3 build/build_kg.py
依赖：openpyxl
"""
import hashlib
import json
import math
import os
import re
import statistics
from collections import Counter, defaultdict

import openpyxl

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "data", "source", "DRM_Catalyst_Entity_Data_all.xlsx")
OUT = os.path.join(ROOT, "data")

# ---------------------------------------------------------------- 基础工具
NA = {"", "-", "—", "–", "n/a", "na", "none", "null", "not reported", "未报道"}


def s(v):
    if v is None:
        return ""
    if isinstance(v, float) and v.is_integer():
        v = int(v)
    return str(v).strip()


def num(v):
    """取字符串里的第一个数字，失败返回 None。"""
    t = s(v)
    if t.lower() in NA:
        return None
    m = re.search(r"-?\d+(?:\.\d+)?", t.replace(",", ""))
    return float(m.group()) if m else None


def pick_best(v, mode="max"):
    """一格多值时：转化率/稳定性取最大，积碳取最小（用户口径：多值保留最佳值）。"""
    t = s(v)
    if t.lower() in NA:
        return None
    nums = [float(x) for x in re.findall(r"\d+(?:\.\d+)?", t)] or []
    if not nums:
        return None
    if mode == "min":
        return min(nums)
    if mode == "max":
        return max(nums)
    return nums[0]


# ---------------------------------------------------------------- 实体词表
METALS = ["Ni", "Co", "Rh", "Ru", "Pt", "Pd", "Ir", "Fe", "Cu", "Mo", "W", "Mn",
          "Ce", "La", "Mg", "Ca", "K", "Sr", "Ba", "Y", "Zr", "Zn", "Sn", "Ga",
          "Cr", "V", "Ti", "Nb", "Ta", "Re", "Li", "Na", "Al", "Si"]
NOBLE = {"Rh", "Ru", "Pt", "Pd", "Ir", "Au", "Ag"}
PROMOTERISH = {"Ce", "La", "Mg", "Ca", "K", "Sr", "Ba", "Y", "Mn", "Zr", "Sm", "Gd", "Zn", "Sn"}

SUPPORT_MAP = [
    ("sba-15", "SBA-15"), ("sba15", "SBA-15"), ("mcm-41", "MCM-41"), ("mcm41", "MCM-41"),
    ("kit-6", "KIT-6"), ("fsm-16", "FSM-16"), ("zsm-5", "ZSM-5"), ("zsm5", "ZSM-5"),
    ("zsm-22", "ZSM-22"), ("sapo-34", "SAPO-34"), ("silicalite", "Silicalite-1"),
    ("beta", "Beta 分子筛"), ("mordenite", "丝光沸石"), ("y-zeolite", "Y 分子筛"),
    ("usy", "USY 分子筛"), ("zeolite", "分子筛"), ("hydrotalcite", "水滑石 LDH"),
    ("ldh", "水滑石 LDH"), ("mg-al oxide", "MgAlOx"), ("mgalox", "MgAlOx"),
    ("mg-al", "MgAlOx"), ("mgal2o4", "MgAl2O4"), ("mg al2o4", "MgAl2O4"),
    ("γ-al2o3", "γ-Al2O3"), ("gamma-al2o3", "γ-Al2O3"), ("γ-alumina", "γ-Al2O3"),
    ("α-al2o3", "α-Al2O3"), ("alpha-al2o3", "α-Al2O3"), ("θ-al2o3", "θ-Al2O3"),
    ("al2o3", "Al2O3"), ("alumina", "Al2O3"), ("al2o3-sio2", "Al2O3-SiO2"),
    ("ceo2", "CeO2"), ("zro2", "ZrO2"), ("sio2", "SiO2"), ("mgo", "MgO"),
    ("la2o3", "La2O3"), ("tio2", "TiO2"), ("cao", "CaO"), ("bao", "BaO"),
    ("y2o3", "Y2O3"), ("zno", "ZnO"), ("sic", "SiC"), ("cnt", "碳纳米管"),
    ("graphene", "石墨烯"), ("activated carbon", "活性炭"), ("carbon", "碳材料"),
    ("lanio3", "LaNiO3"), ("perovskite", "钙钛矿"), ("spinel", "尖晶石"),
    ("nial2o4", "NiAl2O4"), ("mof", "MOF 衍生"), ("attapulgite", "凹凸棒石"),
    ("dolomite", "白云石"), ("sepiolite", "海泡石"), ("montmorillonite", "蒙脱石"),
    ("cordierite", "堇青石"), ("foam", "泡沫金属"), ("monolith", "整体式载体"),
    ("quartz", "石英"), ("sand", "石英砂"), ("wire", "金属丝网"),
]

METHOD_MAP = [
    ("incipient wetness", "等体积浸渍法"), ("wet impregnation", "浸渍法"),
    ("wetness impregnation", "等体积浸渍法"), ("co-impregnation", "共浸渍法"),
    ("impregnation", "浸渍法"), ("co-precipitation", "共沉淀法"),
    ("coprecipitation", "共沉淀法"), ("deposition-precipitation", "沉积-沉淀法"),
    ("deposition precipitation", "沉积-沉淀法"), ("precipitation", "沉淀法"),
    ("sol-gel", "溶胶-凝胶法"), ("solgel", "溶胶-凝胶法"), ("hydrothermal", "水热法"),
    ("solvothermal", "溶剂热法"), ("microemulsion", "微乳液法"),
    ("exsolution", "溶出法（exsolution）"), ("hydrotalcite", "水滑石衍生法"),
    ("atomic layer deposition", "原子层沉积 ALD"), ("ald", "原子层沉积 ALD"),
    ("combustion", "燃烧法"), ("flame", "火焰喷雾热解"), ("plasma", "等离子体法"),
    ("ball mill", "球磨法"), ("milling", "球磨法"), ("electrospin", "静电纺丝"),
    ("pyrolysis", "热解法"), ("mof", "MOF 衍生法"), ("template", "模板法"),
    ("citrate", "柠檬酸络合法"), ("pechini", "Pechini 法"), ("urea", "尿素水解法"),
    ("chemical vapor", "化学气相沉积"), ("cvd", "化学气相沉积"),
    ("sputter", "磁控溅射"), ("laser", "激光法"), ("mechanochemical", "机械化学法"),
    ("calcination", "焙烧法"), ("physical mixing", "物理混合法"),
    ("solid state", "固相法"), ("solid-state", "固相法"),
    ("ion exchange", "离子交换法"), ("grafting", "接枝法"),
    ("reverse microemulsion", "微乳液法"),
]


def canon_method(raw):
    t = s(raw).lower()
    if t in NA or not t:
        return "未注明方法"
    hits = []
    for key, name in METHOD_MAP:
        if key in t and name not in hits:
            hits.append(name)
    if not hits:
        return "其他方法"
    return hits[0]


from support_ext import SUPPORT_MAP_EXT, AS_IS_SUPPORT

SUPPORT_NA = {"", "-", "—", "–", "/", "n/a", "na", "none", "null", "not reported", "未报道", "无", "未标注"}


_SUB_DIGITS = str.maketrans("₀₁₂₃₄₅₆₇₈₉", "0123456789")


def _sup_key(x):
    # 统一下标数字写法：SiO₂ ≡ SiO2、Al₂O₃ ≡ Al2O3，避免同一载体被拆成两个节点
    return re.sub(r"[\s_·]", "", str(x).translate(_SUB_DIGITS)).lower()


def canon_support(raw):
    """载体归一化：返回 (展示名, kind)。
    kind: mapped 已归一标准族 / as_is 原文写法单列一类 / reported_none 原文未报道。"""
    if raw is None:
        return ("原文未报道", "reported_none")
    t = s(raw).strip()
    if t.lower() in SUPPORT_NA:
        return ("原文未报道", "reported_none")
    if t in SUPPORT_MAP_EXT:
        return (SUPPORT_MAP_EXT[t], "mapped")
    k = _sup_key(t)
    for key, val in SUPPORT_MAP_EXT.items():
        if _sup_key(key) == k:
            return (val, "mapped")
    # 旧关键词规则兜底（子串匹配）
    for key, name in SUPPORT_MAP:
        if key in k:
            return (name, "mapped")
    if t in AS_IS_SUPPORT:
        return (t, "as_is")
    # 未命中：按原文写法单列，不做猜测合并
    return (t, "as_is")


def catalyst_entity(raw, carrier_raw=""):
    """把 '5 wt% Ni-Ce/γ-Al2O3' 归并为 (id, 名称, 金属列表, 载体)。
    载体优先取 Carrier material 列；该列为空时再用配方串中解析出的载体。"""
    t = s(raw)
    if t.lower() in NA:
        return None
    t = t.replace("％", "%")
    t = re.sub(r"^\s*\d+(?:\.\d+)?\s*(?:wt\.?%|%|at\.?%|mol%)\s*", "", t, flags=re.I)
    t = re.sub(r"^\s*\d+(?:\.\d+)?\s*(?=[A-Z])", "", t)

    # 一格多体系：只取第一个「活性相/载体」形式的配方
    m = re.search(r"([A-Za-z0-9\-\.\(\)]{1,40})/([A-Za-z0-9\-\.]{1,28})", t)
    if m:
        active, formula_sup = m.group(1), m.group(2)
    else:
        mm = re.search(r"([A-Z][a-z]?\d*\.?\d*(?:[A-Z][a-z]?\d*\.?\d*){1,4}O\d?)", t)  # 钙钛矿/氧化物通式
        if mm:
            active, formula_sup = mm.group(1), "perovskite"
        else:
            active, formula_sup = t[:60], ""

    metals, seen = [], set()
    for me in METALS:
        if re.search(r"(?<![a-z])" + me + r"(?![a-z])", active) and me not in seen:
            seen.add(me)
            metals.append(me)
    metals = metals[:3]

    support_source = s(carrier_raw) or formula_sup
    support, skind = canon_support(support_source)
    if skind == "as_is":
        low = s(raw).lower()
        if any(k in low for k in ("lanio3", "la2ni", "perovskite", "钙钛矿", "lanio")):
            support, skind = "钙钛矿", "mapped"
        elif "spinel" in low or "尖晶石" in low:
            support, skind = "尖晶石", "mapped"
        elif "hydrotalcite" in low or "ldh" in low:
            support, skind = "水滑石 LDH", "mapped"
    if not metals:
        metals = ["其他金属"]
    if skind == "reported_none" and set(metals) <= {"Al", "Si"}:
        return None  # 信息不足的碎片记录，不生成催化剂实体

    metals_sorted = sorted(metals, key=lambda x: (x not in ("Ni", "Co"), x))
    name = "-".join(metals_sorted) + "/" + support
    cid = "c_" + re.sub(r"[^A-Za-z0-9]", "", name)
    return {"id": cid, "name": name, "metals": metals_sorted, "support": support, "support_kind": skind}


def route_of(cat_name, metals):
    low = cat_name.lower()
    if any(k in low for k in ("lanio3", "perovskite", "钙钛矿", "spinel", "尖晶石")) or "水滑石" in cat_name:
        return "R4", "R4 钙钛矿 / 尖晶石 / 水滑石衍生"
    if any(m in NOBLE for m in metals):
        return "R3", "R3 贵金属体系"
    if len(metals) >= 2:
        return "R2", "R2 双金属 / 合金"
    return "R1", "R1 单金属负载型"


# ---------------------------------------------------------------- 分档函数
def bin_temp(v):
    x = num(v)
    if x is None:
        return None
    if x < 600:
        return ("t_lt600", "反应温度 < 600 °C")
    if x < 650:
        return ("t_600", "反应温度 600–650 °C")
    if x < 700:
        return ("t_650", "反应温度 650–700 °C")
    if x < 750:
        return ("t_700", "反应温度 700–750 °C")
    if x < 800:
        return ("t_750", "反应温度 750–800 °C")
    if x < 850:
        return ("t_800", "反应温度 800–850 °C")
    return ("t_850", "反应温度 ≥ 850 °C")


def bin_ghsv(v):
    t = s(v).lower()
    if t in NA:
        return None
    x = num(t)
    if x is None:
        return None
    if "ml" in t or "mL" in s(v):
        x = x * 60 / 1000  # 粗略换算 mL/min·gcat → L/h·gcat，再按量级分档
    if x < 12000:
        return ("g_low", "空速 ≤ 12,000 h⁻¹")
    if x < 24000:
        return ("g_12", "空速 12,000–24,000 h⁻¹")
    if x < 48000:
        return ("g_24", "空速 24,000–48,000 h⁻¹")
    if x < 96000:
        return ("g_48", "空速 48,000–96,000 h⁻¹")
    return ("g_high", "空速 ≥ 96,000 h⁻¹")


def bin_pressure(v):
    x = num(v)
    if x is None:
        return None
    t = s(v).lower()
    if "bar" in t:
        x = x * 0.1
    elif "atm" in t:
        x = x * 0.1013
    elif "kpa" in t:
        x = x / 1000
    if x <= 0.15:
        return ("p_atm", "常压 0.1 MPa")
    if x <= 0.5:
        return ("p_low", "微正压 0.15–0.5 MPa")
    return ("p_high", "加压 ≥ 0.5 MPa")


def bin_feed(v):
    t = s(v)
    if t.lower() in NA:
        return None
    m = re.search(r"(\d+(?:\.\d+)?)\s*[:：]\s*(\d+(?:\.\d+)?)", t)
    ratio = None
    if m:
        a, b = float(m.group(1)), float(m.group(2))
        if b:
            ratio = a / b if a / b < 20 else b / a
    if ratio is None:
        return ("f_unknown", "进料比未量化")
    if ratio <= 1.1 and ratio >= 0.9:
        return ("f_11", "CH4/CO2 = 1:1")
    if ratio < 0.9:
        return ("f_co2", "富 CO2 进料")
    return ("f_ch4", "富 CH4 进料")


def bin_amount(v):
    """催化剂用量（mg）分档。"""
    x = num(v)
    if x is None:
        return None
    if x < 50:
        return ("a_lt50", "催化剂用量 < 50 mg")
    if x < 100:
        return ("a_50", "催化剂用量 50–100 mg")
    if x < 200:
        return ("a_100", "催化剂用量 100–200 mg")
    return ("a_200", "催化剂用量 ≥ 200 mg")


def bin_runtime(v):
    """反应时间（h）分档。"""
    x = num(v)
    if x is None:
        return None
    if x < 20:
        return ("r_lt20", "反应时间 < 20 h")
    if x < 50:
        return ("r_20", "反应时间 20–50 h")
    if x < 100:
        return ("r_50", "反应时间 50–100 h")
    return ("r_100", "反应时间 ≥ 100 h")


def bin_stability(v):
    x = num(v)
    if x is None:
        return None
    if x < 20:
        return ("s_lt20", "稳定性 < 20 h")
    if x < 50:
        return ("s_20", "稳定性 20–50 h")
    if x < 100:
        return ("s_50", "稳定性 50–100 h")
    return ("s_100", "稳定性 ≥ 100 h")


def bin_conv(v, tag):
    x = pick_best(v, "max")
    if x is None:
        return None
    if x < 50:
        name = "%s 转化率 < 50%%" % tag
        return ("%s_lt50" % tag, name)
    if x < 70:
        return ("%s_50" % tag, "%s 转化率 50–70%%" % tag)
    if x < 80:
        return ("%s_70" % tag, "%s 转化率 70–80%%" % tag)
    if x < 90:
        return ("%s_80" % tag, "%s 转化率 80–90%%" % tag)
    if x < 95:
        return ("%s_90" % tag, "%s 转化率 90–95%%" % tag)
    return ("%s_95" % tag, "%s 转化率 ≥ 95%%" % tag)


def bin_h2co(v):
    x = pick_best(v, "max")
    if x is None:
        return None
    if x < 0.8:
        return ("h_lt08", "H2/CO < 0.8")
    if x < 0.9:
        return ("h_08", "H2/CO 0.8–0.9")
    if x < 1.0:
        return ("h_09", "H2/CO 0.9–1.0")
    if x < 1.1:
        return ("h_10", "H2/CO 1.0–1.1")
    return ("h_11", "H2/CO ≥ 1.1")


def bin_coke(v):
    t = s(v)
    if t.lower() in NA:
        return None
    x = pick_best(t, "min")
    if x is None:
        return None
    if "mg/g" in t.lower() or "mgg" in t.lower():
        if x < 10:
            return ("k_low", "积碳 < 10 mg/gcat")
        if x < 50:
            return ("k_mid", "积碳 10–50 mg/gcat")
        return ("k_high", "积碳 ≥ 50 mg/gcat")
    if x < 1:
        return ("k_trace", "积碳 < 1 wt%（微量）")
    if x < 5:
        return ("k_low", "积碳 1–5 wt%")
    if x < 10:
        return ("k_mid", "积碳 5–10 wt%")
    return ("k_high", "积碳 ≥ 10 wt%")


def deact_node(v):
    t = s(v).lower()
    if t in NA:
        return None
    if "suppress" in t or "no significant" in t or "limited" in t:
        return ("d_sinter_sup", "烧结被抑制")
    if "significant" in t:
        return ("d_sinter_sig", "显著烧结")
    if "observed" in t:
        return ("d_sinter_obs", "观察到烧结")
    return None


INTER_MAP = [
    # 缩写写法（新版源表大量使用 V_O / O_latt / CO3* / HCOO* 这类标记），需排在长词组之前
    ("hcoo", "甲酸盐中间体"), ("hco3", "碳酸氢盐中间体"),
    ("co3", "碳酸盐中间体"),
    ("v_o", "氧空位 Oxygen vacancy"), ("v o", "氧空位 Oxygen vacancy"),
    ("o_latt", "晶格氧 Lattice oxygen"), ("o_surf", "表面氧物种"), ("o_active", "表面氧物种"),
    ("c_surf", "表面碳物种 Cα/Cβ"), ("cα", "表面碳物种 Cα/Cβ"), ("cβ", "表面碳物种 Cα/Cβ"),
    ("reactive c", "活性碳物种 Reactive C"),
    # 全称写法
    ("oxygen vacanc", "氧空位 Oxygen vacancy"), ("vacanc", "氧空位 Oxygen vacancy"),
    ("lattice oxygen", "晶格氧 Lattice oxygen"), ("surface oxygen", "表面氧物种"),
    ("carbonate", "碳酸盐中间体"), ("formate", "甲酸盐中间体"),
    ("chx", "CHx 中间体"), ("carbide", "金属碳化物"), ("ni2+", "Ni²⁺ 物种"),
    ("ni0", "Ni⁰ 活性位"), ("hydroxyl", "羟基 OH"), ("oh", "羟基 OH"),
    ("co*", "吸附态 CO"), ("o*", "表面氧物种"), ("methoxy", "甲氧基"),
]


def inter_node(v):
    t = s(v).lower()
    if t in NA:
        return None
    for key, name in INTER_MAP:
        if key in t:
            return name
    return None


# ---------------------------------------------------------------- 读取源表
# 列名别名：源表改过表头写法时（如粒径 nm → μm），按别名继续取同一列，避免整列丢失
COL_ALIASES = {
    "Particle size (nm)": ["Particle size (μm)", "Particle size (um)", "Particle size (µm)", "Particle size"],
}
wb = openpyxl.load_workbook(SRC, read_only=True, data_only=True)
ws = wb["Sheet1"]
rows = [r for r in ws.iter_rows(values_only=True)]
hdr = [s(h) for h in rows[0]]
H = {h: i for i, h in enumerate(hdr)}
for canon, alts in COL_ALIASES.items():
    if canon not in H:
        for a in alts:
            if a in H:
                H[canon] = H[a]
                print("列名别名：%s ← %s" % (canon, a))
                if "μ" in a or "u" in a.split("(")[-1]:
                    print("提示：源表粒径列标注为微米(μm)，但数值量级仍是纳米档（中位约 10、最大 500）；"
                          "本脚本按 nm 阈值分档，如需按 μm 换算请先确认。")
                break
records = []
for r in rows[1:]:
    if not any(r):
        continue
    rec = {k: r[i] for k, i in H.items()}
    records.append(rec)
wb.close()

print("原始记录：%d" % len(records))

# ---------------------------------------------------------------- 实体容器
nodes = {}          # id -> node dict
links = []          # (source, target, rel)
link_seen = set()


_ID_MAP = {}


def _uid(prefix, name):
    base = re.sub(r"[^A-Za-z0-9]", "", name)
    if len(base) < 3:
        base = hashlib.md5(name.encode("utf-8")).hexdigest()[:8]
    nid = prefix + base
    if nid in _ID_MAP and _ID_MAP[nid] != name:
        nid = nid + "_" + hashlib.md5(name.encode("utf-8")).hexdigest()[:4]
    _ID_MAP[nid] = name
    return nid


def add_node(nid, name, ntype, modules, **props):
    if nid in nodes:
        for m in modules:
            if m not in nodes[nid]["m"]:
                nodes[nid]["m"].append(m)
        return nodes[nid]
    nodes[nid] = {"id": nid, "name": name, "type": ntype, "m": list(modules),
                  "props": {k: v for k, v in props.items() if v not in (None, "", "-")}}
    return nodes[nid]


def add_link(a, b, rel):
    if a == b:
        return
    key = (a, b, rel)
    if key in link_seen:
        return
    link_seen.add(key)
    links.append({"source": a, "target": b, "rel": rel})


cat_rows = defaultdict(list)
year_counter = Counter()
mode_counter = Counter()
m03_skip_no_cat = 0

for _idx, rec in enumerate(records, 1):
    file_no = s(rec.get("File"))[:4] or "0000"
    pid = "p%04d" % _idx
    year = s(rec.get("Year"))
    title = s(rec.get("Title"))
    doi = s(rec.get("DOI"))
    mode = s(rec.get("Reaction mode")) or "未注明模式"
    cat_raw = s(rec.get("Catalyst"))
    cat = catalyst_entity(cat_raw, rec.get("Carrier material"))
    method = canon_method(rec.get("Material synthesis methods"))

    if year.isdigit():
        add_node("y" + year, year + " 年", "year", ["M01"], 年份=year)
        year_counter[year] += 1
    mid_mode = _uid("m_", mode)
    add_node(mid_mode, mode, "mode", ["M01"], 模式=mode)
    mode_counter[mode] += 1

    paper_props = dict(
        年份=year if year.isdigit() else "",
        DOI=doi if doi.lower() not in NA else "",
        标题=title,
        反应模式=mode,
        催化剂=cat["name"] if cat else cat_raw,
        CO2转化率=s(rec.get("Conversion rate of CO2 (%)")),
        CH4转化率=s(rec.get("Conversion rate of CH4 (%)")),
        H2CO比=s(rec.get("H2/CO ratio")),
        稳定性=s(rec.get("Stability")),
        积碳=s(rec.get("Carbon deposit amount")),
        烧结=s(rec.get("Degree of sintering")),
        文件=s(rec.get("File")),
    )
    pname = "%s · %s" % (pid.upper(), (title[:38] + "…") if len(title) > 38 else (title or cat_raw))
    add_node(pid, pname, "paper", ["M01"], **paper_props)

    if year.isdigit():
        add_link(pid, "y" + year, "发表年份")
    add_link(pid, mid_mode, "反应模式")

    if cat:
        add_node(cat["id"], cat["name"], "catalyst", ["M01", "M02", "M03"],
                 催化剂=cat["name"], 载体=cat["support"], 活性金属="、".join(cat["metals"]))
        add_link(pid, cat["id"], "研究体系")
        cat_rows[cat["id"]].append(rec)
        for m in cat["metals"]:
            mid = "me_" + m.lower()
            role = "助剂/第二组分" if m in PROMOTERISH else "活性组分"
            add_node(mid, m, "metal", ["M01", "M02"], 元素=m, 角色=role)
            add_link(cat["id"], mid, role)
        sid = _uid("sp_", cat["support"])
        add_node(sid, cat["support"], "support", ["M01", "M02"], 载体=cat["support"])
        add_link(cat["id"], sid, "载体")
        mid2 = _uid("mt_", method)
        add_node(mid2, method, "method", ["M01", "M02"], 方法=method)
        add_link(cat["id"], mid2, "制备方法")

    # ---- M03：条件—性能—失活（起点是催化剂实体，不再挂文献节点） ----
    src = cat["id"] if cat else None
    if src is None:
        m03_skip_no_cat += 1
    else:
        for fn, rel, ntype in [
            (bin_temp, "反应温度", "condition"),
            (bin_ghsv, "空速", "condition"),
            (bin_pressure, "反应压力", "condition"),
            (bin_feed, "进料比", "condition"),
            (bin_amount, "催化剂用量", "condition"),
            (bin_runtime, "反应时间", "condition"),
            (bin_stability, "稳定性", "metric"),
            (lambda v: bin_conv(v, "CO2"), "CO2 转化", "metric"),
            (lambda v: bin_conv(v, "CH4"), "CH4 转化", "metric"),
            (bin_h2co, "H2/CO", "metric"),
            (bin_coke, "积碳", "metric"),
        ]:
            key = {
                "反应温度": "Reaction temperature (℃)", "空速": "Gas Hourly Space Velocity (GHSV)",
                "反应压力": "Reaction pressure", "进料比": "Feed ratio", "催化剂用量": "Catalyst amount (mg)",
                "反应时间": "Reaction time (h)", "稳定性": "Stability",
                "CO2 转化": "Conversion rate of CO2 (%)", "CH4 转化": "Conversion rate of CH4 (%)",
                "H2/CO": "H2/CO ratio", "积碳": "Carbon deposit amount",
            }[rel]
            b = fn(rec.get(key))
            if b:
                bid, bname = b
                add_node(bid, bname, ntype, ["M03"])
                add_link(src, bid, rel)

        d = deact_node(rec.get("Degree of sintering"))
        if d:
            add_node(d[0], d[1], "deact", ["M03"])
            add_link(src, d[0], "烧结行为")

        it = inter_node(rec.get("Key intermediate"))
        if it:
            iid = _uid("i_", it)
            add_node(iid, it, "intermediate", ["M03"], 中间体=it)
            add_link(src, iid, "关键中间体")

# ---------------------------------------------------------------- M02：路线与催化剂属性
def agg_bin(rows_, getter, binner, by="median"):
    vals = [num(getter(r)) for r in rows_]
    vals = [v for v in vals if v is not None]
    if not vals:
        return None
    v = statistics.median(vals) if by == "median" else max(vals)
    return binner(v)


def bin_loading(v):
    if v is None:
        return None
    if v < 3:
        return ("l_lt3", "金属载量 < 3 wt%")
    if v < 5:
        return ("l_3", "金属载量 3–5 wt%")
    if v < 10:
        return ("l_5", "金属载量 5–10 wt%")
    if v < 15:
        return ("l_10", "金属载量 10–15 wt%")
    return ("l_15", "金属载量 ≥ 15 wt%")


def bin_size(v):
    if v is None:
        return None
    if v < 3:
        return ("d_lt3", "粒径 < 3 nm")
    if v < 5:
        return ("d_3", "粒径 3–5 nm")
    if v < 10:
        return ("d_5", "粒径 5–10 nm")
    if v < 20:
        return ("d_10", "粒径 10–20 nm")
    return ("d_20", "粒径 ≥ 20 nm")


def bin_area(v):
    if v is None:
        return None
    if v < 50:
        return ("sa_lt50", "比表面 < 50 m²/g")
    if v < 100:
        return ("sa_50", "比表面 50–100 m²/g")
    if v < 200:
        return ("sa_100", "比表面 100–200 m²/g")
    if v < 300:
        return ("sa_200", "比表面 200–300 m²/g")
    return ("sa_300", "比表面 ≥ 300 m²/g")


def bin_calct(v):
    if v is None:
        return None
    if v < 500:
        return ("ct_lt500", "焙烧温度 < 500 °C")
    if v < 600:
        return ("ct_500", "焙烧温度 500–600 °C")
    if v < 700:
        return ("ct_600", "焙烧温度 600–700 °C")
    if v < 800:
        return ("ct_700", "焙烧温度 700–800 °C")
    if v < 900:
        return ("ct_800", "焙烧温度 800–900 °C")
    return ("ct_900", "焙烧温度 ≥ 900 °C")


for cid, rows_ in cat_rows.items():
    cat = nodes[cid]
    metals = cat["props"].get("活性金属", "").split("、")
    rk, rn = route_of(cat["name"], metals)
    add_node(rk, rn, "route", ["M02"], 路线=rn)
    add_link(cid, rk, "所属路线")

    for fn, rel in [(lambda r: r.get("Metal loading"), "载量档"),
                    (lambda r: r.get("Particle size (nm)"), "粒径档"),
                    (lambda r: r.get("Specific surface area (m²/g)"), "比表面档"),
                    (lambda r: r.get("Calcination temperature (℃)"), "焙烧温度档")]:
        b = agg_bin(rows_, fn, {
            "载量档": bin_loading, "粒径档": bin_size,
            "比表面档": bin_area, "焙烧温度档": bin_calct}[rel])
        if b:
            bid, bname = b
            add_node(bid, bname, "property", ["M02"])
            add_link(cid, bid, rel)

# ---------------------------------------------------------------- 模块切分与输出
TYPE_LABEL = {
    "paper": "文献", "catalyst": "催化剂", "metal": "活性金属", "support": "载体",
    "method": "制备方法", "year": "发表年份", "mode": "反应模式", "route": "技术路线",
    "property": "材料属性档", "condition": "反应条件", "metric": "性能指标",
    "deact": "失活行为", "intermediate": "关键中间体",
}

nodes_by_module = {"M01": [], "M02": [], "M03": []}
for n in nodes.values():
    for m in n["m"]:
        if m in nodes_by_module:
            nodes_by_module[m].append(n)
# M03 只保留真正连上条件/性能的实体：一条数值都没有的催化剂不画进 M03（否则是孤立点）
_ids03 = {n["id"] for n in nodes_by_module["M03"]}
_ls03 = [l for l in links if l["source"] in _ids03 and l["target"] in _ids03]
_deg03 = set()
for l in _ls03:
    _deg03.add(l["source"])
    _deg03.add(l["target"])
_dropped = [n["name"] for n in nodes_by_module["M03"] if n["id"] not in _deg03]
nodes_by_module["M03"] = [n for n in nodes_by_module["M03"] if n["id"] in _deg03]
if _dropped:
    print("M03：剔除 %d 个没有任何条件/性能连接的孤立实体（%s）" % (len(_dropped), "、".join(_dropped[:5])))

manifest = {"generated_from": "DRM_Catalyst_Entity_Data_all.xlsx",
            "record_count": len(records), "modules": {}}

for m, ns in nodes_by_module.items():
    ids = {n["id"] for n in ns}
    ls = [l for l in links if l["source"] in ids and l["target"] in ids]
    payload = {
        "module": m,
        "nodes": sorted(ns, key=lambda x: (x["type"], x["id"])),
        "links": ls,
    }
    with open(os.path.join(OUT, m + ".json"), "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, separators=(",", ":"))
    manifest["modules"][m] = {
        "file": "data/%s.json" % m, "nodes": len(ns), "links": len(ls),
        "types": dict(Counter(n["type"] for n in ns)),
    }
    print("%s: %d 节点 / %d 关系 (%d KB)" % (m, len(ns), len(ls),
          os.path.getsize(os.path.join(OUT, m + ".json")) // 1024))

manifest["type_labels"] = TYPE_LABEL
manifest["routes"] = {
    "R1": "R1 单金属负载型", "R2": "R2 双金属 / 合金",
    "R3": "R3 贵金属体系", "R4": "R4 钙钛矿 / 尖晶石 / 水滑石衍生",
}
manifest["years"] = sorted(year_counter)
with open(os.path.join(OUT, "manifest.json"), "w", encoding="utf-8") as f:
    json.dump(manifest, f, ensure_ascii=False, indent=1)

print("催化剂：%d 个归一实体（原始 %d 个写法）" %
      (sum(1 for n in nodes.values() if n["type"] == "catalyst"),
       len({s(r.get("Catalyst")) for r in records})))
print("总节点：%d，总关系：%d" % (len(nodes), len(links)))
if m03_skip_no_cat:
    print("提示：%d 条记录因 Catalyst 列为空，未进入 M03（无催化剂可挂）" % m03_skip_no_cat)
