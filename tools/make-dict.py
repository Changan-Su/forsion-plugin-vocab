"""把 ECDICT 的 ecdict.csv 做成插件随包带的小词典 src/assets/dict.tsv.gz。

    python3 -I tools/make-dict.py <ecdict.csv> [输出文件] [--top=N]

收两类词：带考试标签的，和词频排在前 N 的（缺省 20000，给导入的词表补音标和释义）。
每行「词\t音标\t释义\t标签位」，按词频排。标签位：四级 1、六级 2、考研 4、托福 8、雅思 16、GRE 32。
ecdict.csv 来自 https://github.com/skywind3000/ECDICT（MIT），约 66 MB，不放进仓库。
现在这份用的是提交 39cfb9672c0906b63569e0453c2e6abfb9ab182a，
sha256 d1ecbdf9ee2b920afb6f430ca6b6bb9f559588cf0dff86e04bd255f9390843cc。
"""
import csv, gzip, re, sys
from collections import Counter

TAGS = {"cet4": 1, "cet6": 2, "ky": 4, "toefl": 8, "ielts": 16, "gre": 32}
csv.field_size_limit(10**7)


def phonetic(p):
    """ECDICT 的音标混着几套老写法：统一成常见字母，几种读法只留第一种；转码坏掉的（带 \\ 或 @）宁可不要。"""
    if re.search(r"[\\@\t]", p):
        return ""
    p = re.split(r";|[,.]\s", p.strip(" []"))[0]
    for old, new in (("ә", "ə"), ("є", "ɛ"), ("ε", "ɛ"), ("^", "ɡ"), ("'", "ˈ"), (",", "ˌ"), (".", "ˌ"), (":", "ː")):
        p = p.replace(old, new)
    return p.strip()


INSIDE = r"(?![^（(]*[)）])"  # 括号里的标点不切


def meaning(t):
    lines = [re.sub(r"\s+", " ", x).strip() for x in t.replace("\r", "").replace("\\r", "").replace("\\n", "\n").split("\n")]
    lines = [x for x in lines if x]
    # 「[计] 加速」这种学科释义，只在没有别的释义时用
    lines = [x for x in lines if not x.startswith("[")] or [re.sub(r"^\[[^\]]*\]\s*", "", x) for x in lines]
    out = []
    for x in lines[:4]:  # 每种词性最多留四个意思，够认，也不撑大词典
        m = re.match(r"^((?:[a-z]+\.\s?)+)?(.*)$", x)
        parts = [y.strip() for y in re.split(r"[,，;；]" + INSIDE, m.group(2)) if y.strip()]
        if parts:
            out.append(((m.group(1) or "").strip() + " " + ", ".join(parts[:4])).strip().replace("；", "，").replace(";", "，"))
    return "；".join(out)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    top = next((int(a[6:]) for a in sys.argv if a.startswith("--top=")), 20000)
    if not args:
        sys.exit(__doc__)
    best, bits, count = {}, Counter(), Counter()  # 大小写不同的几条合成一条，标签取并集，优先留有标签的、常用的
    with open(args[0], encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            w = r["word"].strip()
            tag = sum(TAGS.get(t, 0) for t in set(r["tag"].split()))
            rank = min([int(r[k]) for k in ("frq", "bnc") if r[k].isdigit() and int(r[k]) > 0], default=10**9)
            if not (tag or rank <= top) or not re.fullmatch(r"[^\W\d_][^\W\d_' .-]*(?:[' .-]+[^\W\d_]+)*[.']?", w):
                continue
            m = meaning(r["translation"])
            if not m:
                continue
            key, row = w.lower(), (not tag, rank, w, phonetic(r["phonetic"]), m)
            bits[key] |= tag
            if key not in best or row < best[key]:
                best[key] = row
    rows = [(rank, w, p, m, bits[k]) for k, (_, rank, w, p, m) in best.items()]
    for r in rows:
        for k, b in TAGS.items():
            count[k] += bool(r[4] & b)
    rows.sort(key=lambda x: (x[0], x[1]))
    data = "\n".join("\t".join((w, p, m, str(b))) for _, w, p, m, b in rows).encode()
    out = gzip.compress(data, 9, mtime=0)
    print("、".join(f"{k} {count[k]}" for k in TAGS), f"；共 {len(rows)} 词，压缩后 {len(out) / 1024:.0f} KB，嵌进 main.js 约 {len(out) * 4 / 3 / 1024:.0f} KB")
    if len(args) > 1:
        with open(args[1], "wb") as f:
            f.write(out)


main()
