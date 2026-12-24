"""把 ECDICT 的 ecdict.csv 做成插件随包带的小词典 src/assets/dict.tsv.gz。

    python3 -I tools/make-dict.py <ecdict.csv> [输出文件] [--top=N]

收两类词：带考试标签的，和词频排在前 N 的（缺省 20000，给导入的词表补音标和释义）。
每行「词\t音标\t释义\t标签位」，按词频排。标签位：四级 1、六级 2、考研 4、托福 8、雅思 16、GRE 32。
ecdict.csv 来自 https://github.com/skywind3000/ECDICT（MIT），约 66 MB，不放进仓库。
"""
import csv, gzip, re, sys
from collections import Counter

TAGS = {"cet4": 1, "cet6": 2, "ky": 4, "toefl": 8, "ielts": 16, "gre": 32}
csv.field_size_limit(10**7)


def phonetic(p):
    p = p.strip().replace("ә", "ə").replace("'", "ˈ").replace(",", "ˌ").replace(":", "ː")
    return "" if "\t" in p else p


def meaning(t):
    lines = [re.sub(r"\s+", " ", x).strip() for x in t.replace("\r", "").replace("\\n", "\n").split("\n")]
    lines = [x for x in lines if x and not x.startswith("[")]
    out = []
    for x in lines[:4]:  # 每种词性最多留四个意思，够认，也不撑大词典
        m = re.match(r"^((?:[a-z]+\.\s?)+)?(.*)$", x)
        parts = [y.strip() for y in re.split(r"[,，;；]", m.group(2)) if y.strip()]
        if parts:
            out.append(((m.group(1) or "").strip() + " " + ", ".join(parts[:4])).strip())
    return "；".join(out)


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    top = next((int(a[6:]) for a in sys.argv if a.startswith("--top=")), 20000)
    if not args:
        sys.exit(__doc__)
    rows, seen, count = [], set(), Counter()
    with open(args[0], encoding="utf-8", newline="") as f:
        for r in csv.DictReader(f):
            w = r["word"].strip()
            bits = sum(TAGS.get(t, 0) for t in set(r["tag"].split()))
            rank = min([int(r[k]) for k in ("frq", "bnc") if r[k].isdigit() and int(r[k]) > 0], default=10**9)
            if not (bits or rank <= top) or not re.fullmatch(r"[A-Za-z][A-Za-z' .-]*", w) or w.lower() in seen:
                continue
            m = meaning(r["translation"])
            if not m:
                continue
            seen.add(w.lower())
            rows.append((rank, w, phonetic(r["phonetic"]), m, bits))
            for k, b in TAGS.items():
                count[k] += bool(bits & b)
    rows.sort(key=lambda x: (x[0], x[1]))
    data = "\n".join("\t".join((w, p, m, str(b))) for _, w, p, m, b in rows).encode()
    out = gzip.compress(data, 9, mtime=0)
    print("、".join(f"{k} {count[k]}" for k in TAGS), f"；共 {len(rows)} 词，压缩后 {len(out) / 1024:.0f} KB，嵌进 main.js 约 {len(out) * 4 / 3 / 1024:.0f} KB")
    if len(args) > 1:
        with open(args[1], "wb") as f:
            f.write(out)


main()
