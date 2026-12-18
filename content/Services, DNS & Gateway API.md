---
title: "Services, DNS & Gateway API"
parent: "[[D09 - Kubernetes]]"
order: 2
status: sub-node
difficulty: hard
aliases:
  - "Kubernetes Services"
  - "Gateway API"
  - "HTTPRoute"
  - "NetworkPolicy"
  - "CoreDNS"
tags: [devops, kubernetes, networking, dns, gateway-api]
category: DevOps Roadmap
verified: 2026-12-15
---

# Services, DNS & Gateway API

**Parent:** [[D09 - Kubernetes]] | **Track:** [[DevOps Roadmap]]

> [!info] Sub-Node
> Pods come and go with new IP addresses. Services give them one stable name and address, cluster DNS makes that name resolvable, and the Gateway API brings traffic in from outside, by host name, path or header, with weighted canaries. This note runs all three on the lab cluster with Envoy Gateway, and shows two things that look right and do not work: a NetworkPolicy on a network plugin that cannot enforce it, and a NodePort that only answers on one node.

> [!abstract] What you will be able to do after this note
> - Choose between ClusterIP, NodePort, LoadBalancer and headless Services
> - Follow a request from a Service name through DNS and EndpointSlices to a pod
> - Route external traffic with a Gateway and HTTPRoutes, including header matches and weighted splits
> - Read Gateway and HTTPRoute status conditions
> - Write NetworkPolicies, and know that they need a network plugin that enforces them

> [!tip] Certification mapping
> | Exam | Where this note fits |
> | :--- | :--- |
> | **CKA** | Services and networking: Services, CoreDNS, Gateway API, Ingress, NetworkPolicies |
> | **CKAD** | Services and networking |
> | **KCNA** | Container orchestration: networking |

---

## 0. Set Up a Practice Area

The cluster and the `api` Deployment (three pods, `app=api`, port 8080) from [[Kubernetes Architecture & Workloads]]. For the Gateway section the lab installed Gateway API v1.7.0 CRDs and Envoy Gateway v1.10.1 with Helm.

---

## 1. Services

> [!model] Mental model: a stable name in front of pods that come and go
> Pods are replaced all the time and get new IPs. A **Service** gives a set of pods one stable name and virtual IP: cluster DNS answers the name with that IP, and the node's proxy rules translate it to the address of a ready pod, taken from EndpointSlices that follow the label selector. A Gateway does the same for traffic from outside, routing by host, path or header to Services.

```flow
title: From a name to a pod
web.shop.svc.cluster.local | the app connects by name
-> CoreDNS
ClusterIP 10.96.40.12 | virtual: no interface has it
-> kube-proxy rules
EndpointSlice | ready pods that match the selector
-> DNAT
pod 10.244.1.7:8080 | one of the ready pods
```

```yaml
apiVersion: v1
kind: Service
metadata:
  name: api
  namespace: shop
spec:
  selector:
    app: api            # pods with this label receive traffic
  ports:
    - name: http
      port: 80          # the Service's port
      targetPort: 8080  # the container's port
---
apiVersion: v1
kind: Service
metadata:
  name: api-nodeport
  namespace: shop
spec:
  type: NodePort
  selector:
    app: api
  ports:
    - port: 80
      targetPort: 8080
      nodePort: 30080   # open on every node (30000-32767)
```

```bash
kubectl -n shop get svc
kubectl -n shop get endpointslices -l kubernetes.io/service-name=api
```

```text
NAME           TYPE        CLUSTER-IP      EXTERNAL-IP   PORT(S)        AGE
api            ClusterIP   10.96.223.112   <none>        80/TCP         0s
api-nodeport   NodePort    10.96.140.106   <none>        80:30080/TCP   0s
NAME        ADDRESSTYPE   PORTS   ENDPOINTS                          AGE
api-6n9cs   IPv4          8080    10.244.1.4,10.244.2.4,10.244.1.5   0s
```

The EndpointSlice is the list of ready pod IPs behind the Service; kube-proxy programs every node to spread connections to the ClusterIP across them. An empty endpoint list is the most common reason a Service "does not work" (see [[Debugging Kubernetes Workloads]]).

| Type | Reachable from | Use |
| :--- | :--- | :--- |
| `ClusterIP` (default) | Inside the cluster | Service to service |
| `NodePort` | Every node's IP on a high port | Labs, or behind your own load balancer |
| `LoadBalancer` | A cloud load balancer's address | Exposing one Service on a cloud |
| Headless (`clusterIP: None`) | DNS returns pod IPs directly | StatefulSets, client-side balancing |
| `ExternalName` | DNS alias to an outside name | Pointing at an external database |

