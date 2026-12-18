---
title: "VPC Networking on AWS"
parent: "[[D11 - A Cloud Provider (AWS)]]"
order: 2
status: sub-node
difficulty: hard
aliases:
  - "AWS VPC"
  - "VPC"
  - "Security groups"
  - "NAT gateway"
  - "Route tables"
tags: [devops, aws, networking, vpc]
category: DevOps Roadmap
verified: 2026-12-17
---

# VPC Networking on AWS

**Parent:** [[D11 - A Cloud Provider (AWS)]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> A VPC is your own private network in a region: you choose the address range, cut it into subnets, and decide with route tables and security groups what can reach what. It is the same subnetting, routing and firewalling as in the Linux networking notes, done through an API. This note builds a standard two-tier VPC with Terraform (public subnets for the load balancer, private subnets for the app and database), reads back its routes and security groups, and finds a rule that should not be there.

> [!abstract] What you will be able to do after this note
> - Plan a VPC address range and subnets across availability zones
> - Explain what makes a subnet public or private: its route table
> - Choose between an internet gateway, a NAT gateway and VPC endpoints for outbound traffic
> - Chain security groups so that each tier accepts traffic only from the tier in front of it
> - Know when to use network ACLs, peering, Transit Gateway and PrivateLink

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **AWS Solutions Architect Associate** | Design secure and resilient architectures: VPC design, subnets, security groups, NAT, endpoints |
> | **AWS CloudOps Engineer Associate** | Networking and content delivery: VPC configuration and troubleshooting |

---

## 0. Set Up a Practice Area

The moto emulator from [[AWS Accounts, IAM & Organizations]] and Terraform with the AWS provider 6.x. The lab project is one folder:

```text
shop-aws/
├── providers.tf     # provider, region, default tags
├── variables.tf
├── network.tf       # this note
├── compute.tf       # [[EC2, Auto Scaling & Load Balancers]]
├── storage.tf       # [[AWS Storage & Databases]]
├── cost.tf          # [[AWS Managed Services, Cost & Shared Responsibility]]
└── outputs.tf
```

```bash
terraform init && terraform plan -out tfplan && terraform apply tfplan
```

> [!note] Lab detail
> In moto, VPCs, subnets and route tables exist only as API records: no packets flow, so reachability could not be tested. The structure, the API responses and the Terraform code are the same as on AWS.

---

## 1. Plan the Addresses

A VPC gets one or more IPv4 CIDR blocks between /16 and /28, from the private ranges (see [[Subnetting]]). Choose a range that does not overlap with your offices, VPNs or other VPCs, or you cannot connect them later. The lab uses `10.20.0.0/16` and cuts /24 subnets with `cidrsubnet`:

| Subnet | CIDR | AZ | Holds |
| :--- | :--- | :--- | :--- |
| public-eu-central-1a | 10.20.0.0/24 | eu-central-1a | Load balancer, NAT gateway |
| public-eu-central-1b | 10.20.1.0/24 | eu-central-1b | Load balancer |
| private-eu-central-1a | 10.20.10.0/24 | eu-central-1a | App instances, database |
| private-eu-central-1b | 10.20.11.0/24 | eu-central-1b | App instances, database standby |

A subnet lives in exactly one **availability zone** (one or more data centres with separate power and network). Spreading every tier over at least two AZs is what makes it survive a data-centre failure. AWS reserves 5 addresses in every subnet (network, router, DNS, future use, broadcast), so a /24 has 251 usable.

```hcl
resource "aws_subnet" "private" {
  count             = length(var.azs)
  vpc_id            = aws_vpc.main.id
  availability_zone = var.azs[count.index]
  cidr_block        = cidrsubnet(var.vpc_cidr, 8, count.index + 10)  # 10.20.10.0/24, 10.20.11.0/24
  tags              = { Name = "private-${var.azs[count.index]}", tier = "private" }
}
```

```text
$ aws ec2 describe-subnets --filters Name=vpc-id,Values=vpc-017e82b7e203cf824 \
    --query 'Subnets[].[Tags[?Key==`Name`]|[0].Value,CidrBlock,AvailabilityZone,MapPublicIpOnLaunch]' --output table
+-----------------------+-----------------+-----------------+--------+
|  private-eu-central-1a|  10.20.10.0/24  |  eu-central-1a  |  False |
|  public-eu-central-1a |  10.20.0.0/24   |  eu-central-1a  |  False |
|  private-eu-central-1b|  10.20.11.0/24  |  eu-central-1b  |  False |
|  public-eu-central-1b |  10.20.1.0/24   |  eu-central-1b  |  False |
+-----------------------+-----------------+-----------------+--------+
```

IPv6 is worth enabling for new VPCs: AWS charges for every public IPv4 address, and IPv6 addresses are free.

**Practice:**

- [ ] Plan a /16 with two public and two private /24s over two AZs, avoiding your home and VPN ranges

---

## 2. Public and Private Is a Route

> [!model] Mental model: a subnet is public because of where its default route points
> Every subnet in a VPC can reach the others through the local route. What differs is the answer to "where do packets for the rest of the internet go?": a **public** subnet's route table sends `0.0.0.0/0` to an internet gateway (and its instances need public IPs); a **private** subnet sends it to a NAT gateway, which lets instances call out but lets nothing call in.

```layers
title: One VPC, two kinds of subnet, decided by their route tables
internet
internet gateway | attached to the VPC ;; NAT gateway | sits in a public subnet, outbound only
public subnet | route table: 0.0.0.0/0 to the internet gateway ;; private subnet | route table: 0.0.0.0/0 to the NAT gateway
VPC 10.0.0.0/16 | local route: every subnet reaches every other
```

Nothing in a subnet's settings makes it public. Its **route table** does:

```hcl
resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.main.id
  }
}

resource "aws_route_table" "private" {
  vpc_id = aws_vpc.main.id
  route {
    cidr_block     = "0.0.0.0/0"
    nat_gateway_id = aws_nat_gateway.main.id
  }
}
```

```text
$ aws ec2 describe-route-tables --filters Name=vpc-id,Values=vpc-017e82b7e203cf824 \
    --query 'RouteTables[].{name:Tags[?Key==`Name`]|[0].Value,routes:Routes[].[DestinationCidrBlock,GatewayId||NatGatewayId]}'
[
    { "name": null,      "routes": [ ["10.20.0.0/16", "local"]] },
    { "name": "public",  "routes": [ ["10.20.0.0/16", "local"], ["0.0.0.0/0", "igw-3d67aad09546330ba"]] },
    { "name": "private", "routes": [ ["10.20.0.0/16", "local"], ["0.0.0.0/0", "nat-75c36411a9d6a9293"]] }
]
```

(Output reformatted to one line per table.) Three tables:

- The unnamed one is the VPC's **main route table**, used by any subnet without an explicit association. It only knows `local` (the VPC itself). Leave it like that, so a new subnet that someone forgets to associate is private, not public.
- **public**: default route to the **internet gateway**. Instances here can be reached from the internet if they have a public IP and their security group allows it.
- **private**: default route to the **NAT gateway**, which sits in a public subnet. Instances can open connections out (updates, external APIs) but nothing from the internet can open a connection in.

The `local` route is always there and cannot be removed: every subnet in a VPC can route to every other. Separation between subnets comes from security groups and network ACLs, not from routing.

**Practice:**

- [ ] Build it with Terraform: VPC, subnets, internet gateway, NAT gateway, two route tables
- [ ] Read the route tables back and explain which subnets are public
- [ ] Find every security group open to `0.0.0.0/0` on a port other than 80 and 443

---

## 3. Outbound Traffic and Its Cost

| Option | For | Cost and limits |
| :--- | :--- | :--- |
| **Internet gateway** | Public subnets, both directions | Free itself; data out to the internet is billed |
| **NAT gateway** | Private subnets, outbound only | Hourly charge per gateway plus a charge per GB processed; one per AZ for resilience |
| **Gateway VPC endpoint** | S3 and DynamoDB from private subnets | Free; traffic never leaves AWS's network |
| **Interface VPC endpoint** (PrivateLink) | Most other AWS services (ECR, Secrets Manager, STS, SSM) | Hourly per AZ plus per GB; private DNS makes the normal hostnames resolve to it |

The lab uses one NAT gateway to save money; production uses one per AZ so that losing an AZ does not cut the other AZ's outbound access. NAT data charges are a classic surprise on the bill: pulling container images or copying to S3 through NAT costs per GB. A gateway endpoint for S3 is free and should exist in every VPC with private subnets.

**Practice:**

- [ ] Add a gateway endpoint for S3 and explain what it saves

---

## 4. Security Groups

A security group is a stateful firewall attached to network interfaces (instances, load balancers, databases). It has only allow rules; replies to allowed traffic are allowed automatically. The best rules reference other security groups instead of addresses:

```hcl
resource "aws_security_group" "app" {
  name   = "shop-app"
  vpc_id = aws_vpc.main.id
  ingress {
    description     = "App port from the load balancer only"
    from_port       = 8080
    to_port         = 8080
    protocol        = "tcp"
    security_groups = [aws_security_group.alb.id]
  }
  egress {
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}
```

```text
$ aws ec2 describe-security-groups --filters Name=vpc-id,Values=vpc-017e82b7e203cf824 \
    --query 'SecurityGroups[].[GroupName,GroupId,IpPermissions[0].FromPort,IpPermissions[0].IpRanges[0].CidrIp,IpPermissions[0].UserIdGroupPairs[0].GroupId]' --output table
+----------+------------------------+-------+------------+------------------------+
|  default |  sg-84232532f749cb094  |  None |  None      |  None                  |
|  shop-alb|  sg-1887dfd7de4907771  |  443  |  0.0.0.0/0 |  None                  |
|  shop-app|  sg-407096954c08a3134  |  8080 |  None      |  sg-1887dfd7de4907771  |
|  shop-db |  sg-aa87c0a2971bca20a  |  5432 |  None      |  sg-407096954c08a3134  |
+----------+------------------------+-------+------------+------------------------+
```

The chain: internet to `shop-alb` on 443; `shop-alb` to `shop-app` on 8080; `shop-app` to `shop-db` on 5432. A new app instance is allowed to reach the database because it is in `shop-app`, not because of its IP address, so scaling needs no rule changes. Nothing else can reach the database, even from inside the VPC.

No SSH rule anywhere: instances are reached through **Systems Manager Session Manager**, which needs only outbound HTTPS from the instance and an IAM permission, and logs every session (see [[EC2, Auto Scaling & Load Balancers]]).

### Finding a rule that should not be there

Someone "temporarily" opened SSH for debugging:

```text
$ aws ec2 describe-security-groups --filters Name=ip-permission.cidr,Values=0.0.0.0/0 Name=ip-permission.from-port,Values=22 \
    --query "SecurityGroups[].[GroupId,GroupName]" --output text
sg-40b4b65ebd8d48edb	temp-debug
```

On a real account, AWS Config rules and Security Hub report such groups automatically; in Terraform, checks such as the capstone script (and Checkov or Trivy, see [[Testing & Scanning Infrastructure Code]]) catch them before apply.

**Practice:**

- [ ] Chain security groups load balancer to app to database, with no CIDR rules except 443 from the internet

---

## 5. Network ACLs

A network ACL is a stateless filter on a whole subnet, with numbered allow and deny rules evaluated in order. Because it is stateless, a rule allowing inbound 443 also needs an outbound rule for the ephemeral reply ports (1024-65535). The default NACL allows everything, and most VPCs leave it that way and rely on security groups. Use NACLs for coarse subnet-wide denies (block an address range, keep a data subnet from reaching the internet at all).

| | Security group | Network ACL |
| :--- | :--- | :--- |
| Applies to | Network interfaces | Subnets |
| State | Stateful | Stateless |
| Rules | Allow only | Allow and deny, in order |
| References | Other security groups | CIDR blocks only |

---

## 6. Connecting VPCs and Networks

| Need | Use |
| :--- | :--- |
| Two VPCs talk privately | VPC peering (not transitive: A-B and B-C does not give A-C) |
| Many VPCs and accounts, plus on-premises | Transit Gateway (a regional router hub) |
| Expose one service to other VPCs or customers without peering | PrivateLink (endpoint service behind a Network Load Balancer) |
| Office or data centre | Site-to-Site VPN (IPsec, see [[VPN & Overlay Networking]]) or Direct Connect (dedicated line) |
| Name resolution between VPCs and on-premises | Route 53 private hosted zones and Resolver endpoints |

**VPC Flow Logs** record accepted and rejected connections per interface. They are the tcpdump-level view when "it cannot connect" and the security groups look right.

> [!warning] Not run in the lab
> Peering, Transit Gateway, VPN, endpoints and Flow Logs were not tested; moto does not carry traffic.

---

## 7. What You Will Stumble Upon at Work

- **Overlapping CIDRs** between VPCs that now need to be connected. Keep an address plan (IPAM) from the start.
- **A subnet that is "private" but has a route to the internet gateway** because it was associated with the wrong route table.
- **Instances in private subnets that cannot reach the internet**: no NAT, NAT in the wrong subnet, or the NAT's own subnet has no route to the internet gateway.
- **"Connection timed out" vs "connection refused"**: a timeout usually means a security group, NACL or route dropped it; refused means it arrived and nothing listened ([[Network Troubleshooting]]).
- **NAT gateway data charges** larger than the instances.
- **Security groups referencing CIDRs of other VPCs** instead of prefix lists or security group references.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] Which subnets are public, and how do private instances reach the internet?
> ```text
> { "name": null,      "routes": [ ["10.20.0.0/16", "local"]] },
> { "name": "public",  "routes": [ ["10.20.0.0/16", "local"], ["0.0.0.0/0", "igw-3d67aad09546330ba"]] },
> { "name": "private", "routes": [ ["10.20.0.0/16", "local"], ["0.0.0.0/0", "nat-75c36411a9d6a9293"]] }
> ```
> Subnets associated with the `public` table are public: their default route goes to the internet gateway. Private subnets send outbound traffic to the NAT gateway, which allows connections out but none in. The unnamed main table has no default route, so unassociated subnets stay private.

