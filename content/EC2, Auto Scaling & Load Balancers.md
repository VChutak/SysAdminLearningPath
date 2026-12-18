---
title: "EC2, Auto Scaling & Load Balancers"
parent: "[[D11 - A Cloud Provider (AWS)]]"
order: 3
status: sub-node
difficulty: medium
aliases:
  - "EC2"
  - "Auto Scaling groups"
  - "Application Load Balancer"
  - "Launch templates"
  - "Graviton"
tags: [devops, aws, ec2, autoscaling, load-balancing]
category: DevOps Roadmap
verified: 2026-12-17
---

# EC2, Auto Scaling & Load Balancers

**Parent:** [[D11 - A Cloud Provider (AWS)]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> EC2 gives you virtual machines, the closest thing in AWS to the servers of the Linux track. Run them as cattle, not pets: a launch template describes an instance, an Auto Scaling group keeps the right number running across availability zones and replaces broken ones, and a load balancer spreads traffic over whatever is healthy. This note builds that stack with Terraform, on Graviton (arm64) instances with an IAM role and IMDSv2, terminates an instance to watch it replaced, and explains how to reach instances without SSH.

> [!abstract] What you will be able to do after this note
> - Choose an instance family, size, architecture and purchase option
> - Write a launch template with an AMI, instance profile, user data and IMDSv2
> - Run an Auto Scaling group over several AZs with ELB health checks, scaling policies and instance refresh
> - Put an Application Load Balancer with a target group in front of it
> - Connect to instances with Session Manager instead of SSH

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **AWS Solutions Architect Associate** | Design resilient, high-performing and cost-optimized architectures: EC2, Auto Scaling, ELB |
> | **AWS CloudOps Engineer Associate** | Reliability and business continuity, deployment: Auto Scaling, load balancers, Systems Manager |

---

## 0. Set Up a Practice Area

The Terraform project from [[VPC Networking on AWS]], with `compute.tf` added, applied against moto.

> [!note] Lab detail
> moto records instances but runs nothing: no operating system boots, user data does not execute, and health checks always report healthy. It also placed both instances in the same AZ and reported `HttpTokens: optional` although the launch template requires IMDSv2. Treat the API outputs below as the shape of the real answers, not as proof of AWS behaviour.

---

## 1. Choosing an Instance

> [!model] Mental model: the template says how, the group says how many, the load balancer says which
> A **launch template** describes one instance: image, type, role, user data. An **Auto Scaling group** keeps the right number of them running across Availability Zones, replacing any that fail health checks. A **load balancer** sends traffic only to the healthy ones in its target group. Together they mean no single instance matters: any one can be replaced without anyone noticing.

```flow
title: The three pieces of a scalable service
launch template | AMI, type, role, user data, IMDSv2
-> used by
Auto Scaling group | desired count across AZs
-> registers instances in
target group | health checks
->
Application Load Balancer | traffic to healthy targets only
```

Instance types are named `family` + `generation` + `attributes` + `.size`:

```text
t4g.small     t = burstable, 4 = generation, g = Graviton (arm64), small = 2 vCPU, 2 GiB
m7i.large     m = general purpose, 7th gen, i = Intel
c8g.xlarge    c = compute optimised, Graviton
r7a.2xlarge   r = memory optimised, a = AMD
g6.xlarge     g = GPU
```

| Family | For |
| :--- | :--- |
| t (burstable) | Small, mostly idle services; earns CPU credits when idle, spends them in bursts |
| m (general) | Most application servers |
| c (compute) | CPU-bound work: builds, encoding |
| r, x (memory) | Caches, in-memory databases |
| g, p, inf, trn (accelerated) | GPU and AI inference or training |

**Graviton** (AWS's arm64 CPUs, the `g` suffix) usually gives better price-performance than comparable x86 instances. Most Linux software and container images run unchanged, if the image is built for arm64 (multi-arch builds in [[Building & Releasing from CI]]).

Purchase options:

| Option | Price | Use for |
| :--- | :--- | :--- |
| On-Demand | List price, per second | Unpredictable or short-lived load |
| Savings Plans / Reserved Instances | Up to roughly 70% less for a 1- or 3-year commitment | The steady base load |
| Spot | Up to roughly 90% less; AWS can reclaim it with a two-minute warning | Stateless, interruptible work: CI runners, batch, part of an ASG |

---

## 2. Launch Template

A launch template describes one instance; the Auto Scaling group creates instances from it.

```hcl
data "aws_ami" "al2023_arm" {
  most_recent = true
  owners      = ["amazon"]
  filter {
    name   = "name"
    values = ["al2023-ami-*-arm64"]
  }
}

resource "aws_launch_template" "app" {
  name_prefix            = "shop-app-"
  image_id               = data.aws_ami.al2023_arm.id
  instance_type          = "t4g.small"        # Graviton (arm64)
  vpc_security_group_ids = [aws_security_group.app.id]
  iam_instance_profile { name = aws_iam_instance_profile.app.name }
  metadata_options {
    http_tokens = "required"                  # IMDSv2 only
  }
  user_data = base64encode(<<-EOF
    #!/bin/bash
    dnf install -y python3
    echo "shop api placeholder" > /srv/index.html
    cd /srv && nohup python3 -m http.server 8080 &
  EOF
  )
}
```

- **AMI**: the disk image. Look it up by a filter (or the SSM public parameter `/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-arm64`) instead of hard-coding an ID, because IDs differ per region and change with every release. For production, bake your own AMI with Packer ([[Image Building with Packer]]) so instances start ready instead of installing at boot.
- **User data** runs once at first boot through cloud-init ([[cloud-init & Images]]). Its output is in `/var/log/cloud-init-output.log` on the instance.
- **Instance profile**: the IAM role the instance's software gets credentials from. Never put access keys on an instance.
- **IMDSv2** (`http_tokens = "required"`): the instance metadata service, which hands out those role credentials, then requires a session token obtained with a PUT request. This blocks the classic attack where a server-side request forgery bug makes the app fetch `http://169.254.169.254/...` and leak its credentials.

**Practice:**

- [ ] Write a launch template with an AMI lookup, an instance profile, user data and IMDSv2 required

---

## 3. Auto Scaling Group

```hcl
resource "aws_autoscaling_group" "app" {
  name                = "shop-app-${var.environment}"
  min_size            = 2
  max_size            = 6
  desired_capacity    = 2
  vpc_zone_identifier = aws_subnet.private[*].id        # private subnets in two AZs
  target_group_arns   = [aws_lb_target_group.app.arn]
  health_check_type   = "ELB"                            # replace instances the load balancer marks unhealthy
  launch_template {
    id      = aws_launch_template.app.id
    version = "$Latest"
  }
  instance_refresh {
    strategy = "Rolling"
    preferences { min_healthy_percentage = 50 }
  }
}

resource "aws_autoscaling_policy" "cpu" {
  name                   = "cpu-target-50"
  autoscaling_group_name = aws_autoscaling_group.app.name
  policy_type            = "TargetTrackingScaling"
  target_tracking_configuration {
    predefined_metric_specification { predefined_metric_type = "ASGAverageCPUUtilization" }
    target_value = 50
  }
}
```

The group keeps `desired_capacity` instances running. When one dies, it starts another:

```text
$ aws autoscaling describe-auto-scaling-groups --auto-scaling-group-names shop-app-staging \
    --query "AutoScalingGroups[0].Instances[].[InstanceId,AvailabilityZone,LifecycleState,HealthStatus]" --output table
|  i-3841a72935c3962ea |  eu-central-1b  |  InService |  Healthy |
|  i-a47204e3636bd7e87 |  eu-central-1b  |  InService |  Healthy |

$ aws ec2 describe-instances --instance-ids i-3841a72935c3962ea \
    --query "Reservations[0].Instances[0].[InstanceType,Architecture,PrivateIpAddress,PublicIpAddress]" --output text
t4g.small	arm64	10.20.11.4	None

$ aws ec2 terminate-instances --instance-ids i-3841a72935c3962ea
shutting-down

$ aws autoscaling describe-auto-scaling-groups ... (again)
|  i-a47204e3636bd7e87 |  eu-central-1b  |  InService |  Healthy |
|  i-642da51ac9e503192 |  eu-central-1b  |  InService |  Healthy |
```

`i-3841...` was replaced by `i-642d...`. The instance had a private address and no public IP: it sits in a private subnet and is reached only through the load balancer. On AWS the group spreads instances across the AZs of its subnets; moto put both in one.

Key ideas:

- **`health_check_type = "ELB"`**: by default the group only replaces instances that EC2 reports as failed (hardware, stopped). With ELB health checks it also replaces instances whose application stopped answering.
- **Target tracking** adds instances when average CPU stays above 50% and removes them when it falls, like the Kubernetes HPA ([[Resources, Probes & Autoscaling]]). Scaling on request count per target is often a better signal for web services.
- **Instance refresh** replaces instances in batches after the launch template changes, keeping at least 50% healthy: the rolling update of the VM world.
- **Lifecycle hooks** pause an instance on launch or termination so a script can finish (register, drain, upload logs).

**Practice:**

- [ ] Create an ASG over two private subnets with ELB health checks and a target tracking policy
- [ ] Terminate an instance and watch the group replace it
- [ ] Put an ALB in the public subnets with a target group and health check

---

## 4. Load Balancers

| Type | Layer | Use for |
| :--- | :--- | :--- |
| **Application Load Balancer (ALB)** | HTTP/HTTPS (7) | Web apps and APIs: host and path routing, TLS termination, redirects, WAF, authentication |
| **Network Load Balancer (NLB)** | TCP/UDP/TLS (4) | Non-HTTP protocols, static IPs, very high throughput, PrivateLink services |
| Gateway Load Balancer | 3 | Inserting firewall appliances |

```hcl
resource "aws_lb" "app" {
  name               = "shop-${var.environment}"
  load_balancer_type = "application"
  security_groups    = [aws_security_group.alb.id]
  subnets            = aws_subnet.public[*].id       # public subnets in two AZs
}

resource "aws_lb_target_group" "app" {
  name     = "shop-app-${var.environment}"
  port     = 8080
  protocol = "HTTP"
  vpc_id   = aws_vpc.main.id
  health_check {
    path                = "/"
    healthy_threshold   = 2
    unhealthy_threshold = 3
    interval            = 15
  }
}
```

```text
$ aws elbv2 describe-load-balancers --names shop-staging --query "LoadBalancers[0].[DNSName,Type,State.Code]" --output text
shop-staging-1.eu-central-1.elb.amazonaws.com	application	active
```

Point your domain at the load balancer's DNS name (a Route 53 alias record), never at its IPs, which change. A complete setup adds a listener on 443 with a certificate from ACM (free, renewed automatically) and a listener on 80 that redirects to HTTPS. The same concepts as in [[Load Balancing, Health Checks & CDNs]]: health checks, draining (the deregistration delay), and spreading across zones.

> [!warning] Not run in the lab
> Listeners, ACM certificates and real health checks were not tested: moto does not run the instances or terminate TLS.

**Practice:**

- [ ] Read three instance type names and say what each letter means

---

## 5. Reaching Instances Without SSH

**Systems Manager Session Manager** opens a shell through the SSM agent (preinstalled on Amazon Linux and Ubuntu AMIs), which connects out over HTTPS. Requirements: the instance role has the `AmazonSSMManagedInstanceCore` policy (attached in the lab's `compute.tf`), and the private subnet can reach the SSM endpoints (NAT or interface endpoints).

```bash
aws ssm start-session --target i-0abc123def4567890
```

No inbound port, no SSH keys to rotate, access controlled by IAM, and sessions can be logged to S3 or CloudWatch. **EC2 Instance Connect** is the alternative when you need real SSH: it pushes a short-lived public key for one connection. Systems Manager also runs commands across a fleet (Run Command) and patches it (Patch Manager, see [[Patch Management]]).

> [!warning] Not run in the lab
> Session Manager needs a running SSM agent; it could not be tested against the emulator.

**Practice:**

- [ ] Explain how you would reach an instance with no public IP and no SSH

---

## 6. EC2, Containers or Functions?

| | EC2 + ASG | Containers (ECS, EKS) | Lambda |
| :--- | :--- | :--- | :--- |
| You manage | OS, patching, AMIs | Images; nodes too unless Fargate | Code only |
| Scales in | Minutes | Seconds (pods), minutes (nodes) | Milliseconds |
| Good for | Legacy apps, special OS needs, long-running stateful software | Most services | Event handlers, glue, spiky low-volume APIs |

Many teams run new services on containers and keep EC2 for what does not fit ([[AWS Managed Services, Cost & Shared Responsibility]]).

---

## 7. What You Will Stumble Upon at Work

- **Instances that keep getting replaced**: ELB health checks fail because the health check path or port is wrong, or the app starts slower than the health check grace period.
- **A t-instance that is slow in the afternoon**: it ran out of CPU credits. Look at `CPUCreditBalance`, or use unlimited mode or an m-instance.
- **Hard-coded AMI IDs** that do not exist in the other region.
- **Pet instances**: one hand-configured server with years of changes and no way to rebuild it. Capture it in an AMI and user data, then put it in an ASG of one.
- **SSH keys shared by the whole team** in a wiki. Move to Session Manager.
- **Spot interruptions** that kill long jobs; use them only for work that can restart.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] What kind of instance is this, and how would you reach it?
> ```text
> t4g.small	arm64	10.20.11.4	None
> ```
> A small burstable Graviton instance (arm64) with only a private address in `10.20.11.0/24`, a private subnet, and no public IP. Users reach it through the load balancer; you reach it with Session Manager.

> [!output] What happened between the two listings?
> ```text
> |  i-3841a72935c3962ea |  eu-central-1b  |  InService |  Healthy |
> |  i-a47204e3636bd7e87 |  eu-central-1b  |  InService |  Healthy |
> $ aws ec2 terminate-instances --instance-ids i-3841a72935c3962ea
> |  i-a47204e3636bd7e87 |  eu-central-1b  |  InService |  Healthy |
> |  i-642da51ac9e503192 |  eu-central-1b  |  InService |  Healthy |
> ```
> One instance was terminated, and the Auto Scaling group launched `i-642d...` to get back to its desired capacity of 2. Both instances in one AZ would be a problem on AWS (an AZ outage takes both); here it is an emulator artefact, AWS balances across the group's subnets.

---

## Self-Check Questions

> [!question]- 1. What does IMDSv2 protect against?
> Server-side request forgery: a bug that makes the application request a URL of the attacker's choice could fetch the role's credentials from the metadata service. IMDSv2 requires a token obtained with a PUT request, which such bugs usually cannot send.

> [!question]- 2. Why set `health_check_type = "ELB"` on an Auto Scaling group?
> So the group replaces instances that the load balancer finds unhealthy (the application stopped answering), not only instances that EC2 itself reports as failed.

> [!question]- 3. When would you use Spot instances?
> For stateless, interruptible work such as CI runners, batch jobs, or a share of a web ASG, since AWS can reclaim them with a two-minute warning.

> [!question]- 4. Why point DNS at the load balancer's name and not its IP addresses?
> The load balancer's IPs change as it scales and moves; the name always resolves to the current ones. In Route 53, use an alias record.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Instances with state | `aws ec2 describe-instances --query 'Reservations[].Instances[].[InstanceId,State.Name,InstanceType,PrivateIpAddress]'` |
| ASG members | `aws autoscaling describe-auto-scaling-groups --auto-scaling-group-names NAME` |
| Change capacity | `aws autoscaling set-desired-capacity --auto-scaling-group-name NAME --desired-capacity N` |
| Roll out a new template | `aws autoscaling start-instance-refresh --auto-scaling-group-name NAME` |
| Target health | `aws elbv2 describe-target-health --target-group-arn ARN` |
| Shell without SSH | `aws ssm start-session --target INSTANCE_ID` |
| Latest Amazon Linux AMI | `aws ssm get-parameter --name /aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-arm64` |

---

## Connections

- **Parent:** [[D11 - A Cloud Provider (AWS)]]
- **Before this:** [[VPC Networking on AWS]]
- **Next:** [[AWS Storage & Databases]]
- **Related:** [[Virtualization: KVM & libvirt]], [[cloud-init & Images]], [[Image Building with Packer]], [[Load Balancing, Health Checks & CDNs]], [[Resources, Probes & Autoscaling]]