**Practice:**

- [ ] Create ClusterIP and NodePort Services and read the EndpointSlice

---

## 2. Cluster DNS

From a throwaway pod:

```bash
kubectl -n shop run t --rm -i --restart=Never --image=busybox:1.37 -- sh -c \
  'cat /etc/resolv.conf; nslookup api.shop.svc.cluster.local; for i in 1 2 3 4; do wget -qO- http://api; done'
```

```text
search shop.svc.cluster.local svc.cluster.local cluster.local
nameserver 10.96.0.10
options ndots:5

Name:	api.shop.svc.cluster.local
Address: 10.96.223.112

hello from api-548b6c654b-vvrl9 version 1.1.0 api-key missing
hello from api-548b6c654b-gmvj6 version 1.1.0 api-key missing
hello from api-548b6c654b-mwrll version 1.1.0 api-key missing
hello from api-548b6c654b-vvrl9 version 1.1.0 api-key missing
```

The name is `<service>.<namespace>.svc.cluster.local`. Inside the same namespace `api` is enough, thanks to the search list; from another namespace use `api.shop`. The answer is the ClusterIP, and successive requests land on different pods.

`ndots:5` means any name with fewer than five dots is first tried with each search suffix. A call to `api.example.com` from a pod therefore causes several failed lookups before the real one. For heavy external traffic, write names with a trailing dot (`api.example.com.`) or lower `ndots` in the pod's `dnsConfig`. Details of resolvers in [[DNS & Name Resolution]].

**Practice:**

- [ ] Resolve a Service from another namespace and read `/etc/resolv.conf`

---

## 3. Getting Traffic In: Gateway API

The Gateway API replaces Ingress. It splits responsibilities into three resources:

| Resource | Owned by | Says |
| :--- | :--- | :--- |
| `GatewayClass` | Platform team | Which controller implements gateways (Envoy Gateway, NGINX Gateway Fabric, Istio, Cilium, cloud load balancers) |
| `Gateway` | Platform or cluster operator | Listen on port 80 for `*.shop.example`, accept routes from these namespaces |
| `HTTPRoute` | Application team | Send `api.shop.example` to Service `api` |

```yaml
apiVersion: gateway.networking.k8s.io/v1
kind: GatewayClass
metadata:
  name: eg
spec:
  controllerName: gateway.envoyproxy.io/gatewayclass-controller
---
apiVersion: gateway.networking.k8s.io/v1
kind: Gateway
metadata:
  name: web
  namespace: shop
spec:
  gatewayClassName: eg
  listeners:
    - name: http
      protocol: HTTP
      port: 80
      hostname: "*.shop.example"
      allowedRoutes:
        namespaces:
          from: Same
---
apiVersion: gateway.networking.k8s.io/v1
kind: HTTPRoute
metadata:
  name: api
  namespace: shop
spec:
  parentRefs:
    - name: web
  hostnames:
    - api.shop.example
  rules:
    - matches:
        - path:
            type: PathPrefix
            value: /
      backendRefs:
        - name: api
          port: 80
```

```bash
kubectl get gatewayclass
kubectl -n shop get gateway,httproute
```

```text
NAME   CONTROLLER                                      ACCEPTED   AGE
eg     gateway.envoyproxy.io/gatewayclass-controller   True       29s
NAME                                    CLASS   ADDRESS      PROGRAMMED   AGE
gateway.gateway.networking.k8s.io/web   eg      172.22.0.4   True         29s

NAME                                      HOSTNAMES              AGE
httproute.gateway.networking.k8s.io/api   ["api.shop.example"]   29s
```

`PROGRAMMED True` means the controller has configured a proxy: Envoy Gateway created an Envoy Deployment and a Service for this Gateway. On a cloud, that Service is a `LoadBalancer` with a public address; in kind the lab made it a `NodePort` (port 30372).

> [!note] Setting up Envoy Gateway in the lab
> The CRDs came from the gateway-api repository (`config/crd/standard/`), the controller from Envoy Gateway's Helm chart. Its images were pulled through a Docker Hub mirror and loaded into kind, and an `EnvoyProxy` resource referenced from the GatewayClass set the proxy image and `type: NodePort`. On a normal cluster: `helm install eg oci://docker.io/envoyproxy/gateway-helm --version v1.10.1 -n envoy-gateway-system --create-namespace`.

### Routing by host, header and weight

