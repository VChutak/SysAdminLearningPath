# title: Fix a Kubernetes Deployment manifest
# machine: ubuntu
setup() {
  mkdir -p /root/k8s
  cat > /root/k8s/web.yaml <<'Y'
apiVersion: apps/v1
kind: Deployment
metadata:
  name: shop-web
spec:
  replicas: "3"
  selector:
    matchLabels:
      app: shop
  template:
    metadata:
      labels:
        app: shop-web
    spec:
      containers:
        - name: web
          image: nginx:latest
          ports:
            - port: 80
Y
  echo "The manifest is /root/k8s/web.yaml. The API server rejects it; fix it."
}
check() {
  local y=/root/k8s/web.yaml
  # shellcheck disable=SC2329  # called through t below
  py() { python3 -c "import yaml,sys; d=yaml.safe_load(open('$y')); c=d['spec']['template']['spec']['containers'][0]; sys.exit(0 if ($1) else 1)"; }
  t "the file is valid YAML with one Deployment" py "d['kind']=='Deployment'"
  t "replicas is the number 3, not a string" py "d['spec']['replicas']==3 and type(d['spec']['replicas'])==int"
  t "the selector matches the pod template's labels" py "d['spec']['selector']['matchLabels'].items() <= d['spec']['template']['metadata']['labels'].items()"
  t "the image is pinned to a version, not :latest" py "':' in c['image'] and not c['image'].endswith(':latest')"
  t "the port is declared as containerPort: 80" py "c['ports'][0]['containerPort']==80"
  t "the container has a memory limit" py "'memory' in c.get('resources',{}).get('limits',{})"
}