> [!output] Can a new app instance reach the database? Can the load balancer?
> ```text
> |  shop-alb|  sg-1887dfd7de4907771  |  443  |  0.0.0.0/0 |  None                  |
> |  shop-app|  sg-407096954c08a3134  |  8080 |  None      |  sg-1887dfd7de4907771  |
> |  shop-db |  sg-aa87c0a2971bca20a  |  5432 |  None      |  sg-407096954c08a3134  |
> ```
> A new app instance can, as soon as it is in `shop-app`: the database allows 5432 from that group. The load balancer cannot: `shop-db` only references `shop-app`. Rules reference groups, so scaling needs no changes.

> [!output] What does this result mean, and what do you do?
> ```text
> $ aws ec2 describe-security-groups --filters Name=ip-permission.cidr,Values=0.0.0.0/0 Name=ip-permission.from-port,Values=22 ...
> sg-40b4b65ebd8d48edb	temp-debug
> ```
> Security group `temp-debug` allows SSH from the whole internet. Find what uses it (`describe-network-interfaces --filters Name=group-id,Values=...`), remove the rule or the group, and use Session Manager instead of SSH.

---

## Self-Check Questions

> [!question]- 1. What makes a subnet public?
> Its route table has a default route to an internet gateway. Instances also need a public IP and a security group that allows the traffic to be reachable.

