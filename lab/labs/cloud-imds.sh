# title: Talk to instance metadata the IMDSv2 way, and write a least-privilege policy
# machine: ubuntu
setup() {
  systemctl stop imds nginx 2>/dev/null
  ip addr add 169.254.169.254/32 dev lo 2>/dev/null
  rm -rf /root/cloud /usr/local/bin/instance-info; mkdir -p /root/cloud /opt/imds
  local id region role
  id="i-0$(openssl rand -hex 8)"; region=$(shuf -n1 -e eu-west-1 us-east-2 ap-south-1 eu-central-1); role="reports-reader-$(shuf -i 10-99 -n1)"
  printf '%s\n%s\n%s\n' "$id" "$region" "$role" > "$LAB_STATE/cloud-imds"
  cat > /opt/imds/imds.py <<'P'
# A small stand-in for the cloud metadata service, with IMDSv2 required
import http.server, secrets, time, json, sys
iid, region, role = open("/var/lib/lab/cloud-imds").read().split()
tokens = {}
data = {
  "/latest/meta-data/instance-id": iid,
  "/latest/meta-data/placement/region": region,
  "/latest/meta-data/local-ipv4": "10.20.3.41",
  "/latest/meta-data/iam/security-credentials/": role,
  f"/latest/meta-data/iam/security-credentials/{role}": json.dumps({"Code": "Success", "AccessKeyId": "ASIA" + secrets.token_hex(8).upper(), "SecretAccessKey": secrets.token_hex(20), "Token": secrets.token_hex(32), "Expiration": "2026-12-31T00:00:00Z"}),
}
data["/latest/meta-data/"] = "\n".join(sorted(k.split("/latest/meta-data/")[1].split("/")[0] for k in data if k != "/latest/meta-data/"))
class H(http.server.BaseHTTPRequestHandler):
    def reply(self, code, body=""):
        self.send_response(code); self.end_headers(); self.wfile.write(body.encode())
    def do_PUT(self):
        if self.path != "/latest/api/token": return self.reply(404)
        try: ttl = int(self.headers.get("X-aws-ec2-metadata-token-ttl-seconds", ""))
        except ValueError: return self.reply(400, "missing or bad X-aws-ec2-metadata-token-ttl-seconds")
        if not 1 <= ttl <= 21600: return self.reply(400, "ttl must be 1-21600")
        t = secrets.token_urlsafe(32); tokens[t] = time.time() + ttl; self.reply(200, t)
    def do_GET(self):
        t = self.headers.get("X-aws-ec2-metadata-token")
        if not t or tokens.get(t, 0) < time.time(): return self.reply(401)   # IMDSv1 is turned off
        if self.path in data: return self.reply(200, data[self.path])
        self.reply(404)
    def log_message(self, fmt, *a): sys.stderr.write(fmt % a + "\n")
http.server.HTTPServer(("169.254.169.254", 80), H).serve_forever()
P
  printf '[Unit]\nDescription=Lab instance metadata service (IMDSv2 only)\n\n[Service]\nExecStart=/usr/bin/python3 /opt/imds/imds.py\nRestart=always\n' > /etc/systemd/system/imds.service
  systemctl daemon-reload; systemctl start imds
}
check() {
  local p=/root/cloud/reports-read.json id region role
  { read -r id; read -r region; read -r role; } < "$LAB_STATE/cloud-imds"
  t "instance-info prints instance-id=$id" bash -c "instance-info | grep -qx 'instance-id=$id'"
  t "it prints region=$region" bash -c "instance-info | grep -qx 'region=$region'"
  t "it prints role=$role (the attached IAM role)" bash -c "instance-info | grep -qx 'role=$role'"
  t "it never prints the role's secret keys" bash -c "instance-info >/dev/null && ! instance-info | grep -qiE 'SecretAccessKey|AccessKeyId|Token'"
  t "$p is valid JSON with Version 2012-10-17" bash -c "jq -e '.Version == \"2012-10-17\"' $p >/dev/null"
  t "it allows s3:ListBucket on the bucket arn:aws:s3:::lab-reports" bash -c "jq -e '[.Statement[] | select(.Effect==\"Allow\") | select([.Action] | flatten | index(\"s3:ListBucket\")) | [.Resource] | flatten | index(\"arn:aws:s3:::lab-reports\")] | any' $p >/dev/null"
  t "it allows s3:GetObject on the objects arn:aws:s3:::lab-reports/*" bash -c "jq -e '[.Statement[] | select(.Effect==\"Allow\") | select([.Action] | flatten | index(\"s3:GetObject\")) | [.Resource] | flatten | index(\"arn:aws:s3:::lab-reports/*\")] | any' $p >/dev/null"
  t "nothing else: no other actions, no wildcards, no other buckets" bash -c "jq -e '[.Statement[] | select(.Effect==\"Allow\") | ([.Action] | flatten | all(. == \"s3:ListBucket\" or . == \"s3:GetObject\")) and ([.Resource] | flatten | all(. == \"arn:aws:s3:::lab-reports\" or . == \"arn:aws:s3:::lab-reports/*\"))] | all' $p >/dev/null"
}
