"""mailcheck.py MESSAGE.eml: the first look at a reported phishing email.

    python3 mailcheck.py mail/phish.eml

Shows the sender identities (From, Return-Path, Reply-To, the connecting IP from the
top Received header), checks SPF for the connecting IP, verifies every DKIM signature,
evaluates DMARC alignment against the From domain, lists links (flagging text that
shows a different address from where the link goes) and attachments (type, SHA-256,
risky content). Nothing is opened, rendered or executed.

SPF, DKIM and DMARC records come from context/dns.json, the lab's DNS zone (the
sample domains end in .example and do not exist). For a real message, your mail
server already ran these checks: read its Authentication-Results header, and look
records up yourself with dig (dig +short txt _dmarc.example.com).
Needs: dkimpy, pyspf, dnspython."""
import email, hashlib, json, re, sys
from email import policy
from html.parser import HTMLParser
from pathlib import Path
import dkim, spf

ZONE = json.loads((Path(__file__).parent / "context" / "dns.json").read_text())

def txt(name):
    return ZONE.get(name.rstrip(".").lower(), {}).get("TXT", [])

def lab_dns(name, qtype, *args, **kw):          # pyspf's resolver hook
    return [((name, qtype), [t.encode()]) for t in txt(name)] if qtype in ("TXT", "SPF") else []
spf.DNSLookup = lab_dns

def dkim_dns(name, timeout=5):                   # dkimpy's resolver hook
    t = txt(name.decode() if isinstance(name, bytes) else name)
    return t[0].encode() if t else None

def org(domain):                                 # organisational domain, simplified: last two labels
    return ".".join(domain.lower().split(".")[-2:])

def addr_domain(value):
    m = re.search(r"@([\w.\-]+)", value or "")
    return m.group(1).lower() if m else ""

class Links(HTMLParser):
    def __init__(self):
        super().__init__(); self.links, self.href, self.text = [], None, ""
    def handle_starttag(self, tag, attrs):
        if tag == "a": self.href, self.text = dict(attrs).get("href", ""), ""
    def handle_data(self, data):
        if self.href is not None: self.text += data
    def handle_endtag(self, tag):
        if tag == "a" and self.href is not None:
            self.links.append((self.text.strip(), self.href)); self.href = None

raw = Path(sys.argv[1]).read_bytes()
msg = email.message_from_bytes(raw, policy=policy.default)
frm, rp, reply = msg["From"], msg["Return-Path"], msg["Reply-To"]
recv = msg.get_all("Received", [])[0]
ip = re.search(r"\[([\d.]+)\]", recv).group(1)
from_dom, env_dom = addr_domain(frm), addr_domain(rp)

print("== Who sent it")
print(f"From:          {frm}")
print(f"Return-Path:   {rp}   (envelope sender, used by SPF)")
print(f"Reply-To:      {reply or '-'}")
print(f"Connecting IP: {ip}   (top Received header, added by our mail server)")

print("\n== Authentication")
spf_res, spf_why = spf.check2(i=ip, s=rp.strip("<>"), h="unknown")
print(f"SPF   {spf_res:9} envelope domain {env_dom}: {spf_why}")
dkim_doms = []
for i, h in enumerate(msg.get_all("DKIM-Signature", [])):
    d = re.search(r"\bd=([\w.\-]+)", h).group(1).lower()
    ok = dkim.verify(raw, dnsfunc=dkim_dns) if i == 0 else dkim.DKIM(raw).verify(idx=i, dnsfunc=dkim_dns)
    print(f"DKIM  {'pass' if ok else 'fail':9} signed by d={d}")
    if ok: dkim_doms.append(d)
if not dkim_doms and not msg.get_all("DKIM-Signature"):
    print("DKIM  none      no signature")
spf_aligned = spf_res == "pass" and org(env_dom) == org(from_dom)
dkim_aligned = any(org(d) == org(from_dom) for d in dkim_doms)
rec = next((t for t in txt(f"_dmarc.{from_dom}")), None)
policy_ = re.search(r"p=(\w+)", rec).group(1) if rec else None
if not rec:
    print(f"DMARC none      {from_dom} publishes no DMARC record")
else:
    res = "pass" if (spf_aligned or dkim_aligned) else "fail"
    print(f"DMARC {res:9} policy p={policy_}; SPF aligned: {spf_aligned}, DKIM aligned: {dkim_aligned}")
print(f"Alignment: From domain {from_dom} | SPF domain {env_dom} | DKIM domains {', '.join(dkim_doms) or '-'}")

print("\n== Links")
for part in msg.walk():
    if part.get_content_type() == "text/html" and not part.get_filename():
        p = Links(); p.feed(part.get_content())
        for text, href in p.links:
            shown = re.search(r"https?://([^/\s]+)", text)
            real = re.search(r"https?://([^/\s]+)", href)
            flag = "  <-- text shows a different host" if shown and real and shown.group(1) != real.group(1) else ""
            if re.match(r"https?://\d+\.\d+\.\d+\.\d+", href): flag += "  <-- raw IP address"
            print(f"'{text}' -> {href.replace('http', 'hxxp')}{flag}")

print("\n== Attachments")
found = False
for part in msg.iter_attachments():
    found = True
    data = part.get_payload(decode=True)
    risky = [w for w, rx in {"script": rb"<script", "atob() decoding": rb"atob\(", "Blob download (HTML smuggling)": rb"new Blob|\.download\s*=",
                             "macro-enabled Office": rb"vbaProject", "disk image name": rb"\.(iso|img|vhdx?)\b"}.items()
             if re.search(rx, data, re.I)]
    print(f"{part.get_filename()}  {part.get_content_type()}  {len(data)} bytes  sha256 {hashlib.sha256(data).hexdigest()}")
    if risky: print("  contains: " + ", ".join(risky))
if not found:
    print("none")
