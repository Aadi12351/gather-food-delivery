#!/usr/bin/env bash
# Bootstrap only, run by the human cluster administrator. Never enable shell tracing.
set -euo pipefail
set +x
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
umask 077
mkdir -p deploy/secrets
read -r -p "Docker Hub username: " registry_user
read -r -s -p "Docker Hub pull-only access token: " registry_token
printf '\n'
temporary="$(mktemp -d)"
trap 'unset registry_token; rm -rf -- "$temporary"' EXIT
printf '%s' "$registry_token" | docker --config "$temporary" login --username "$registry_user" --password-stdin >/dev/null
for environment in dev test prod; do
 namespace="gather-$environment"
 if ! kubectl -n "$namespace" get secret gather-secrets >/dev/null 2>&1; then
  password="$(openssl rand -hex 24)"
  admin="$(openssl rand -hex 32)"
  file="deploy/secrets/$namespace.env"
  printf 'POSTGRES_PASSWORD=%s\nDATABASE_URL=postgresql://gather:%s@postgres:5432/gather\nADMIN_TOKEN=%s\n' "$password" "$password" "$admin" > "$file"
  kubectl -n "$namespace" create secret generic gather-secrets --from-env-file="$file"
  unset password admin
 else
  echo "$namespace already has database credentials; preserving them."
 fi
 kubectl -n "$namespace" create secret generic dockerhub-pull --type=kubernetes.io/dockerconfigjson --from-file=".dockerconfigjson=$temporary/config.json" --dry-run=client -o yaml | kubectl apply -f -
done
echo "Bootstrap complete. Protect deploy/secrets and never commit or screenshot its contents."
