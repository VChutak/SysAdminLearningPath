#!/usr/bin/env bash
# Capstone check for D11 - A Cloud Provider (AWS). It reads the JSON that
# Terraform (or OpenTofu) prints for a saved plan or for the current state, and
# checks the AWS resources in it. It never calls AWS and changes nothing.
# Make the input in your Terraform folder with one of:
#   terraform plan -out tfplan && terraform show -json tfplan > plan.json
#   terraform show -json > plan.json            # the applied state
# Needs: python3.
# Usage: verify-d11.sh plan.json
set -u
JSON=${1:?path to the output of terraform show -json}

# ---- helpers: each check prints one line; the last line is the code to paste ----
PASSED=()
FAILED=()
pass() { PASSED+=("$1"); printf '\033[32mPASS\033[0m %s. %s\n' "$1" "$2"; }
fail() { FAILED+=("$1"); printf '\033[31mFAIL\033[0m %s. %s\n     -> %s\n' "$1" "$2" "$3"; }
skip() { printf '\033[33mSKIP\033[0m %s. %s (%s)\n' "$1" "$2" "$3"; }
summary() {
  local IFS=,
  echo
  echo "Paste this line into the capstone box on the spine page:"
  echo "CAPSTONE $1 PASS ${PASSED[*]:-none} FAIL ${FAILED[*]:-none}"
}
command -v python3 >/dev/null 2>&1 || { echo "python3 is not installed"; exit 2; }
[ -f "$JSON" ] || { echo "no such file: $JSON"; exit 2; }
WORK=$(mktemp -d)

# ---- checks 1-8 in python: one line per check, "N|PASS or FAIL|text|problems" ----
python3 - "$JSON" >"$WORK/results.txt" <<'PY'
import json, sys
data = json.load(open(sys.argv[1]))
def out(n, ok, text, probs): print(f"{n}|{'PASS' if ok else 'FAIL'}|{text}|{'; '.join(probs[:4])}")

# Collect managed resources from a plan (planned_values) or a state (values),
# including child modules. Values that are only known after apply become "<unknown>".
UNK = "<unknown>"
unknown = {}
for rc in data.get("resource_changes", []):
    unknown[rc["address"]] = rc.get("change", {}).get("after_unknown") or {}
def merge(vals, unk):
    if isinstance(unk, dict):
        vals = dict(vals or {})
        for k, u in unk.items():
            if u is True and vals.get(k) in (None, [], {}): vals[k] = UNK
            elif isinstance(u, (dict, list)) and k in vals: vals[k] = merge(vals[k], u)
        return vals
    if isinstance(unk, list) and isinstance(vals, list):
        return [merge(v, unk[i]) if i < len(unk) else v for i, v in enumerate(vals)]
    return vals
res = []
def walk(mod):
    for r in mod.get("resources", []):
        if r.get("mode") == "managed":
            r = dict(r); r["values"] = merge(r.get("values", {}), unknown.get(r["address"], {}))
            res.append(r)
    for c in mod.get("child_modules", []): walk(c)
root = (data.get("planned_values") or data.get("values") or {}).get("root_module", {})
walk(root)
if not res:
    for n in range(1, 9): out(n, False, "Not checked", ["no managed resources found in the JSON"])
    sys.exit()
def of(t): return [r for r in res if r["type"] == t]
def v(r): return r["values"]
def name(r): return r["address"]

