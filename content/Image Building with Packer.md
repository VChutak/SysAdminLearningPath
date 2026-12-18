---
title: "Image Building with Packer"
parent: "[[D07 - Infrastructure as Code]]"
order: 5
status: sub-node
difficulty: medium
aliases:
  - "Packer"
  - "Golden images"
  - "Immutable infrastructure"
tags: [devops, iac, packer, images, immutable]
category: DevOps Roadmap
verified: 2026-12-15
---

# Image Building with Packer

**Parent:** [[D07 - Infrastructure as Code]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> Terraform creates servers; something has to decide what is on them. You can configure each server after it boots, or bake a tested image once and start every server from it. Packer builds those images from code: VM images for clouds and KVM, and container images. This note builds a hardened nginx image with Packer's Docker builder, watches a broken build fail safely, and shows where Packer stops and [[cloud-init & Images]] takes over.

> [!abstract] What you will be able to do after this note
> - Explain baking versus configuring at boot, and why immutable images make rollbacks simple
> - Read a Packer template: `packer`, `source`, `build`, provisioners, post-processors
> - Run `packer init`, `fmt`, `validate` and `build`, with variables for the version
> - Test inside the build so a broken image is never produced
> - Hand the image ID to Terraform and leave per-server settings to cloud-init

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **HashiCorp Terraform Associate (004)** | Not on the exam; Packer is the companion tool most Terraform jobs expect |
> | **LFCS / Linux+** | Building and customising system images |

---

## 0. Set Up a Practice Area

Packer is a single binary from releases.hashicorp.com (the lab used 1.16.3). The Docker builder is a plugin; `packer init` downloads it from GitHub. You need Docker running.

```bash
mkdir -p ~/packer-lab/files && cd ~/packer-lab
echo '<h1>baked by packer</h1>' > files/index.html
```

---

## 1. Bake or Configure?

> [!model] Mental model: bake on a temporary machine, keep only the snapshot
> Packer starts a temporary VM from a base image, runs your provisioners on it (scripts, Ansible), runs your tests, and if everything passes, snapshots it into a new image and deletes the VM. A failed step means no image at all, so nothing broken can ever be deployed. Terraform then starts servers from that image, and cloud-init adds the few per-server details.

```flow
title: packer build
base image | e.g. AlmaLinux cloud image
-> temporary VM
provision and test | scripts, Ansible, checks
-> all passed
snapshot | new image ID
->
VM deleted | Terraform uses the image ID
```

| | Configure at boot (Ansible, cloud-init scripts) | Bake an image (Packer) |
| :--- | :--- | :--- |
| Start-up time | Minutes (installs packages on every boot) | Seconds |
| Same result every time? | Depends on mirrors and package versions that day | Yes, the image is fixed |
| Rollback | Re-run old config and hope | Start the previous image |
| Change | Edit config, push to running servers | Build a new image, replace servers |

Most teams mix both: bake everything that is the same on every server (packages, hardening, the app), and use cloud-init at boot only for what differs (hostname, keys, which environment). Servers built this way are never patched in place; they are replaced. That is **immutable infrastructure**, the same idea as container images in [[D05 - Containers in Depth]].

**Practice:**

- [ ] Break the config on purpose and see that no image is created

---

## 2. The Template

`web.pkr.hcl`:

```hcl
packer {
  required_plugins {
    docker = {
      source  = "github.com/hashicorp/docker"
      version = "~> 1.1"
    }
  }
}

variable "version" {
  type    = string
  default = "dev"
}

source "docker" "nginx" {
  image  = "mirror.gcr.io/library/nginx:1.27-alpine"
  commit = true
  changes = [
    "EXPOSE 80",
    "LABEL org.opencontainers.image.version=${var.version}",
    "CMD [\"nginx\", \"-g\", \"daemon off;\"]",
  ]
}

build {
  name    = "web"
  sources = ["source.docker.nginx"]

  provisioner "file" {
    source      = "files/index.html"
    destination = "/usr/share/nginx/html/index.html"
  }

  provisioner "shell" {
    inline = [
      "echo 'server_tokens off;' > /etc/nginx/conf.d/hardening.conf",
      "nginx -t",                                              # test the config
      "nginx && wget -qO- http://127.0.0.1/ && nginx -s stop", # test it serves
    ]
  }

  post-processor "docker-tag" {
    repository = "shop/web"
    tags       = [var.version]
  }
}
```

| Block | Role |
| :--- | :--- |
| `packer { required_plugins }` | Which builder plugins and versions, like `required_providers` |
| `source` | Where to start: a base image and a builder (`docker`, `amazon-ebs`, `azure-arm`, `googlecompute`, `qemu`) |
| `build` | Which sources to build and what to do to them |
| `provisioner` | Steps run inside the temporary machine: `file`, `shell`, `ansible` |
| `post-processor` | Steps after the image exists: tag, push, write a manifest |

For a cloud image, only the `source` changes; for example `amazon-ebs` with a `source_ami_filter` that picks the newest Ubuntu image from Canonical's account.

**Practice:**

- [ ] Build the nginx image with a version variable and check the label and the `Server` header
- [ ] Add a `manifest` post-processor and read the file it writes

---

## 3. Build It

```bash
packer init .
packer fmt .
packer validate .
packer build -var version=1.0.0 .
```

The interesting lines of the real build:

```text
==> web.docker.nginx: Pulling Docker image: mirror.gcr.io/library/nginx:1.27-alpine
==> web.docker.nginx: Starting docker container...
==> web.docker.nginx: Uploading files/index.html => /usr/share/nginx/html/index.html
==> web.docker.nginx: Provisioning with shell script: /tmp/packer-shell3331528910
==> web.docker.nginx: nginx: configuration file /etc/nginx/nginx.conf test is successful
==> web.docker.nginx: <h1>baked by packer</h1>
==> web.docker.nginx: Committing the container
==> web.docker.nginx: Image ID: sha256:0351244b9288143c4c74d0d38dfc513e36f02cd1abd87411021594c212f0ba7a
==> web.docker.nginx (docker-tag): Repository: shop/web:1.0.0
Build 'web.docker.nginx' finished after 2 seconds 254 milliseconds.
```

Packer started a temporary container, ran the provisioners, committed the result, threw the container away and tagged the image. Checking the result:

```bash
docker run -d --rm -p 8099:80 shop/web:1.0.0
curl -sI http://127.0.0.1:8099 | grep Server
```

```text
Server: nginx
```

No version number in the header: the hardening from the build is in the image.

---

## 4. A Broken Build Produces Nothing

A typo in the hardening line (`server_tokens of;`):

```text
==> web.docker.nginx: nginx: [emerg] invalid value "of" in /etc/nginx/conf.d/hardening.conf:1
==> web.docker.nginx: nginx: configuration file /etc/nginx/nginx.conf test failed
Build 'web.docker.nginx' errored after 1 second 437 milliseconds: Script exited with non-zero exit status: 1

==> Builds finished but no artifacts were created.
```

This is why the tests sit inside the build: a bad image never exists, so no server can start from it. Use `packer build -on-error=ask` (or `abort`) locally to keep the temporary machine for debugging.

---

## 5. From Image to Server

```text
Packer (CI, nightly or on change) ──> image shop-web-1.4.0 ──> Terraform: image = "shop-web-1.4.0" ──> cloud-init: hostname, keys, environment
```

In Terraform, look the image up instead of copying IDs around:

```hcl
data "aws_ami" "web" {
  most_recent = true
  owners      = ["self"]
  filter {
    name   = "name"
    values = ["shop-web-*"]
  }
}

resource "aws_launch_template" "web" {
  image_id  = data.aws_ami.web.id
  user_data = base64encode(templatefile("cloud-init.yaml", { env = "prod" }))
}
```

> [!warning] Not run in the lab
> The AWS lookup and the cloud-init user data were not run (no cloud account). The cloud-init file format itself is covered in [[cloud-init & Images]].

A new image then rolls out by replacing servers (a rolling update of an auto-scaling group, or `create_before_destroy`), and rolls back by pointing at the previous image name.

**Practice:**

- [ ] Sketch which settings of one of your servers belong in the image and which in cloud-init

---

## 6. What You Will Stumble Upon at Work

- **Images nobody rebuilt for a year**, full of old packages. Rebuild on a schedule (weekly) as well as on change, and scan the result.
- **Secrets baked into images** (an API key in a config file). Images get shared and copied; pass secrets at boot from a secrets manager instead.
- **Hundreds of old images** costing storage. Keep the last few per line, and delete the rest automatically.
- **Builds that work only on one person's laptop** because the base image floats (`latest`). Pin the base image, or filter by name and owner and record the ID in a manifest (`post-processor "manifest"`).
- **Long Ansible runs at every boot.** Move them into the Packer build with the `ansible` provisioner.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] The build failed. Is there a broken `shop/web` image to clean up?
> ```text
> ==> web.docker.nginx: nginx: [emerg] invalid value "of" in /etc/nginx/conf.d/hardening.conf:1
> Build 'web.docker.nginx' errored after 1 second 437 milliseconds: Script exited with non-zero exit status: 1
>
> ==> Builds finished but no artifacts were created.
> ```
> No. The shell provisioner's `nginx -t` failed, Packer stopped before committing, removed the temporary container and created no artifact. The typo is on line 1 of the file the build wrote: `of` instead of `off`.