> [!question]- 2. Why reference security groups in rules instead of IP ranges?
> Membership follows the instance: any instance in the app group is allowed, whatever its address, so scaling and replacement need no rule changes, and nothing else in the same range is allowed by accident.

> [!question]- 3. Why does production use one NAT gateway per availability zone?
> A NAT gateway lives in one AZ. If that AZ fails, private subnets in other AZs that route through it lose outbound access.

> [!question]- 4. How is a network ACL different from a security group?
> It applies to a whole subnet, is stateless (replies need their own rules), and has ordered allow and deny rules with CIDRs only.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| VPCs, subnets | `aws ec2 describe-vpcs`, `aws ec2 describe-subnets --filters Name=vpc-id,Values=VPC` |
| Routes | `aws ec2 describe-route-tables --filters Name=vpc-id,Values=VPC` |
| Security groups and rules | `aws ec2 describe-security-groups --group-ids SG`, `aws ec2 describe-security-group-rules` |
| What uses a group | `aws ec2 describe-network-interfaces --filters Name=group-id,Values=SG` |
| Open to the world on a port | `aws ec2 describe-security-groups --filters Name=ip-permission.cidr,Values=0.0.0.0/0 Name=ip-permission.from-port,Values=PORT` |
| Subnet math in Terraform | `cidrsubnet("10.20.0.0/16", 8, 10)` gives `10.20.10.0/24` |

---

## Connections

- **Parent:** [[D11 - A Cloud Provider (AWS)]]
- **Before this:** [[AWS Accounts, IAM & Organizations]]
- **Next:** [[EC2, Auto Scaling & Load Balancers]]
- **Related:** [[Subnetting]], [[IP Routing]], [[Firewall & Packet Filtering]], [[VPN & Overlay Networking]], [[Terraform Fundamentals]]
