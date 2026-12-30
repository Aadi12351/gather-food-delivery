#!/usr/bin/env bash
set -euo pipefail
environment="${1:?Usage: deploy.sh dev|test|prod frontend@sha256:digest backend@sha256:digest}"
frontend="${2:?frontend image digest required}"
backend="${3:?backend image digest required}"
case "$environment" in dev|test|prod) ;; *) echo "Unknown environment" >&2; exit 2;; esac
for image in "$frontend" "$backend"; do
  [[ "$image" =~ ^[a-zA-Z0-9./:_-]+@sha256:[a-f0-9]{64}$ ]] || { echo "Use an immutable repository@sha256 image reference" >&2; exit 2; }
done
namespace="gather-$environment"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$root"
mkdir -p reports
kubectl apply -k "deploy/k8s/foundation/overlays/$environment"
kubectl -n "$namespace" rollout status statefulset/postgres --timeout=240s
job="gather-migrate-${backend##*:}"
job="${job:0:28}"
kubectl -n "$namespace" delete job "$job" --ignore-not-found
kubectl -n "$namespace" apply -f - <<EOF
apiVersion: batch/v1
kind: Job
metadata:
  name: $job
spec:
  backoffLimit: 1
  activeDeadlineSeconds: 180
  ttlSecondsAfterFinished: 3600
  template:
    metadata:
      labels: {app.kubernetes.io/name: gather-backend}
    spec:
      restartPolicy: Never
      serviceAccountName: gather-runtime
      securityContext: {runAsNonRoot: true, runAsUser: 1000, runAsGroup: 1000, seccompProfile: {type: RuntimeDefault}}
      containers:
      - name: migrate
        image: $backend
        command: [sh, -c, 'node backend/migrate.js && node backend/seed.js']
        envFrom:
        - configMapRef: {name: gather-config}
        env:
        - name: DATABASE_URL
          valueFrom: {secretKeyRef: {name: gather-secrets, key: DATABASE_URL}}
        resources:
          requests: {cpu: 50m, memory: 96Mi}
          limits: {cpu: 500m, memory: 256Mi}
        securityContext: {allowPrivilegeEscalation: false, readOnlyRootFilesystem: true, capabilities: {drop: [ALL]}}
EOF
if ! kubectl -n "$namespace" wait --for=condition=complete "job/$job" --timeout=200s; then
  kubectl -n "$namespace" logs "job/$job" --all-containers || true
  echo "Migration failed; application images were not promoted." >&2
  exit 1
fi
kubectl -n "$namespace" logs "job/$job" > "reports/$environment-migration.log"
old_frontend="$(kubectl -n "$namespace" get deployment frontend -o jsonpath='{.spec.template.spec.containers[0].image}' 2>/dev/null || true)"
old_backend="$(kubectl -n "$namespace" get deployment backend -o jsonpath='{.spec.template.spec.containers[0].image}' 2>/dev/null || true)"
printf 'FRONTEND_IMAGE=%s\nBACKEND_IMAGE=%s\n' "$old_frontend" "$old_backend" > "reports/$environment-previous.env"
temporary="$(mktemp -d)"
trap 'rm -rf -- "$temporary"' EXIT
cp -R deploy/k8s "$temporary/k8s"
cat >> "$temporary/k8s/app/overlays/$environment/kustomization.yaml" <<EOF
images:
- name: gather-frontend
  newName: ${frontend%@*}
  digest: ${frontend#*@}
- name: gather-backend
  newName: ${backend%@*}
  digest: ${backend#*@}
EOF
kubectl apply -k "$temporary/k8s/app/overlays/$environment"
if ! { kubectl -n "$namespace" rollout status deployment/backend --timeout=180s && kubectl -n "$namespace" rollout status deployment/frontend --timeout=180s; }; then
  if [[ -n "$old_frontend" && -n "$old_backend" ]]; then
    echo "Rolling application images back; database schema is NOT reverted." >&2
    bash deploy/scripts/rollback.sh "$environment" "$old_frontend" "$old_backend"
  fi
  exit 1
fi
printf 'FRONTEND_IMAGE=%s\nBACKEND_IMAGE=%s\n' "$frontend" "$backend" > "reports/$environment-release.env"
kubectl -n "$namespace" exec deployment/backend -- env API_URL=http://frontend:8080 SMOKE_CREATE_ORDER=true node scripts/smoke.js