# 1 network: VPC, subnets in two AZs, NAT, private default route through NAT
probs = []
subnets = of("aws_subnet")
azs = {v(s).get("availability_zone") for s in subnets} - {None, UNK}
if not of("aws_vpc"): probs.append("no aws_vpc")
if len(subnets) < 4: probs.append(f"{len(subnets)} subnets (want 2 public + 2 private)")
if len(azs) < 2: probs.append(f"subnets in {len(azs)} availability zone(s)")
if not of("aws_nat_gateway"): probs.append("no NAT gateway for the private subnets")
rts = of("aws_route_table")
nat_rt = [r for r in rts if any(rt.get("nat_gateway_id") for rt in (v(r).get("route") or []) if isinstance(rt, dict))]
igw_rt = [r for r in rts if any(str(rt.get("gateway_id", "")).startswith(("igw-", UNK)) or rt.get("gateway_id") for rt in (v(r).get("route") or []) if isinstance(rt, dict))]
if of("aws_nat_gateway") and not nat_rt: probs.append("no route table sends 0.0.0.0/0 to the NAT gateway")
if not igw_rt: probs.append("no route table sends 0.0.0.0/0 to an internet gateway")
if any(v(s).get("map_public_ip_on_launch") is True for s in subnets if "private" in name(s)): probs.append("a private subnet gives instances public IPs")
out(1, not probs, f"VPC with {len(subnets)} subnets in {len(azs)} AZs, internet and NAT routing", probs)

# 2 security groups: only 80/443 open to the world; nothing else from 0.0.0.0/0
probs = []
def ingress_rules():
    for sg in of("aws_security_group"):
        for rule in v(sg).get("ingress") or []:
            if isinstance(rule, dict): yield name(sg), rule
    for r in of("aws_vpc_security_group_ingress_rule"):
        yield name(r), {"from_port": v(r).get("from_port"), "to_port": v(r).get("to_port"), "cidr_blocks": [v(r).get("cidr_ipv4")], "ipv6_cidr_blocks": [v(r).get("cidr_ipv6")]}
    for r in of("aws_security_group_rule"):
        if v(r).get("type") == "ingress": yield name(r), v(r)
for where, rule in ingress_rules():
    world = "0.0.0.0/0" in (rule.get("cidr_blocks") or []) or "::/0" in (rule.get("ipv6_cidr_blocks") or [])
    ports = (rule.get("from_port"), rule.get("to_port"))
    if world and ports not in ((80, 80), (443, 443)):
        probs.append(f"{where}: ports {ports[0]}-{ports[1]} open to the internet")
if not of("aws_security_group"): probs.append("no security groups")
out(2, not probs, "Only HTTP/HTTPS is open to the internet; other access is between security groups", probs)

# 3 compute: ASG with at least 2 instances over 2 subnets, behind a load balancer, IMDSv2
probs = []
asgs = of("aws_autoscaling_group")
if not asgs: probs.append("no auto scaling group")
for a in asgs:
    if (v(a).get("min_size") or 0) < 2: probs.append(f"{name(a)}: min_size below 2")
    z = v(a).get("vpc_zone_identifier")
    if z != UNK and len(z or []) < 2: probs.append(f"{name(a)}: fewer than 2 subnets")
    if not (v(a).get("target_group_arns") or of("aws_autoscaling_attachment")): probs.append(f"{name(a)}: not attached to a load balancer target group")
    if v(a).get("health_check_type") != "ELB": probs.append(f"{name(a)}: health_check_type is not ELB")
if not of("aws_lb"): probs.append("no load balancer")
for lt in of("aws_launch_template"):
    mo = (v(lt).get("metadata_options") or [{}])
    mo = mo[0] if isinstance(mo, list) and mo else (mo if isinstance(mo, dict) else {})
    if mo.get("http_tokens") != "required": probs.append(f"{name(lt)}: IMDSv2 not required (metadata_options.http_tokens)")
out(3, not probs, "An auto scaling group of at least 2 instances behind a load balancer, IMDSv2 only", probs)

# 4 identity: no IAM users with access keys, no Allow * on *, instances use a role
probs = []
for k in of("aws_iam_access_key"): probs.append(f"{name(k)}: long-lived access key")
def statements(doc):
    if not isinstance(doc, str) or doc == UNK: return []
    try: d = json.loads(doc)
    except Exception: return []
    st = d.get("Statement", [])
    return st if isinstance(st, list) else [st]
for t, f in (("aws_iam_policy", "policy"), ("aws_iam_role_policy", "policy"), ("aws_iam_user_policy", "policy"), ("aws_iam_group_policy", "policy")):
    for p in of(t):
        for s in statements(v(p).get(f)):
            acts = s.get("Action", []); acts = [acts] if isinstance(acts, str) else acts
            resr = s.get("Resource", []); resr = [resr] if isinstance(resr, str) else resr
            if s.get("Effect") == "Allow" and any(a in ("*", "*:*") for a in acts) and "*" in resr:
                probs.append(f"{name(p)}: allows every action on every resource")