```bash
curl -H 'Host: api.shop.example' http://172.22.0.4:30372/          # hello from api-548b6c654b-vvrl9 version 1.1.0 ...
curl -o /dev/null -w '%{http_code}\n' -H 'Host: other.shop.example' http://172.22.0.4:30372/   # 404
```

A host name with no route gets 404 from the gateway. Now a canary: requests with `x-canary: yes` go to the new version, and 10% of everyone else too:

```yaml
  rules:
    - matches:
        - headers:
            - name: x-canary
              value: "yes"
      backendRefs:
        - name: api-next
          port: 80
    - backendRefs:
        - name: api
          port: 80
          weight: 90
        - name: api-next
          port: 80
          weight: 10
```

```text
== 100 requests
     10 version 1.0.0
     90 version 1.1.0
== with x-canary: yes
hello from api-next-6b648dcb8b-p6mng version 1.0.0 api-key missing
```

Testers send the header; real users get 10%; move the weights to promote or back out. Tools in [[D10 - GitOps and Deployment Strategies]] automate exactly this.

### Status is where the errors are

A typo in a backend name does not make `kubectl apply` fail. The route's status says so:

```bash
kubectl -n shop get httproute api -o jsonpath='{range .status.parents[0].conditions[*]}{.type}={.status} {.reason}: {.message}{"\n"}{end}'
```

```text
Accepted=True Accepted: Route is accepted
ResolvedRefs=False BackendNotFound: Failed to process route rule 0 backendRef 0: service shop/api-nxt not found.
```

Requests to that backend got HTTP 500. Always check `Accepted` and `ResolvedRefs` after changing routes (`kubectl describe httproute api` shows the same).

### Ingress

Existing clusters are full of Ingress objects (`networking.k8s.io/v1`), and controllers still support them. The popular community ingress-nginx controller has been retired; new work should use the Gateway API, and migration tools such as `ingress2gateway` convert Ingress manifests.

**Practice:**

- [ ] Install a Gateway controller, create a Gateway and an HTTPRoute, and check their status
- [ ] Split traffic 90/10 and route a test header to the new version

---

## 4. The NodePort That Answered on One Node

The gateway's Service answered on `172.22.0.4` but timed out on `172.22.0.2`:

```text
externalTrafficPolicy=Local
== via 172.22.0.2 (no envoy pod)
rc=28
== via 172.22.0.4 (envoy pod here)
hello from api-548b6c654b-vvrl9 version 1.1.0 api-key missing
```

With `externalTrafficPolicy: Local`, a node only forwards external traffic to pods on itself. That keeps the client's source IP (useful for logs and allow-lists) and avoids an extra hop, but nodes without a proxy pod drop the traffic. Cloud load balancers use health checks to send traffic only to nodes that have a pod; with a plain NodePort, you must know which nodes those are. The default, `Cluster`, answers on every node but rewrites the source address.

---

## 5. NetworkPolicy

By default every pod can reach every pod. NetworkPolicies are allow-lists: once any policy selects a pod for ingress, only the traffic it allows gets in.

```yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: default-deny-ingress
  namespace: shop
spec:
  podSelector: {}          # every pod in the namespace
  policyTypes: [Ingress]
---
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: api-from-frontend
  namespace: shop
spec:
  podSelector:
    matchLabels:
      app: api
  policyTypes: [Ingress]
  ingress:
    - from:
        - podSelector:
            matchLabels:
              role: frontend
      ports:
        - port: 8080
```

In the lab, a pod **without** `role=frontend` could still reach the API:

```text
networkpolicy.networking.k8s.io/default-deny-ingress created
networkpolicy.networking.k8s.io/api-from-frontend created
== without label
hello from api-548b6c654b-vvrl9 version 1.1.0 api-key missing
```

The API server stores policies; the network plugin (CNI) enforces them. The kind network plugin's logs showed why:

```text
"Starting controller" name="kube-network-policies"
"syncing nftables rules" logger="nftables-sync" error=<
	conn.Receive: netlink receive: no such file or directory
```

The lab kernel lacked the nftables support the plugin needs, so nothing was enforced, and nothing in `kubectl` said so. On a working setup (Calico, Cilium, or kind on a normal kernel) the first request times out and the second succeeds. Lesson: **test every policy with a request that must fail**. Remember DNS: a default-deny **egress** policy also blocks lookups to CoreDNS unless you allow UDP and TCP port 53.

> [!warning] Not enforced in the lab
> The policies above are correct but were not enforced on the lab host, for the reason shown. The blocked and allowed results were not observed.

**Practice:**

- [ ] Write a default-deny policy and prove it blocks with a request that must fail

---

## 6. What You Will Stumble Upon at Work

