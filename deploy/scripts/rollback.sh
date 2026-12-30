#!/usr/bin/env bash
set -euo pipefail
environment="${1:?environment required}"
case "$environment" in dev|test|prod) ;; *) exit 2;; esac
frontend="${2:?previous frontend digest required}"; backend="${3:?previous backend digest required}"
for image in "$frontend" "$backend"; do [[ "$image" =~ ^[a-zA-Z0-9./:_-]+@sha256:[a-f0-9]{64}$ ]] || { echo "Invalid image digest" >&2; exit 2; }; done
kubectl -n "gather-$environment" set image deployment/backend "backend=$backend"
kubectl -n "gather-$environment" set image deployment/frontend "frontend=$frontend"
kubectl -n "gather-$environment" rollout status deployment/backend --timeout=180s
kubectl -n "gather-$environment" rollout status deployment/frontend --timeout=180s
