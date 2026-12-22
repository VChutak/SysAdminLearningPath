"""mkmail.py: build the phishing-analysis samples and the lab DNS zone they need.

Writes mail/legit.eml, mail/phish.eml, mail/spoof.eml and context/dns.json. Every domain ends in
.example (reserved, never real) and every address is from documentation ranges.
Both messages are DKIM-signed with throwaway keys made on each run, so DKIM can be
verified for real by mailcheck.py against the zone file. Needs: dkimpy."""
import base64, json, subprocess
from email.message import EmailMessage
from email.utils import format_datetime
from datetime import datetime, timezone
from pathlib import Path
import dkim

HERE = Path(__file__).parent

def key():
    pem = subprocess.run(["openssl", "genpkey", "-algorithm", "RSA", "-pkeyopt", "rsa_keygen_bits:2048"],
                         capture_output=True, check=True).stdout
    der = subprocess.run(["openssl", "pkey", "-pubout", "-outform", "DER"], input=pem,
                         capture_output=True, check=True).stdout
    return pem, base64.b64encode(der).decode()

northwind_key, northwind_pub = key()
mailer_key, mailer_pub = key()
zone = {
    "northwind.example": {"TXT": ["v=spf1 ip4:192.0.2.25 include:_spf.mailer.example -all"]},
    "_dmarc.northwind.example": {"TXT": ["v=DMARC1; p=reject; rua=mailto:dmarc@northwind.example"]},
    "s2026._domainkey.northwind.example": {"TXT": [f"v=DKIM1; k=rsa; p={northwind_pub}"]},
    "_spf.mailer.example": {"TXT": ["v=spf1 ip4:203.0.113.0/24 -all"]},
    "n0rthwind.example": {"TXT": ["v=spf1 ip4:198.51.100.77 ~all"]},
    "mailer.example": {"TXT": ["v=spf1 include:_spf.mailer.example -all"]},
    "m1._domainkey.mailer.example": {"TXT": [f"v=DKIM1; k=rsa; p={mailer_pub}"]},
}
(HERE.parent / "context" / "dns.json").write_text(json.dumps(zone, indent=1))

def build(path, frm, reply_to, rcpt, subject, received, envelope, body_text, html, attach, signer):
    m = EmailMessage()
    m["Return-Path"] = f"<{envelope}>"
    for r in received:
        m["Received"] = r
    m["From"], m["To"], m["Subject"] = frm, rcpt, subject
    if reply_to:
        m["Reply-To"] = reply_to
    m["Date"] = format_datetime(datetime(2026, 12, 21, 8, 14, tzinfo=timezone.utc))
    m["Message-ID"] = f"<{abs(hash(subject))}@{envelope.split('@')[1]}>"
    m.set_content(body_text)
    m.add_alternative(html, subtype="html")
    for name, data, ctype in attach:
        main, sub = ctype.split("/")
        m.add_attachment(data, maintype=main, subtype=sub, filename=name)
    raw = m.as_bytes()
    if not signer:
        return path.write_bytes(raw)
    d, sel, k = signer
    sig = dkim.sign(raw, sel.encode(), d.encode(), k, include_headers=[b"from", b"to", b"subject", b"date", b"message-id"])
    path.write_bytes(sig + raw)

build(HERE / "legit.eml",
      '"Northwind Payroll" <payroll@northwind.example>', None, "alice@northwind.example",
      "Your December payslip is ready",
      ["from mail.northwind.example (mail.northwind.example [192.0.2.25]) by mx.northwind.example with ESMTPS; Mon, 21 Dec 2026 08:14:03 +0000"],
      "payroll@northwind.example",
      "Your payslip is in the HR portal: https://hr.northwind.example/payslips\n",
      '<p>Your payslip is in the <a href="https://hr.northwind.example/payslips">HR portal</a>.</p>',
      [], ("northwind.example", "s2026", northwind_key))

smuggle = b"""<html><body><script>
/* HTML smuggling sample: builds a file in the browser so the mail gateway never sees it.
   The "payload" here is harmless text. */
var d = atob('VGhpcyBpcyBhIGhhcm1sZXNzIGxhYiBzYW1wbGUu');
var b = new Blob([d], {type: 'application/octet-stream'});
var a = document.createElement('a'); a.href = URL.createObjectURL(b);
a.download = 'Invoice_4471.iso'; a.click();
</script><p>Loading your document...</p></body></html>"""
build(HERE / "phish.eml",
      '"Northwind IT Service Desk" <it-support@n0rthwind.example>', "helpdesk.northwind@freemail.example",
      "alice@northwind.example",
      "Action required: password expires in 2 hours",
      ["from bulk7.mailer.example (bulk7.mailer.example [203.0.113.23]) by mx.northwind.example with ESMTPS; Mon, 21 Dec 2026 08:13:58 +0000"],
      "bounce-7731@mailer.example",
      "Your password expires in 2 hours. Keep it: https://portal.northwind.example/keep\n",
      '<p>Your Northwind password expires in <b>2 hours</b>.</p>'
      '<p><a href="http://198.51.100.23/n/keep.php?u=alice@northwind.example">https://portal.northwind.example/keep</a></p>'
      '<p>See the attached invoice for the licence renewal.</p>',
      [("Invoice_4471.html", smuggle, "text/html")],
      ("mailer.example", "m1", mailer_key))
build(HERE / "spoof.eml",
      '"Northwind Payroll" <payroll@northwind.example>', None, "alice@northwind.example",
      "Updated bank details for your salary",
      ["from vps-4410.hosting.example (vps-4410.hosting.example [198.51.100.66]) by mx.northwind.example with ESMTP; Mon, 21 Dec 2026 08:20:11 +0000"],
      "payroll@northwind.example",
      "Please confirm your bank details today: https://hr.northwind.example/bank\n",
      '<p>Please <a href="http://hr-northwind.hosting.example/bank">confirm your bank details</a> today.</p>',
      [], None)
print("wrote mail/legit.eml, mail/phish.eml, mail/spoof.eml, context/dns.json")