- **Services with no endpoints** because the selector does not match the pod labels, or the pods are not ready.
- **Cross-namespace calls failing** because someone used `api` instead of `api.shop`.
- **Slow external calls from pods** caused by `ndots:5` search lookups.
- **Routes accepted but not working** (`ResolvedRefs=False`). Read status conditions.
- **NetworkPolicies that do nothing** on a plugin that does not support them, or that block DNS when egress is denied.
- **Lost client IPs** behind `externalTrafficPolicy: Cluster`.

---

## Read the Output

Real output from the lab. Work out what it means, then open the explanation. These also appear in Flashcards under *Read the output*.

> [!output] The route was applied without errors. Why do requests get HTTP 500?
> ```text
> Accepted=True Accepted: Route is accepted
> ResolvedRefs=False BackendNotFound: Failed to process route rule 0 backendRef 0: service shop/api-nxt not found.
> ```
> The gateway accepted the route, but a backend name is wrong (`api-nxt` instead of `api-next`), so there is nowhere to send that traffic. Fix the `backendRefs` name; check route status after every change.

> [!output] Same Service, same port. Why does one node answer and the other time out?
> ```text
> externalTrafficPolicy=Local
> == via 172.22.0.2 (no envoy pod)
> rc=28
> == via 172.22.0.4 (envoy pod here)
> hello from api-548b6c654b-vvrl9 version 1.1.0 api-key missing
> ```
> With `externalTrafficPolicy: Local`, nodes only forward to pods running on themselves. Only `172.22.0.4` runs the Envoy pod. Send traffic to that node, let a load balancer with health checks choose nodes, or use `Cluster` if you do not need the client IP.

> [!output] A default-deny policy is in place. Why did this unlabelled pod get an answer?
> ```text
> networkpolicy.networking.k8s.io/default-deny-ingress created
> == without label
> hello from api-548b6c654b-vvrl9 version 1.1.0 api-key missing
> ```
> The network plugin is not enforcing policies. Here its logs showed nftables errors. The API stores NetworkPolicies whether or not anything enforces them, so prove every policy with a request that must fail.

> [!output] Which address will `wget http://api` connect to, and why does `api` alone work?
> ```text
> search shop.svc.cluster.local svc.cluster.local cluster.local
> nameserver 10.96.0.10
> Name:	api.shop.svc.cluster.local
> Address: 10.96.223.112
> ```
> The ClusterIP `10.96.223.112`. The pod is in namespace `shop`, so the search list expands `api` to `api.shop.svc.cluster.local`, which CoreDNS (`10.96.0.10`) resolves to the Service's virtual IP.

---

## Self-Check Questions

> [!question]- 1. What fills a Service's EndpointSlice?
> The IPs of pods that match the Service selector and are ready. Pods failing their readiness probe are left out.

> [!question]- 2. What is the difference between `port`, `targetPort` and `nodePort`?
> `port` is where the Service listens on its ClusterIP, `targetPort` is the container port traffic is sent to, and `nodePort` is the port opened on every node for NodePort and LoadBalancer Services.

> [!question]- 3. Why does the Gateway API split GatewayClass, Gateway and HTTPRoute?
> So the platform team controls infrastructure and listeners, while application teams manage their own routes without being able to change the shared gateway.

> [!question]- 4. You add a default-deny egress policy and every app breaks. What did you forget?
> DNS. Pods can no longer reach CoreDNS; allow UDP and TCP 53 to the `kube-system` DNS pods.

---

## Quick Cheat Sheet

| Task | Command |
| :--- | :--- |
| Services and endpoints | `kubectl get svc,endpointslices -n shop` |
| Expose a Deployment | `kubectl expose deploy api --port=80 --target-port=8080` |
| DNS test pod | `kubectl run t --rm -it --image=busybox:1.37 -- nslookup api.shop` |
| Reach a Service locally | `kubectl -n shop port-forward svc/api 8080:80` |
| Gateways and routes | `kubectl get gatewayclass,gateway,httproute -A` |
| Route status | `kubectl describe httproute api` |
| Policies | `kubectl get networkpolicy -n shop` |

---

## Connections

- **Parent:** [[D09 - Kubernetes]]
- **Before this:** [[Kubernetes Architecture & Workloads]], [[DNS & Name Resolution]]
- **Next:** [[Config, Storage & Pod Security]]
- **Related:** [[Load Balancing, Health Checks & CDNs]], [[Firewall & Packet Filtering]], [[VPN & Overlay Networking]]
- **Where this leads:** [[D10 - GitOps and Deployment Strategies]]