for a in of("aws_iam_role_policy_attachment") + of("aws_iam_user_policy_attachment"):
    if str(v(a).get("policy_arn", "")).endswith(":policy/AdministratorAccess"): probs.append(f"{name(a)}: attaches AdministratorAccess")
if asgs and not of("aws_iam_instance_profile"): probs.append("instances have no instance profile (role)")
out(4, not probs, "No access keys, no admin wildcards, instances get credentials from a role", probs)

# 5 S3: public access blocked, versioning, encryption
probs = []
buckets = of("aws_s3_bucket")
if not buckets: probs.append("no S3 bucket")
def for_bucket(t):
    return [r for r in of(t)]
pab = for_bucket("aws_s3_bucket_public_access_block")
if buckets and not pab: probs.append("no aws_s3_bucket_public_access_block")
for p in pab:
    if not all(v(p).get(k) is True for k in ("block_public_acls", "block_public_policy", "ignore_public_acls", "restrict_public_buckets")):
        probs.append(f"{name(p)}: not all four public access settings are true")
ver = for_bucket("aws_s3_bucket_versioning")
if buckets and not any((v(x).get("versioning_configuration") or [{}])[0].get("status") == "Enabled" for x in ver):
    probs.append("versioning is not enabled")
if buckets and not for_bucket("aws_s3_bucket_server_side_encryption_configuration"): probs.append("no explicit bucket encryption configuration")
if len(pab) < len(buckets): probs.append(f"{len(buckets)} bucket(s) but {len(pab)} public access block(s)")
out(5, not probs, f"{len(buckets)} bucket(s): public access blocked, versioned, encrypted", probs)

# 6 database: encrypted, private, backups, protected, no password in code
probs = []
dbs = of("aws_db_instance") + of("aws_rds_cluster")
if not dbs: probs.append("no RDS database")
for d in dbs:
    x = v(d)
    if x.get("storage_encrypted") is not True: probs.append(f"{name(d)}: storage not encrypted")
    if x.get("publicly_accessible") is True: probs.append(f"{name(d)}: publicly accessible")
    if (x.get("backup_retention_period") or 0) < 7: probs.append(f"{name(d)}: backups kept less than 7 days")
    if x.get("deletion_protection") is not True: probs.append(f"{name(d)}: no deletion protection")
    if x.get("manage_master_user_password") is not True and x.get("password") not in (None, UNK, ""):
        probs.append(f"{name(d)}: master password set in Terraform (use manage_master_user_password)")
out(6, not probs, "The database is encrypted, private, backed up, protected, and its password is not in code", probs)

# 7 tags: every taggable resource carries project, environment and owner
probs = []
need = ("project", "environment", "owner")
for r in res:
    x = v(r)
    if "tags_all" in x or "tags" in x:
        tags = x.get("tags_all") if isinstance(x.get("tags_all"), dict) else (x.get("tags") or {})
        if tags == UNK: continue
        miss = [k for k in need if k not in (tags or {})]
        if miss: probs.append(f"{name(r)}: no {', '.join(miss)} tag")
out(7, not probs, "Every taggable resource has project, environment and owner tags", probs)

# 8 cost: a budget with an alert
probs = []
bud = of("aws_budgets_budget")
if not bud: probs.append("no aws_budgets_budget")
for b in bud:
    if not v(b).get("notification"): probs.append(f"{name(b)}: no notification")
out(8, not probs, f"{len(bud)} budget(s) with alerts", probs)
PY

while IFS='|' read -r n verdict text probs; do
  [ -n "$n" ] || continue
  if [ "$verdict" = PASS ]; then pass "$n" "$text"; else fail "$n" "$text" "${probs:-see above}"; fi
done <"$WORK/results.txt"

# 9. judged by you
skip 9 "You worked through a role with short-lived credentials, restored a deleted object from a version, and estimated the monthly cost" "judge it yourself"

summary d11