> [!output] What did Packer do between these lines, and what happens to the container?
> ```text
> ==> web.docker.nginx: Uploading files/index.html => /usr/share/nginx/html/index.html
> ==> web.docker.nginx: Provisioning with shell script: /tmp/packer-shell3331528910
> ==> web.docker.nginx: Committing the container
> ==> web.docker.nginx: Image ID: sha256:0351244b9288...
> ==> web.docker.nginx (docker-tag): Repository: shop/web:1.0.0
> ```
> It copied the page in (file provisioner), ran the inline commands as a script (shell provisioner), then committed the container's filesystem to a new image and tagged it `shop/web:1.0.0` (post-processor). The temporary container is killed afterwards; only the image remains.

---

## Self-Check Questions

> [!question]- 1. What does "immutable infrastructure" mean in practice?
> Servers are not changed after they start. To change something, build a new image and replace the servers; to roll back, start the previous image.

> [!question]- 2. What belongs in the image and what in cloud-init?
> The image holds what is the same everywhere (packages, hardening, the application). Cloud-init sets what differs per server or environment (hostname, SSH keys, environment name), and secrets come from a secrets manager at boot.

> [!question]- 3. Why run `nginx -t` inside the Packer build?
> So a broken configuration fails the build and no image is produced, instead of being discovered when servers start.

> [!question]- 4. How does Terraform find the newest image without hard-coded IDs?
> A data source such as `aws_ami` with `most_recent = true`, the owner, and a name filter.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Install plugins | `packer init .` |
| Format, check | `packer fmt .`, `packer validate .` |
| Build with a variable | `packer build -var version=1.0.0 .` |
| Keep the machine on failure | `packer build -on-error=ask .` |
| Only one source | `packer build -only='web.docker.nginx' .` |
| Inspect a template | `packer inspect .` |

---

## Connections

- **Parent:** [[D07 - Infrastructure as Code]]
- **Before this:** [[Testing & Scanning Infrastructure Code]], [[cloud-init & Images]]
- **Related:** [[Terraform Fundamentals]], [[Building & Releasing from CI]], [[Virtualization: KVM & libvirt]]
- **Where this leads:** [[D08 - Config Management at Scale]] (Ansible inside and after images)
