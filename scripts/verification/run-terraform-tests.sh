#!/usr/bin/env bash
# R02-M: runs fmt, validate, and native plan-only tests for every Terraform
# module and environment/bootstrap root. Needs only the terraform CLI;
# tests use mock providers, so no AWS credentials are required.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../infra/terraform" && pwd)"
export PATH="$HOME/.local/bin:$PATH"

fail=0

check_root() {
  local dir="$1"
  echo "=== ${dir#$ROOT/} ==="
  (cd "$dir" && terraform fmt -check . >/dev/null) || { echo "fmt FAILED in $dir"; fail=1; }
  (cd "$dir" && terraform init -backend=false -input=false >/dev/null) || { echo "init FAILED in $dir"; fail=1; return; }
  (cd "$dir" && terraform validate) || { echo "validate FAILED in $dir"; fail=1; return; }
  if ls "$dir"/tests/*.tftest.hcl >/dev/null 2>&1; then
    (cd "$dir" && terraform test) || { echo "test FAILED in $dir"; fail=1; }
  fi
}

for m in "$ROOT"/modules/*/; do check_root "$m"; done
for e in staging production; do
  check_root "$ROOT/envs/$e"
  check_root "$ROOT/bootstrap/$e"
done

if [ "$fail" -ne 0 ]; then echo "TERRAFORM CHECKS FAILED"; exit 1; fi
echo "ALL TERRAFORM CHECKS PASSED"
