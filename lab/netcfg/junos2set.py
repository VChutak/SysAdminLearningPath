#!/usr/bin/env python3
"""junos2set.py FILE: turn a hierarchical JunOS config into set commands,
like "show configuration | display set" on the device. Every leaf becomes one
line with its full path, which is easy to grep, diff and paste."""
import re
import sys

TOKEN = re.compile(r'"(?:[^"\\]|\\.)*"|[{};\[\]]|[^\s{};\[\]"]+')


def tokens(text):
    text = re.sub(r"/\*.*?\*/", " ", text, flags=re.S)       # /* comments */
    text = re.sub(r"(^|\s)(##|#).*$", " ", text, flags=re.M)   # ## SECRET-DATA and # comments
    return TOKEN.findall(text)


def walk(toks):
    path, words, out, lst = [], [], [], None
    for t in toks:
        if lst is not None:                    # inside [ a b c ]
            if t == "]":
                for item in lst:
                    out.append(path + words + [item])
                words, lst = [], None
                continue
            lst.append(t)
            continue
        if t == "[":
            lst = []
        elif t == "{":
            path.append(words); words = []
        elif t == "}":
            path.pop()
        elif t == ";":
            if words:
                out.append(path + words)
            words = []
        else:
            words.append(t)
    return out


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    for parts in walk(tokens(open(sys.argv[1]).read())):
        flat = [w for p in parts for w in (p if isinstance(p, list) else [p])]
        print("set " + " ".join(flat))


if __name__ == "__main__":
    main()
