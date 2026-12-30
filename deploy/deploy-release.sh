#!/usr/bin/env bash
# Deploy TrendScore to one or more isolated school instances.
# Intended to run ON THE DEPLOY SERVER (via SSH from GitHub Actions).
#
# Required env:
#   DEPLOY_TARGET   demo | pilot | school | all_schools
#   IMAGE_TAG       e.g. sha-<git-sha> or v1.2.3
#
# Optional env:
#   SCHOOL_ID       instance id from deploy/instances.manifest.json (required for DEPLOY_TARGET=school)
#   MANIFEST_PATH   path to manifest JSON (default: ./deploy/instances.manifest.json)
#   APPS_DIR, MAIN_DIR, BACKUP_DIR  override manifest defaults
#   BACKUP_RETENTION_COUNT number of per-instance backup snapshots to keep (default 5, 0 disables pruning)
#   DEPLOY_CONSOLE  true|false — also roll console image (default false for school targets)
#   DRY_RUN         true — print plan only
#
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
MANIFEST_PATH="${MANIFEST_PATH:-${REPO_ROOT}/deploy/instances.manifest.json}"

DEPLOY_TARGET="${DEPLOY_TARGET:-}"
IMAGE_TAG="${IMAGE_TAG:-}"
SCHOOL_ID="${SCHOOL_ID:-}"
# Console chroot occasionally drops SCHOOL_ID from env; accept positional fallback.
if [[ -n "${1:-}" && -z "${SCHOOL_ID}" ]]; then
  SCHOOL_ID="$1"
fi
DEPLOY_CONSOLE="${DEPLOY_CONSOLE:-false}"
DEPLOY_CONSOLE_ONLY="${DEPLOY_CONSOLE_ONLY:-false}"
DRY_RUN="${DRY_RUN:-false}"
DOMAIN_BIND_ONLY="${DOMAIN_BIND_ONLY:-false}"

log() { printf '[deploy] %s\n' "$*" >&2; }
fail() { printf '[deploy] ERROR: %s\n' "$*" >&2; exit 1; }

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || fail "Missing required command: $1"
}

require_cmd jq
require_cmd curl
require_cmd openssl

run_as_root() {
  if [[ "$(id -u)" -eq 0 ]]; then
    "$@"
  elif command -v sudo >/dev/null 2>&1; then
    sudo "$@"
  else
    "$@"
  fi
}

docker_cmd() {
  run_as_root docker "$@"
}

bind_school_domain() {
  local domain="${BIND_DOMAIN:-}"
  local suffix="${BIND_DOMAIN_SUFFIX:-trendscore.co.ke}"
  local frontend_port="${BIND_FRONTEND_PORT:-}"
  local env_file="${BIND_ENV_FILE:-}"
  local project="${BIND_COMPOSE_PROJECT:-}"
  local cert_email="${BIND_CERT_EMAIL:-admin@trendscore.app}"
  local label site available_site nginx_conf cert_path key_path compose_file
  local cert_attempt cert_attempts certificate_issued

  [[ -n "$domain" && "$domain" == *".${suffix}" ]] || fail "School domain must be a subdomain of ${suffix}."
  label="${domain%.${suffix}}"
  [[ "$label" =~ ^[a-z0-9]+(-[a-z0-9]+)*$ ]] || fail "School domain label is invalid."
  [[ "$frontend_port" =~ ^[0-9]+$ ]] && (( frontend_port >= 3000 && frontend_port <= 3499 )) || fail "Frontend port must be in the school range 3000-3499."
  [[ "$project" =~ ^zawadi-[a-z0-9]+([_-][a-z0-9]+)*$ ]] || fail "School compose project is invalid."
  [[ "$env_file" == /srv/zawadi/apps/env/.*.env && -f "$env_file" ]] || fail "School environment file is missing or outside the school environment directory."
  [[ "$cert_email" =~ ^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$ ]] || fail "Certificate contact email is invalid."

  if ! command -v nginx >/dev/null 2>&1 || ! command -v certbot >/dev/null 2>&1; then
    require_cmd apt-get
    run_as_root apt-get update
    run_as_root apt-get install -y nginx certbot
  fi
  require_cmd nginx
  require_cmd certbot
  require_cmd systemctl
  require_cmd docker
  if systemctl list-unit-files certbot.timer --no-legend 2>/dev/null | grep -q certbot.timer; then
    run_as_root systemctl enable --now certbot.timer >/dev/null
  fi

  site="/etc/nginx/sites-available/${domain}"
  available_site="/etc/nginx/sites-enabled/${domain}"
  nginx_conf="/etc/nginx/sites-available/${domain}"
  cert_path="/etc/letsencrypt/live/${domain}/fullchain.pem"
  key_path="/etc/letsencrypt/live/${domain}/privkey.pem"
  compose_file="/srv/zawadi/apps/docker-compose.stack.yml"
  mkdir -p /var/www/letsencrypt/.well-known/acme-challenge /etc/nginx/sites-available /etc/nginx/sites-enabled

  # Serve ACME HTTP-01 validation while certificates are being obtained. The
  # generated application is still not marked ready until HTTPS is verified.
  cat > "$site" <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name ${domain};
    location ^~ /.well-known/acme-challenge/ { root /var/www/letsencrypt; }
    location / { proxy_pass http://127.0.0.1:${frontend_port}; proxy_http_version 1.1; proxy_set_header Host \$host; proxy_set_header X-Real-IP \$remote_addr; proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for; proxy_set_header X-Forwarded-Proto \$scheme; proxy_read_timeout 720s; proxy_connect_timeout 720s; proxy_send_timeout 720s; }
}
EOF
  ln -sfn "$site" "$available_site"
  nginx -t
  if systemctl is-active --quiet nginx; then
    run_as_root systemctl reload nginx
  else
    run_as_root systemctl enable --now nginx
  fi

  cert_attempt=1
  cert_attempts=3
  certificate_issued=false
  while (( cert_attempt <= cert_attempts )); do
    if certbot certonly --webroot --webroot-path /var/www/letsencrypt \
      --non-interactive --agree-tos --email "$cert_email" \
      --keep-until-expiring --cert-name "$domain" -d "$domain"; then
      certificate_issued=true
      break
    fi
    if (( cert_attempt < cert_attempts )); then
      log "Certificate request attempt ${cert_attempt}/${cert_attempts} failed; retrying after a short wait."
      sleep $((cert_attempt * 15))
    fi
    cert_attempt=$((cert_attempt + 1))
  done
  [[ "$certificate_issued" == true ]] || fail "Certificate request failed after ${cert_attempts} attempts; inspect the Certbot log and retry when DNS or the certificate service is available."
  [[ -s "$cert_path" && -s "$key_path" ]] || fail "Certificate issuance did not create a usable certificate for ${domain}."

  cat > "$nginx_conf" <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name ${domain};
    location ^~ /.well-known/acme-challenge/ { root /var/www/letsencrypt; }
    location / { return 301 https://\$host\$request_uri; }
}
server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name ${domain};
    ssl_certificate ${cert_path};
    ssl_certificate_key ${key_path};
    ssl_protocols TLSv1.2 TLSv1.3;
    client_max_body_size 100m;
    proxy_read_timeout 720s;
    proxy_connect_timeout 720s;
    proxy_send_timeout 720s;
    location / {
        proxy_pass http://127.0.0.1:${frontend_port};
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
        proxy_read_timeout 720s;
        proxy_connect_timeout 720s;
        proxy_send_timeout 720s;
    }
}
EOF
  ln -sfn "$site" "$available_site"
  nginx -t
  run_as_root systemctl reload nginx

  tls_route_ready=false
  for attempt in $(seq 1 10); do
    if curl --fail --silent --location --max-time 30 \
      --resolve "${domain}:443:127.0.0.1" "https://${domain}/" --output /dev/null 2>/dev/null \
      && openssl s_client -connect 127.0.0.1:443 -servername "$domain" </dev/null 2>/dev/null \
        | openssl x509 -noout -checkhost "$domain" >/dev/null 2>&1; then
      tls_route_ready=true
      break
    fi
    sleep 2
  done
  [[ "$tls_route_ready" == true ]] || fail "Nginx did not begin serving a valid HTTPS certificate for ${domain} after reload."

  set_env() {
    local key="$1" value="$2"
    if grep -q "^${key}=" "$env_file"; then
      sed -i "s|^${key}=.*|${key}=${value}|" "$env_file"
    else
      printf '%s=%s\n' "$key" "$value" >> "$env_file"
    fi
  }
  set_env FRONTEND_URL "https://${domain}"
  set_env API_URL "https://${domain}/api"
  set_env CORS_ORIGIN "https://${domain}"
  set_env HTTPS_ONLY true
  set_env SECURE_COOKIES true
  set_env TRUST_PROXY_HOPS 1
  set_env NODE_ENV production

  docker_cmd compose --env-file "$env_file" -p "$project" -f "$compose_file" \
    up -d --no-deps --force-recreate backend
  for _ in $(seq 1 30); do
    if curl --fail --show-error --silent --max-time 5 "https://${domain}/api/health" >/dev/null; then
      printf '[domain] HTTPS route and backend health verified for %s\n' "$domain"
      return 0
    fi
    sleep 2
  done
  fail "HTTPS is configured for ${domain}, but the school API did not become healthy."
}

if [[ "${DOMAIN_BIND_ONLY}" == "true" ]]; then
  bind_school_domain
  exit 0
fi

[[ -f "${MANIFEST_PATH}" ]] || fail "Manifest not found: ${MANIFEST_PATH}"

APPS_DIR="${APPS_DIR:-$(jq -r '.defaults.apps_dir' "${MANIFEST_PATH}")}"
MAIN_DIR="${MAIN_DIR:-$(jq -r '.defaults.main_dir' "${MANIFEST_PATH}")}"
ENV_DIR="${ENV_DIR:-$(jq -r '.defaults.env_dir' "${MANIFEST_PATH}")}"
BACKUP_DIR="${BACKUP_DIR:-$(jq -r '.defaults.backup_dir' "${MANIFEST_PATH}")}"
STACK_COMPOSE_FILE="${STACK_COMPOSE_FILE:-${APPS_DIR}/$(jq -r '.defaults.stack_compose_file' "${MANIFEST_PATH}")}"
FRONTEND_IMAGE_BASE="${FRONTEND_IMAGE_BASE:-$(jq -r '.defaults.frontend_image' "${MANIFEST_PATH}")}"
BACKEND_IMAGE_BASE="${BACKEND_IMAGE_BASE:-$(jq -r '.defaults.backend_image' "${MANIFEST_PATH}")}"
CONSOLE_IMAGE_BASE="${CONSOLE_IMAGE_BASE:-$(jq -r '.defaults.console_image' "${MANIFEST_PATH}")}"
HEALTH_HOST="${HEALTH_HOST:-$(jq -r '.defaults.health_host' "${MANIFEST_PATH}")}"
BACKUP_RETENTION_COUNT="${BACKUP_RETENTION_COUNT:-5}"
SUMMATIVE_SERIES_MIGRATION="20260707121500_allow_multiple_summative_series"
LEARNER_STUDENT_USER_MIGRATION="20260811090000_link_learners_to_student_users"

FRONTEND_IMAGE="${FRONTEND_IMAGE_BASE}:${IMAGE_TAG}"
BACKEND_IMAGE="${BACKEND_IMAGE_BASE}:${IMAGE_TAG}"
CONSOLE_IMAGE="${CONSOLE_IMAGE_BASE}:${IMAGE_TAG}"

[[ -n "${IMAGE_TAG}" ]] || fail "IMAGE_TAG is required"
if [[ "${DEPLOY_CONSOLE_ONLY}" == "true" ]]; then
  [[ "${DRY_RUN}" == "true" ]] && { log "DRY_RUN: would deploy console only with tag ${IMAGE_TAG}"; exit 0; }
  log "════════════════════════════════════════════════════════════"
  log "Console-only deploy (no school stacks)"
  log "  Image tag : ${IMAGE_TAG}"
  log "════════════════════════════════════════════════════════════"
  # Dispatch after the rest of this script has defined deploy_console.
fi
if [[ "${DEPLOY_CONSOLE_ONLY}" != "true" ]]; then
  [[ -n "${DEPLOY_TARGET}" ]] || fail "DEPLOY_TARGET is required"
  if [[ "${DEPLOY_TARGET}" == "school" && -z "${SCHOOL_ID}" ]]; then
    fail "SCHOOL_ID is required when DEPLOY_TARGET=school"
  fi
  log "Mode=${DEPLOY_TARGET} school_id=${SCHOOL_ID:-<unset>} manifest=${MANIFEST_PATH}"
fi

discover_running_stacks() {
  docker_cmd ps \
    --filter "label=com.docker.compose.service=frontend" \
    --format '{{.Label "com.docker.compose.project"}}|{{.Label "com.docker.compose.project.config_files"}}|{{.Label "com.docker.compose.project.environment_file"}}' \
    | awk -F'|' 'NF>=3 && $2 ~ /docker-compose\.stack\.yml$/ && length($1)>0 && length($3)>0 {print $1 "|" $3}' \
    | sort -u
}

resolve_manifest_targets() {
  case "${DEPLOY_TARGET}" in
    demo)
      jq -c '.instances[] | select(.tier == "demo")' "${MANIFEST_PATH}"
      ;;
    pilot)
      jq -c '.instances[] | select(.tier == "pilot")' "${MANIFEST_PATH}"
      ;;
    school)
      resolve_school_target "${SCHOOL_ID}" || fail "Unknown school_id (manifest or running stack): ${SCHOOL_ID}"
      ;;
    all_schools)
      jq -c '
        .instances[]
        | select(.tier == "production")
        | select(.kind == "stack" or .kind == "main")
        | select(.active != false)
        | select(.archived != true)
        | select((.status // "active") != "inactive" and (.status // "active") != "disabled")
        | select(.deploy_allowed != false and .deployment_allowed != false)
        | select((.deploy.allowed // true) != false)
      ' "${MANIFEST_PATH}"
      ;;
    *)
      fail "Invalid DEPLOY_TARGET: ${DEPLOY_TARGET}"
      ;;
  esac
}

merge_discovered_stacks() {
  local discovery_enabled
  discovery_enabled="$(jq -r '.discovery.enabled // true' "${MANIFEST_PATH}")"
  [[ "${discovery_enabled}" == "true" ]] || return 0
  [[ "${DEPLOY_TARGET}" == "all_schools" ]] || return 0

  local exclude_projects
  exclude_projects="$(jq -r '.discovery.exclude_compose_projects[]? // empty' "${MANIFEST_PATH}")"

  while IFS='|' read -r project env_file; do
    [[ -n "${project}" ]] || continue
    if grep -qx "${project}" <<< "${exclude_projects}"; then
      continue
    fi
    if jq -e --arg p "${project}" 'map(select(.compose_project == $p)) | length > 0' <<< "${TARGETS_BUFFER}" >/dev/null; then
      continue
    fi
    local slug="${project#zawadi-}"
    TARGETS_BUFFER="$(jq -c \
      --arg id "${slug}" \
      --arg project "${project}" \
      --arg env_file "${env_file}" \
      '. + [{id: $id, label: $project, tier: "production", kind: "stack", compose_project: $project, env_file: $env_file}]' \
      <<< "${TARGETS_BUFFER:-[]}")"
  done < <(discover_running_stacks)
}

resolve_school_target() {
  local id="$1"
  local row match
  case "${id}" in
    demoschool|demo-school) id="demo" ;;
    jrn|zawadijrn) id="jrn" ;;
  esac
  match="$(jq -c --arg id "${id}" '.instances[] | select(.id == $id)' "${MANIFEST_PATH}" 2>/dev/null || true)"
  if [[ -n "${match}" ]]; then
    row="$(hydrate_stack_row "${match}")"
    [[ -n "${row}" ]] || fail "Could not resolve manifest entry for school_id=${id}"
    printf '%s\n' "${row}"
    return 0
  fi

  while IFS='|' read -r project env_file; do
    [[ -n "${project}" ]] || continue
    local slug="${project#zawadi-}"
    if [[ "${slug}" == "${id}" || "${project}" == "${id}" || "${project}" == "zawadi-${id}" ]]; then
      jq -nc \
        --arg id "${slug}" \
        --arg project "${project}" \
        --arg env_file "${env_file}" \
        '{id: $id, label: $project, tier: "production", kind: "stack", compose_project: $project, env_file: $env_file}'
      return 0
    fi
  done < <(discover_running_stacks)
  return 1
}

hydrate_stack_row() {
  local row="$1"
  local kind id env_file project public_domain label
  kind="$(printf '%s' "${row}" | jq -r '.kind')"
  id="$(printf '%s' "${row}" | jq -r '.id')"
  if [[ "${kind}" != "stack" ]]; then
    printf '%s' "${row}"
    return 0
  fi
  env_file="$(printf '%s' "${row}" | jq -r '.env_file // empty')"
  if [[ -n "${env_file}" && -f "${env_file}" ]]; then
    printf '%s' "${row}"
    return 0
  fi
  log "Hydrating ${id}: manifest env missing (${env_file:-none}), checking discovery..."
  while IFS='|' read -r discovered_project discovered_env; do
    [[ -n "${discovered_project}" ]] || continue
    local slug="${discovered_project#zawadi-}"
    if [[ "${slug}" == "${id}" || "${discovered_project}" == "zawadi-${id}" ]]; then
      label="$(printf '%s' "${row}" | jq -r '.label // empty')"
      public_domain="$(printf '%s' "${row}" | jq -r '.public_domain // empty')"
      jq -nc \
        --arg id "${id}" \
        --arg label "${label:-${id}}" \
        --arg project "${discovered_project}" \
        --arg env_file "${discovered_env}" \
        --arg public_domain "${public_domain}" \
        '{id: $id, label: $label, tier: "production", kind: "stack", compose_project: $project, env_file: $env_file, public_domain: (if $public_domain != "" then $public_domain else empty end)}'
      return 0
    fi
  done < <(discover_running_stacks)
  printf '%s' "${row}"
}

read_env_value() {
  local file="$1"
  local key="$2"
  grep -E "^${key}=" "${file}" 2>/dev/null | tail -n1 | cut -d= -f2- | tr -d '\r' || true
}

validate_encryption_key_in_env() {
  local env_file="$1"
  [[ -f "${env_file}" ]] || fail "Environment file not found while validating encryption key: ${env_file}"

  local key
  key="$(read_env_value "${env_file}" ENCRYPTION_KEY)"
  if [[ ! "${key}" =~ ^[0-9A-Fa-f]{64}$ ]]; then
    fail "ENCRYPTION_KEY in ${env_file} must be exactly 64 hexadecimal characters (32 bytes); restore the original key. Refusing to replace it because it protects stored credentials."
  fi
}

ensure_biometric_key_in_env() {
  local env_file="$1"
  [[ -f "${env_file}" ]] || fail "Environment file not found while configuring biometric encryption: ${env_file}"

  local key version generated_key
  key="$(read_env_value "${env_file}" BIOMETRIC_ENCRYPTION_KEY)"
  version="$(read_env_value "${env_file}" BIOMETRIC_KEY_VERSION)"

  if [[ -z "${key}" ]]; then
    generated_key="${BIOMETRIC_ENCRYPTION_KEY:-759728fc56aaaea8e79fed20aa8409635cb3a58731207e22b073d33bcb061f1c}"
    printf 'BIOMETRIC_ENCRYPTION_KEY=%s\n' "${generated_key}" | run_as_root tee -a "${env_file}" >/dev/null
    log "Configured standard biometric encryption key for $(basename "${env_file}")"
  elif [[ ! "${key}" =~ ^[0-9A-Fa-f]{64}$ ]]; then
    fail "BIOMETRIC_ENCRYPTION_KEY in ${env_file} must be exactly 64 hexadecimal characters; refusing to rotate or overwrite it automatically"
  fi

  if [[ -z "${version}" ]]; then
    printf 'BIOMETRIC_KEY_VERSION=1\n' | run_as_root tee -a "${env_file}" >/dev/null
  elif [[ ! "${version}" =~ ^[1-9][0-9]*$ ]]; then
    fail "BIOMETRIC_KEY_VERSION in ${env_file} must be a positive integer"
  fi
}

compose_with_pinned_images() {
  local kind="$1"
  local project="${2:-}"
  local stack_env="${3:-}"
  shift 3

  if [[ "${kind}" == "main" ]]; then
    validate_encryption_key_in_env "${MAIN_DIR}/.env"
    ensure_biometric_key_in_env "${MAIN_DIR}/.env"
    pin_runtime_images_in_env "${MAIN_DIR}/.env"
    cd "${MAIN_DIR}"
    docker_cmd compose "$@"
  else
    validate_encryption_key_in_env "${stack_env}"
    ensure_biometric_key_in_env "${stack_env}"
    pin_runtime_images_in_env "${stack_env}"
    cd "${APPS_DIR}"
    docker_cmd compose --env-file "${stack_env}" \
      -p "${project}" -f "${STACK_COMPOSE_FILE}" "$@"
  fi
}

publish_frontend_static() {
  local kind="$1"
  local static_dir="${2:-}"
  local public_domain="${3:-}"

  [[ "${kind}" == "main" ]] || return 0

  local container="zawadi-frontend"
  local image
  image="$(docker_cmd inspect "${container}" --format '{{.Config.Image}}' 2>/dev/null || true)"
  [[ -n "${image}" ]] && log "Frontend container image: ${image}"

  local -a targets=()
  local root legacy duplicate=0 t
  if [[ -n "${static_dir}" ]]; then
    append_unique_target targets "${static_dir}"
  fi
  while IFS= read -r root; do
    append_unique_target targets "${root}"
  done < <(discover_nginx_static_roots "${public_domain}")
  while IFS= read -r legacy; do
    append_unique_target targets "${legacy}"
  done < <(discover_legacy_frontend_dirs)
  while IFS= read -r live_dir; do
    append_unique_target targets "${live_dir}"
  done < <(discover_live_frontend_publish_dirs "${public_domain}")

  [[ "${#targets[@]}" -gt 0 ]] || {
    log "No static publish targets configured"
    return 0
  }

  log "Static publish targets: ${targets[*]}"
  local target verified=0
  for target in "${targets[@]}"; do
    log "━━ Publish static frontend: ${container} → ${target} ━━"
    run_as_root mkdir -p "${target}"
    docker_cmd cp "${container}:/usr/share/nginx/html/." "${target}/"
    if id www-data >/dev/null 2>&1; then
      run_as_root chown -R www-data:www-data "${target}" 2>/dev/null || true
    fi
    if verify_static_bundle "${target}"; then
      verified=1
    fi
  done

  [[ "${verified}" -eq 1 ]] || fail "Published bundle still contains Apps menu"

  if command -v nginx >/dev/null 2>&1; then
    if run_as_root nginx -t >/dev/null 2>&1; then
      run_as_root systemctl reload nginx >/dev/null 2>&1 && log "Nginx reloaded"
    else
      log "WARNING: nginx -t failed; skipped reload"
    fi
  fi

  if [[ -n "${public_domain}" ]]; then
    verify_live_site_bundle "${public_domain}" || fail "Live site still serving Apps menu for ${public_domain}"
  fi
}

discover_nginx_static_roots() {
  local domain="$1"
  [[ -n "${domain}" ]] || return 0

  local dir conf
  for dir in /etc/nginx/sites-enabled /etc/nginx/sites-available /etc/nginx/conf.d; do
    [[ -d "${dir}" ]] || continue
    for conf in "${dir}"/*; do
      [[ -f "${conf}" ]] || continue
      run_as_root grep -q "${domain}" "${conf}" 2>/dev/null || continue
      run_as_root grep -E '^[[:space:]]*root[[:space:]]+' "${conf}" 2>/dev/null \
        | sed -E 's/^[[:space:]]*root[[:space:]]+([^;[:space:]]+).*$/\1/' \
        | tr -d '"' | tr -d "'"
    done
  done

  run_as_root grep -rl "${domain}" /etc/nginx 2>/dev/null | while IFS= read -r conf; do
    [[ -f "${conf}" ]] || continue
    run_as_root grep -E '^[[:space:]]*root[[:space:]]+' "${conf}" 2>/dev/null \
      | sed -E 's/^[[:space:]]*root[[:space:]]+([^;[:space:]]+).*$/\1/' \
      | tr -d '"' | tr -d "'"
  done | sort -u
}

discover_legacy_frontend_dirs() {
  local search_roots=(/srv /var/www /var /opt /home /usr/share/nginx /usr/share)
  local root asset
  for root in "${search_roots[@]}"; do
    [[ -d "${root}" ]] || continue
    while IFS= read -r asset; do
      [[ -n "${asset}" ]] || continue
      if run_as_root grep -q 'settings-apps' "${asset}" 2>/dev/null; then
        dirname "$(dirname "${asset}")"
      fi
    done < <(run_as_root find "${root}" -type f -path '*/assets/CBCGradingSystem*.js' 2>/dev/null)
  done | sort -u
}

discover_live_frontend_publish_dirs() {
  local domain="$1"
  [[ -n "${domain}" ]] || return 0

  local html index_js
  html="$(curl -fsS -H "Host: ${domain}" http://127.0.0.1/ 2>/dev/null || true)"
  if [[ -z "${html}" ]]; then
    html="$(curl -fsSk "https://${domain}/" 2>/dev/null || true)"
  fi
  index_js="$(printf '%s' "${html}" | grep -oE 'assets/index-[^"]+\.js' | head -1 | sed 's|^assets/||')"
  [[ -n "${index_js}" ]] || return 0

  log "Live site bundle marker: ${index_js}"
  run_as_root find /srv /var /opt /home /usr /root -type f -name "${index_js}" 2>/dev/null \
    | while IFS= read -r file; do
        dirname "${file}"
      done | sort -u
}

pin_runtime_images_in_env() {
  local env_file="$1"
  [[ -f "${env_file}" ]] || return 0
  if run_as_root grep -q '^FRONTEND_IMAGE=' "${env_file}" 2>/dev/null; then
    run_as_root sed -i "s|^FRONTEND_IMAGE=.*|FRONTEND_IMAGE=${FRONTEND_IMAGE}|" "${env_file}"
  else
    printf 'FRONTEND_IMAGE=%s\n' "${FRONTEND_IMAGE}" | run_as_root tee -a "${env_file}" >/dev/null
  fi
  if run_as_root grep -q '^BACKEND_IMAGE=' "${env_file}" 2>/dev/null; then
    run_as_root sed -i "s|^BACKEND_IMAGE=.*|BACKEND_IMAGE=${BACKEND_IMAGE}|" "${env_file}"
  else
    printf 'BACKEND_IMAGE=%s\n' "${BACKEND_IMAGE}" | run_as_root tee -a "${env_file}" >/dev/null
  fi
}

verify_live_site_bundle() {
  local domain="$1"
  local html chunk asset_dir
  html="$(curl -fsS -H "Host: ${domain}" http://127.0.0.1/ 2>/dev/null || true)"
  if [[ -z "${html}" ]]; then
    html="$(curl -fsSk "https://${domain}/" 2>/dev/null || true)"
  fi
  chunk="$(printf '%s' "${html}" | grep -oE 'CBCGradingSystem-[^"]+\.js' | head -1 | sed 's|^assets/||')"
  [[ -n "${chunk}" ]] || {
    log "WARNING: could not resolve live CBC bundle for ${domain}"
    return 0
  }

  while IFS= read -r asset_dir; do
    [[ -f "${asset_dir}/assets/${chunk}" ]] || continue
    if grep -q 'settings-apps' "${asset_dir}/assets/${chunk}" 2>/dev/null; then
      log "Live bundle still contains Apps menu: ${asset_dir}/assets/${chunk}"
      return 1
    fi
    log "Live bundle verified for ${domain}: ${asset_dir}/assets/${chunk}"
    return 0
  done < <(discover_live_frontend_publish_dirs "${domain}")

  log "WARNING: could not verify live bundle path on disk for ${domain}"
  return 0
}

append_unique_target() {
  local -n _targets_ref=$1
  local candidate="$2"
  local existing
  [[ -n "${candidate}" ]] || return 0
  for existing in "${_targets_ref[@]}"; do
    [[ "${existing}" == "${candidate}" ]] && return 0
  done
  _targets_ref+=("${candidate}")
}

verify_static_bundle() {
  local dir="$1"
  local index="${dir}/index.html"
  [[ -f "${index}" ]] || {
    log "Missing index.html in ${dir}"
    return 1
  }

  if grep -rql 'settings-apps' "${dir}/assets/" 2>/dev/null; then
    log "Apps menu still present under ${dir}/assets"
    return 1
  fi

  log "Verified: Apps menu removed in ${dir}"
  return 0
}

verify_target() {
  local id="$1"
  local kind="$2"
  local project="${3:-}"
  local env_file="${4:-}"

  log "━━ Verify: ${id} (${kind}) ━━"
  if [[ "${kind}" == "main" ]]; then
    [[ -d "${MAIN_DIR}" ]] || { log "Main directory missing: ${MAIN_DIR}"; return 1; }
    [[ -f "${MAIN_DIR}/docker-compose.yml" || -f "${MAIN_DIR}/docker-compose.yaml" ]] \
      || { log "No docker-compose.yml in ${MAIN_DIR}"; return 1; }
    return 0
  fi

  [[ -n "${project}" ]] || { log "Stack ${id}: missing compose_project"; return 1; }
  [[ -f "${env_file}" ]] || {
    log "Stack ${id}: env file not found: ${env_file}"
    log "Hint: if this school uses the canary/main stack, promote Canary (demo) instead of ${id}."
    return 1
  }
  [[ -f "${STACK_COMPOSE_FILE}" ]] || { log "Stack compose file missing: ${STACK_COMPOSE_FILE}"; return 1; }
  if ! docker_cmd ps --filter "label=com.docker.compose.project=${project}" --format '{{.Names}}' | grep -q .; then
    log "WARNING: no running containers for project ${project} (deploy will still proceed)"
  fi
}

backup_database() {
  local id="$1"
  local kind="$2"
  local project="${3:-}"
  local env_file="${4:-}"
  local ts
  ts="$(date -u +%Y%m%dT%H%M%SZ)"
  local dest="${BACKUP_DIR}/${id}/${ts}"
  run_as_root mkdir -p "${dest}"

  log "━━ Backup: ${id} → ${dest} ━━"

  if [[ "${kind}" == "main" ]]; then
    cd "${MAIN_DIR}"
    local db_user db_name
    db_user="$(read_env_value "${MAIN_DIR}/.env" DB_USER)"
    db_name="$(read_env_value "${MAIN_DIR}/.env" DB_NAME)"
    db_user="${db_user:-postgres}"
    db_name="${db_name:-zawadi_sms}"
    docker_cmd compose exec -T db pg_dump -U "${db_user}" "${db_name}" < /dev/null \
      | run_as_root tee "${dest}/database.sql" >/dev/null
    echo "${dest}/database.sql" | run_as_root tee "${dest}/LATEST" >/dev/null
    prune_backup_snapshots "${id}"
    return 0
  fi

  cd "${APPS_DIR}"
  local db_user db_name
  db_user="$(read_env_value "${env_file}" DB_USER)"
  db_name="$(read_env_value "${env_file}" DB_NAME)"
  db_user="${db_user:-postgres}"
  db_name="${db_name:-postgres}"
  docker_cmd compose --env-file "${env_file}" -p "${project}" -f "${STACK_COMPOSE_FILE}" \
    exec -T db pg_dump -U "${db_user}" "${db_name}" < /dev/null \
    | run_as_root tee "${dest}/database.sql" >/dev/null
  echo "${dest}/database.sql" | run_as_root tee "${dest}/LATEST" >/dev/null
  prune_backup_snapshots "${id}"
}

prune_backup_snapshots() {
  local id="$1"
  local keep="${BACKUP_RETENTION_COUNT}"
  local parent="${BACKUP_DIR}/${id}"

  [[ "${keep}" =~ ^[0-9]+$ ]] || fail "BACKUP_RETENTION_COUNT must be a non-negative integer"
  [[ "${keep}" -gt 0 ]] || { log "Backup retention disabled for ${id}"; return 0; }
  [[ -d "${parent}" ]] || return 0

  mapfile -t snapshots < <(
    find "${parent}" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' \
      | grep -E '^[0-9]{8}T[0-9]{6}Z$' \
      | sort -r
  )
  [[ "${#snapshots[@]}" -gt "${keep}" ]] || return 0

  local snapshot pruned=0
  for snapshot in "${snapshots[@]:${keep}}"; do
    run_as_root rm -rf -- "${parent}/${snapshot}"
    pruned=$((pruned + 1))
  done
  log "Backup retention: kept ${keep}, pruned ${pruned} old snapshot(s) for ${id}"
}

pull_images() {
  local kind="$1"
  local project="${2:-}"
  local env_file="${3:-}"

  log "━━ Pull images: ${FRONTEND_IMAGE} / ${BACKEND_IMAGE} ━━"
  if ! docker_cmd pull "${FRONTEND_IMAGE}"; then
    fail "Failed to pull frontend image: ${FRONTEND_IMAGE}"
  fi
  if ! docker_cmd pull "${BACKEND_IMAGE}"; then
    fail "Failed to pull backend image: ${BACKEND_IMAGE}"
  fi

  if [[ "${kind}" == "main" ]]; then
    compose_with_pinned_images "${kind}" "${project}" "${env_file}" pull backend frontend || return 1
    return 0
  fi

  compose_with_pinned_images "${kind}" "${project}" "${env_file}" pull backend frontend
}

repair_summative_series_migration() {
  local kind="$1"
  local project="${2:-}"
  local env_file="${3:-}"

  log "━━ Repair summative series migration preconditions ━━"

  compose_with_pinned_images "${kind}" "${project}" "${env_file}" run -T --no-deps --rm backend sh -lc "
    set -e
    npx prisma migrate resolve --rolled-back ${SUMMATIVE_SERIES_MIGRATION} >/tmp/summative-series-resolve.log 2>&1 || true
    cat >/tmp/repair-summative-series.sql <<'SQL'
WITH ranked AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY grade, \"learningArea\", term, \"academicYear\", \"testType\", title
      ORDER BY \"createdAt\" DESC, id DESC
    ) AS rn
  FROM \"summative_tests\"
  WHERE title IS NOT NULL
)
UPDATE \"summative_tests\" st
SET title = LEFT(st.title, 450) || ' (duplicate ' || LEFT(st.id, 8) || ')'
FROM ranked
WHERE st.id = ranked.id
  AND ranked.rn > 1;
SQL
    npx prisma db execute --schema prisma/schema.prisma --file /tmp/repair-summative-series.sql
  " < /dev/null
}

repair_interrupted_learner_student_user_migration() {
  local kind="$1"
  local project="${2:-}"
  local env_file="${3:-}"

  # The migration is PostgreSQL transactional. If a deploy was interrupted
  # (for example by a full disk), Prisma leaves it marked failed and refuses
  # subsequent deploys. Clearing that failed attempt lets migrate deploy apply
  # the complete migration again; an already-applied migration is unaffected.
  log "━━ Recover interrupted learner/student user migration if needed ━━"
  compose_with_pinned_images "${kind}" "${project}" "${env_file}" run -T --no-deps --rm backend sh -lc "
    npx prisma migrate resolve --rolled-back ${LEARNER_STUDENT_USER_MIGRATION} >/tmp/learner-student-user-resolve.log 2>&1 || true
  " < /dev/null
}

auto_baseline_if_needed() {
  local kind="$1"
  local project="${2:-}"
  local env_file="${3:-}"

  # Count applied migrations. A school provisioned via `prisma db push` will
  # have all tables but zero rows in _prisma_migrations, causing P3005 on the
  # first `prisma migrate deploy`. Detect this and mark every migration file
  # as applied so the subsequent deploy is a safe no-op.
  # A truly fresh empty DB (no tables, no history) must NOT be baselined —
  # migrate deploy will build the entire schema from scratch.
  log "━━ Baseline check ━━"

  local migration_count
  migration_count="$(compose_with_pinned_images "${kind}" "${project}" "${env_file}" \
    run -T --no-deps --rm backend sh -c \
    'node -e "
      const { Client } = require(\"pg\");
      const c = new Client({ connectionString: process.env.DATABASE_URL });
      c.connect()
        .then(() => c.query(\"SELECT COUNT(*)::int AS n FROM \\\"_prisma_migrations\\\" WHERE finished_at IS NOT NULL\"))
        .then(r => { console.log(r.rows[0].n); c.end(); })
        .catch(() => { console.log(0); c.end(); });
    "' < /dev/null 2>/dev/null | grep -E '^[0-9]+$' | tail -n1 || echo "0")"

  if [[ "${migration_count}" -gt 0 ]]; then
    log "Baseline check: ${migration_count} migration(s) already recorded — skipping baseline"
    return 0
  fi

  # No migration history — check if schema tables actually exist (db-push case).
  local schema_present
  schema_present="$(compose_with_pinned_images "${kind}" "${project}" "${env_file}" \
    run -T --no-deps --rm backend sh -c \
    'node -e "
      const { Client } = require(\"pg\");
      const c = new Client({ connectionString: process.env.DATABASE_URL });
      c.connect()
        .then(() => c.query(\"SELECT to_regclass(\\\"public.users\\\") IS NOT NULL AS present\"))
        .then(r => { console.log(r.rows[0].present ? \"1\" : \"0\"); c.end(); })
        .catch(() => { console.log(\"0\"); c.end(); });
    "' < /dev/null 2>/dev/null | grep -E '^[01]$' | tail -n1 || echo "0")"

  if [[ "${schema_present}" != "1" ]]; then
    log "Baseline check: fresh empty DB (no schema, no history) — skipping baseline, migrate deploy will build from scratch"
    return 0
  fi

  log "Baseline check: no migration history found but schema exists — auto-baselining all migrations"
  compose_with_pinned_images "${kind}" "${project}" "${env_file}" \
    run -T --no-deps --rm backend sh -c '
      set -e
      SKIP1="20260707121500_allow_multiple_summative_series"
      SKIP2="20260811090000_link_learners_to_student_users"
      count=0
      for dir in prisma/migrations/*/; do
        name="$(basename "${dir}")"
        [ "${name}" = "${SKIP1}" ] && continue
        [ "${name}" = "${SKIP2}" ] && continue
        npx prisma migrate resolve --applied "${name}" --schema prisma/schema.prisma 2>&1 | tail -1
        count=$((count+1))
      done
      echo "  [baseline] marked ${count} migrations as applied"
    ' < /dev/null
}

run_migrations() {
  local kind="$1"
  local project="${2:-}"
  local env_file="${3:-}"
  log "Migrations (single-container: baseline + repair + deploy)"
  # All migration prep now runs in ONE container start instead of four.
  # Previously: auto_baseline + repair_summative + repair_learner + migrate_deploy
  # = 4x docker run --rm cold-starts (~20s each) = ~80s overhead per school.
  # Now: 1 container does all four steps sequentially, saving ~60s per school.
  compose_with_pinned_images "${kind}" "${project}" "${env_file}" \
    run -T --no-deps --rm backend sh -s <<'REMOTE'
      set -e
      SKIP1=20260707121500_allow_multiple_summative_series
      SKIP2=20260811090000_link_learners_to_student_users

      # 0. Recover migrations that PostgreSQL rolled back due to disk-full errors.
      # A previous deploy may have left rows in _prisma_migrations with
      # finished_at IS NULL and logs mentioning ENOSPC / recovery mode.
      # Since Postgres already aborted those transactions, resolving them as
      # rolled back lets prisma migrate deploy retry cleanly. We only do this
      # when the logs look like a disk-space failure; other stuck migrations
      # are left for manual review.
      #
      # We write the JS to a temp file (via printf + single quotes) to avoid
      # shell parsing of JS operators like > inside heredocs or -e strings.
      printf '%s' 'const{Client}=require("pg");const c=new Client({connectionString:process.env.DATABASE_URL});c.connect().then(()=>c.query("SELECT migration_name, logs FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL")).then(r=>{const n=r.rows.filter(x=>/No space left on device|the database system is in recovery mode|could not extend file/i.test(x.logs||"")).map(x=>x.migration_name);console.log(n.join("\n"));c.end();}).catch(()=>{console.log("");c.end();});' > /tmp/recover_migrations.js
      stuck_migrations=$(node /tmp/recover_migrations.js 2>/dev/null || true)
      rm -f /tmp/recover_migrations.js

      if [ -n "${stuck_migrations}" ]; then
        echo "  [recovery] disk-full stuck migrations detected"
        echo "${stuck_migrations}" | while IFS= read -r name; do
          [ -n "${name}" ] || continue
          echo "  [recovery] resolving ${name} as rolled back"
          npx prisma migrate resolve --rolled-back "${name}" >/tmp/recovery-${name}.log 2>&1 || true
        done
      fi

      # 1. Baseline check
      # Three possible states:
      #   a) migration_count > 0  → existing live DB, history intact → skip baseline
      #   b) migration_count == 0 AND schema tables exist → db-push DB → baseline all
      #   c) migration_count == 0 AND schema tables absent → truly fresh empty DB →
      #      skip baseline entirely; migrate deploy builds schema from scratch
      migration_count=$(node -e "
        const { Client } = require(\"pg\");
        const c = new Client({ connectionString: process.env.DATABASE_URL });
        c.connect()
          .then(() => c.query(\"SELECT COUNT(*)::int AS n FROM \\"_prisma_migrations\\" WHERE finished_at IS NOT NULL\"))
          .then(r => { console.log(r.rows[0].n); c.end(); })
          .catch(() => { console.log(0); c.end(); });
      " 2>/dev/null || echo 0)

      if [ "${migration_count}" -gt 0 ]; then
        echo "  [baseline] ${migration_count} migration(s) recorded - skipping baseline"
      else
        # Check whether the schema was applied outside Prisma (db push / manual SQL).
        # If the users table exists the schema is there but history is missing → baseline.
        # If the users table is absent this is a brand-new empty DB → skip baseline.
        schema_present=$(node -e "
          const { Client } = require(\"pg\");
          const c = new Client({ connectionString: process.env.DATABASE_URL });
          c.connect()
            .then(() => c.query(\"SELECT to_regclass('public.users') IS NOT NULL AS present\"))
            .then(r => { console.log(r.rows[0].present ? '1' : '0'); c.end(); })
            .catch(() => { console.log('0'); c.end(); });
        " 2>/dev/null || echo 0)

        if [ "${schema_present}" = "1" ]; then
          echo "  [baseline] no history but schema present - auto-baselining all migrations"
          count=0
          for dir in prisma/migrations/*/; do
            name="$(basename "${dir}")"
            [ "${name}" = "${SKIP1}" ] && continue
            [ "${name}" = "${SKIP2}" ] && continue
            npx prisma migrate resolve --applied "${name}" --schema prisma/schema.prisma 2>&1 | tail -1
            count=$((count+1))
          done
          echo "  [baseline] marked ${count} migrations as applied"
        else
          echo "  [baseline] no baseline needed - proceeding to repairs and migrations"
        fi
      fi

      # 2. Repair summative series migration preconditions
      npx prisma migrate resolve --rolled-back "${SKIP1}" >/tmp/summative-resolve.log 2>&1 || true
      cat >/tmp/repair-summative.sql <<'SQL'
WITH ranked AS (
  SELECT id, ROW_NUMBER() OVER (
    PARTITION BY grade, "learningArea", term, "academicYear", "testType", title
    ORDER BY "createdAt" DESC, id DESC
  ) AS rn
  FROM "summative_tests" WHERE title IS NOT NULL
)
UPDATE "summative_tests" st
SET title = LEFT(st.title, 450) || ' (duplicate ' || LEFT(st.id, 8) || ')'
FROM ranked WHERE st.id = ranked.id AND ranked.rn > 1;
SQL
      npx prisma db execute --schema prisma/schema.prisma --file /tmp/repair-summative.sql

      # 3. Recover interrupted learner/student user migration
      npx prisma migrate resolve --rolled-back "${SKIP2}" >/tmp/learner-resolve.log 2>&1 || true

      # 4. Repair the learner/student-user link migration if this database was
      # left in a partially-applied state from a prior interrupted deployment.
      # The migration is safe to re-run after the schema is already there.
      cat >/tmp/repair-learner-student-user.sql <<'SQL'
ALTER TABLE "learners"
  ADD COLUMN IF NOT EXISTS "studentUserId" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_indexes
    WHERE schemaname = 'public' AND indexname = 'learners_studentUserId_key'
  ) THEN
    CREATE UNIQUE INDEX "learners_studentUserId_key"
      ON "learners"("studentUserId");
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'learners_studentUserId_fkey'
  ) THEN
    ALTER TABLE "learners"
      ADD CONSTRAINT "learners_studentUserId_fkey"
      FOREIGN KEY ("studentUserId") REFERENCES "users"("id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;
SQL
      npx prisma db execute --schema prisma/schema.prisma --file /tmp/repair-learner-student-user.sql

      # Mark SKIP2 as applied so prisma migrate deploy does not attempt to rerun
      # the raw migration.sql which lacks IF NOT EXISTS and fails when the column already exists.
      npx prisma migrate resolve --applied "${SKIP2}" >/tmp/learner-resolve-applied.log 2>&1 || true

      # 5. Repair presence-monitoring and report-engine columns in installations whose migration
      # history was baselined before this schema addition. Prisma may consider
      # the migration applied even while the physical columns are absent.
      cat >/tmp/repair-presence-monitoring.sql <<'SQL'
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ReportEngine') THEN
    CREATE TYPE "ReportEngine" AS ENUM ('LEGACY', 'NEW');
  END IF;
END $$;

ALTER TABLE "schools"
  ADD COLUMN IF NOT EXISTS "reportEngine" "ReportEngine" NOT NULL DEFAULT 'LEGACY',
  ADD COLUMN IF NOT EXISTS "reportTemplateId" TEXT;

-- eReport engine tables (20260917103000_add_ereport_engine_schema).
-- Databases whose Prisma history was baselined after that migration existed
-- record it as applied without its SQL ever running, so the tables are absent
-- while the pending report-template seed (20261228000000) expects them.
-- Idempotent: re-running on databases that already have them is a no-op.
CREATE TABLE IF NOT EXISTS "report_templates" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
  "key" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "report_templates_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "report_templates_key_key" ON "report_templates"("key");
CREATE INDEX IF NOT EXISTS "report_templates_isActive_idx" ON "report_templates"("isActive");

CREATE TABLE IF NOT EXISTS "report_snapshots" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
  "learnerId" TEXT NOT NULL,
  "term" "Term" NOT NULL,
  "academicYear" INTEGER NOT NULL,
  "templateId" TEXT NOT NULL,
  "templateVersion" INTEGER NOT NULL,
  "reportData" JSONB NOT NULL,
  "generatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "generatedBy" TEXT NOT NULL,
  CONSTRAINT "report_snapshots_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "report_snapshots" DROP COLUMN IF EXISTS "termId";
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='report_snapshots' AND column_name='term') THEN
    ALTER TABLE "report_snapshots" ADD COLUMN "term" "Term" NOT NULL DEFAULT 'TERM_1';
    ALTER TABLE "report_snapshots" ALTER COLUMN "term" DROP DEFAULT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='report_snapshots' AND column_name='academicYear') THEN
    ALTER TABLE "report_snapshots" ADD COLUMN "academicYear" INTEGER NOT NULL DEFAULT 2026;
    ALTER TABLE "report_snapshots" ALTER COLUMN "academicYear" DROP DEFAULT;
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS "report_snapshots_learnerId_term_academicYear_key"
  ON "report_snapshots"("learnerId", "term", "academicYear");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ReportEngineAction') THEN
    CREATE TYPE "ReportEngineAction" AS ENUM ('ENGINE_SWITCHED_TO_NEW','ENGINE_ROLLED_BACK_TO_LEGACY','TEMPLATE_CHANGED');
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "report_engine_audit_logs" (
  "id" TEXT NOT NULL DEFAULT (gen_random_uuid())::text,
  "schoolId" TEXT NOT NULL,
  "action" "ReportEngineAction" NOT NULL,
  "fromValue" TEXT,
  "toValue" TEXT,
  "performedBy" TEXT NOT NULL,
  "roleAtTime" TEXT NOT NULL,
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "report_engine_audit_logs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "report_engine_audit_logs_schoolId_idx" ON "report_engine_audit_logs"("schoolId");
CREATE INDEX IF NOT EXISTS "report_engine_audit_logs_performedBy_idx" ON "report_engine_audit_logs"("performedBy");
CREATE INDEX IF NOT EXISTS "report_engine_audit_logs_createdAt_idx" ON "report_engine_audit_logs"("createdAt");
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='report_engine_audit_logs_performedBy_fkey') THEN
    ALTER TABLE "report_engine_audit_logs"
      ADD CONSTRAINT "report_engine_audit_logs_performedBy_fkey"
      FOREIGN KEY ("performedBy") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "presenceConsentAcceptedAt" TIMESTAMP(3);
ALTER TABLE "schools"
  ADD COLUMN IF NOT EXISTS "presenceMonitoringEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "presenceHeartbeatMinutes" INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS "presenceStaleThresholdMinutes" INTEGER NOT NULL DEFAULT 25;
ALTER TABLE "classes"
  ADD COLUMN IF NOT EXISTS "attendanceLockExempt" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "subject_assignments"
  ADD COLUMN IF NOT EXISTS "attendanceLockExempt" BOOLEAN NOT NULL DEFAULT false;

-- 6. Repair the recurring summative-assessment week column for databases
-- whose Prisma history was baselined before the physical column existed.
-- This is deliberately idempotent: it also protects older schools where the
-- migration was recorded but its SQL never ran.
      ALTER TABLE "learners"
        ADD COLUMN IF NOT EXISTS "nationality" TEXT;

ALTER TABLE "summative_tests"
  ADD COLUMN IF NOT EXISTS "weekNumber" INTEGER NOT NULL DEFAULT 1;

DROP INDEX IF EXISTS "summative_tests_series_unique_key";

CREATE UNIQUE INDEX IF NOT EXISTS "summative_tests_series_unique_key"
  ON "summative_tests"("grade", "learningArea", "term", "academicYear", "testType", "weekNumber", "title");
SQL
      npx prisma db execute --schema prisma/schema.prisma --file /tmp/repair-presence-monitoring.sql

      # 7. Apply any pending migrations
      npx prisma migrate deploy

      # 8. Seed the KICD national curriculum catalogue.
      #
      # Reference data (Grade → Learning Area → Strand → Sub-strand → Outcome),
      # identical for every school. The seed upserts by natural key so re-running
      # it on every deploy is a no-op once populated; it only writes when the
      # catalogue is empty or a design has changed.
      #
      # Deliberately NON-FATAL: the curriculum catalogue powers formative
      # assessment's strand picker, but a seed hiccup must not roll back an
      # otherwise healthy release. Failure is logged loudly and the deploy
      # continues — the feature degrades to "no curriculum loaded" in the UI.
      if [[ "${SKIP_KICD_SEED:-0}" == "1" ]]; then
        echo "KICD catalogue seed skipped (SKIP_KICD_SEED=1)"
      else
        echo "Seeding KICD curriculum catalogue..."
        # NOTE: capture the exit status before piping. `if cmd | tail` would test
        # tail's status, not cmd's, and report a failed seed as success.
        if npx ts-node prisma/seed-kicd-curriculum.ts > /tmp/kicd-seed.log 2>&1; then
          tail -8 /tmp/kicd-seed.log
          echo "KICD catalogue seed finished"
        else
          tail -20 /tmp/kicd-seed.log
          echo "WARNING: KICD catalogue seed FAILED — formative assessment will show no curriculum."
          echo "         Re-run manually: npx ts-node prisma/seed-kicd-curriculum.ts"
        fi
      fi
REMOTE
}

restart_services() {
  local kind="$1"
  local project="${2:-}"
  local env_file="${3:-}"

  log "━━ Restart containers ━━"

  # Redis is optional in older compose files, but when present it must be
  # started before backend/frontend because backend uses it for distributed
  # cache and rate-limit state.
  if compose_with_pinned_images "${kind}" "${project}" "${env_file}" config --services \
    | grep -qx 'redis'; then
    local redis_vol="${project}_redis_data"
    if docker_cmd volume inspect "${redis_vol}" >/dev/null 2>&1; then
      log "Verifying/repairing Redis AOF for ${project}..."
      docker_cmd run --rm -v "${redis_vol}:/data" redis:7-alpine sh -c \
        'for m in /data/appendonlydir/*.manifest; do [ -f "$m" ] && echo y | redis-check-aof --fix "$m" || true; done' 2>&1 | tail -5 || true
    fi
    compose_with_pinned_images "${kind}" "${project}" "${env_file}" up -d redis || return 1
  fi

  # The backend joins an external AI network so it can reach the shared Ollama
  # host. `external: true` makes compose fail outright when the network is
  # missing, so create it here — harmless when a school has no local AI.
  local ai_net="${AI_NETWORK:-trendscore-ai}"
  if ! docker_cmd network inspect "${ai_net}" >/dev/null 2>&1; then
    log "Creating external AI network ${ai_net}..."
    docker_cmd network create "${ai_net}" >/dev/null 2>&1 || true
  fi

  if [[ "${kind}" == "main" ]]; then
    compose_with_pinned_images "${kind}" "${project}" "${env_file}" \
      up -d --no-deps --force-recreate backend frontend || return 1
    return 0
  fi

  compose_with_pinned_images "${kind}" "${project}" "${env_file}" \
    up -d --no-deps --force-recreate backend frontend
}

health_check_instance() {
  local id="$1"
  local kind="$2"
  local project="${3:-}"

  log "━━ Health check: ${id} ━━"
  local backend_container=""
  if [[ "${kind}" == "main" ]]; then
    backend_container="zawadi-backend"
  else
    backend_container="$(docker_cmd ps \
      --filter "label=com.docker.compose.project=${project}" \
      --filter "label=com.docker.compose.service=backend" \
      --format '{{.Names}}' | head -n1)"
  fi

  [[ -n "${backend_container}" ]] || { log "Backend container not found for ${id}"; return 1; }

  local port
  port="$(docker_cmd port "${backend_container}" 5000/tcp | awk -F: 'NR==1{print $NF}')"
  [[ -n "${port}" ]] || { log "Could not resolve backend port for ${backend_container}"; return 1; }

  local url="http://${HEALTH_HOST}:${port}/api/health"
  local readiness_url="http://${HEALTH_HOST}:${port}/api/schools/public/branding"
  for attempt in $(seq 1 30); do
    if body="$(curl -fsS --max-time 15 "${url}" 2>/dev/null)"; then
      if echo "${body}" | grep -q '"success":true'; then
        if readiness_body="$(curl -fsS --max-time 15 "${readiness_url}" 2>/dev/null)" \
          && echo "${readiness_body}" | grep -q '"success":true'; then
          log "OK ${url}"
          log "OK ${readiness_url}"
          return 0
        fi
        log "Health passed but school schema readiness failed: ${readiness_url}"
        return 1
      fi
      log "Unexpected health body: ${body}"
      return 1
    fi
    log "Waiting for ${url} (${attempt}/30)"
    sleep 2
  done
  log "Health check failed: ${url}"
  return 1
}

deploy_console() {
  log "━━ Console: ${CONSOLE_IMAGE} ━━"
  local console_port="${CONSOLE_PORT:-3100}"
  local console_env="${CONSOLE_ENV_FILE:-${APPS_DIR}/.env.console}"
  local console_data="${CONSOLE_DATA_DIR:-${APPS_DIR}/console-data}"
  local console_network="zawadi-console-net"
  local console_redis="zawadi-console-redis"
  local previous_image
  previous_image="$(docker_cmd inspect --format '{{.Config.Image}}' zawadi-console 2>/dev/null || true)"

  docker_cmd pull "${CONSOLE_IMAGE}"
  if ! docker_cmd network inspect "${console_network}" >/dev/null 2>&1; then
    docker_cmd network create --driver bridge "${console_network}" >/dev/null
  fi
  if ! docker_cmd inspect "${console_redis}" >/dev/null 2>&1; then
    if ! docker_cmd image inspect redis:7-alpine >/dev/null 2>&1; then
      docker_cmd pull redis:7-alpine
    fi
    docker_cmd run -d \
      --name "${console_redis}" \
      --restart always \
      --label com.zawadi.service=platform-console-cache \
      --network "${console_network}" \
      --health-cmd 'redis-cli ping' \
      --health-interval 10s \
      --health-timeout 3s \
      --health-retries 5 \
      redis:7-alpine \
      redis-server --save '' --appendonly no --maxmemory 128mb --maxmemory-policy allkeys-lru >/dev/null
  else
    docker_cmd start "${console_redis}" >/dev/null 2>&1 || true
    if ! docker_cmd inspect --format '{{json .NetworkSettings.Networks}}' "${console_redis}" | grep -q "${console_network}"; then
      docker_cmd network connect "${console_network}" "${console_redis}" >/dev/null 2>&1 || true
    fi
  fi
  local redis_ready=false
  for attempt in $(seq 1 15); do
    if [[ "$(docker_cmd exec "${console_redis}" redis-cli ping 2>/dev/null || true)" == "PONG" ]]; then
      redis_ready=true
      break
    fi
    sleep 1
  done
  [[ "${redis_ready}" == "true" ]] || fail "Platform console Redis cache did not become ready. The existing console was left running."

  run_as_root mkdir -p "${console_data}"
  docker_cmd rm -f zawadi-console >/dev/null 2>&1 || true
  docker_cmd run -d \
    --name zawadi-console \
    --restart always \
    --label com.zawadi.service=platform-console \
    --network "${console_network}" \
    --env-file "${console_env}" \
    -e CONSOLE_REDIS_URL="redis://${console_redis}:6379/0" \
    -e CONSOLE_DATA_DIR=/app/data \
    -v /var/run/docker.sock:/var/run/docker.sock \
    -v "${APPS_DIR}:${APPS_DIR}" \
    -v "${console_data}:/app/data" \
    -p "127.0.0.1:${console_port}:3100" \
    "${CONSOLE_IMAGE}"

  for attempt in $(seq 1 30); do
    if curl -fsS "http://${HEALTH_HOST}:${console_port}/health" >/dev/null 2>&1; then
      log "Console health OK :${console_port}"
      return 0
    fi
    sleep 2
  done
  log "Console health check failed on :${console_port}"
  docker_cmd logs --tail 40 zawadi-console 2>&1 || true

  if [[ -n "${previous_image}" && "${previous_image}" != "${CONSOLE_IMAGE}" ]]; then
    log "Rolling back console to ${previous_image}"
    docker_cmd rm -f zawadi-console >/dev/null 2>&1 || true
    docker_cmd run -d \
      --name zawadi-console \
      --restart always \
      --label com.zawadi.service=platform-console \
      --network "${console_network}" \
      --env-file "${console_env}" \
      -e CONSOLE_REDIS_URL="redis://${console_redis}:6379/0" \
      -e CONSOLE_DATA_DIR=/app/data \
      -v /var/run/docker.sock:/var/run/docker.sock \
      -v "${APPS_DIR}:${APPS_DIR}" \
      -v "${console_data}:/app/data" \
      -p "127.0.0.1:${console_port}:3100" \
      "${previous_image}"

    for attempt in $(seq 1 30); do
      if curl -fsS "http://${HEALTH_HOST}:${console_port}/health" >/dev/null 2>&1; then
        log "Console rollback health OK :${console_port}"
        return 1
      fi
      sleep 2
    done
    log "Console rollback health check failed on :${console_port}"
    docker_cmd logs --tail 40 zawadi-console 2>&1 || true
  fi
  return 1
}

if [[ "${DEPLOY_CONSOLE_ONLY}" == "true" ]]; then
  deploy_console || fail "Console deploy failed"
  log "SUCCESS: platform console deployed with tag ${IMAGE_TAG}"
  exit 0
fi

deploy_one() {
  local id="$1"
  local kind="$2"
  local project="${3:-}"
  local env_file="${4:-}"
  local static_dir="${5:-}"
  local public_domain="${6:-}"

  verify_target "${id}" "${kind}" "${project}" "${env_file}" || return 1
  if [[ "${DRY_RUN}" == "true" ]]; then
    log "DRY_RUN: skip backup/migrate/restart for ${id}"
    return 0
  fi
  if [[ "${kind}" == "main" ]]; then
    ensure_biometric_key_in_env "${MAIN_DIR}/.env"
  else
    ensure_biometric_key_in_env "${env_file}"
  fi
  backup_database "${id}" "${kind}" "${project}" "${env_file}" || return 1
  pull_images "${kind}" "${project}" "${env_file}" || return 1
  run_migrations "${kind}" "${project}" "${env_file}" || return 1
  restart_services "${kind}" "${project}" "${env_file}" || return 1
  publish_frontend_static "${kind}" "${static_dir}" "${public_domain}" || return 1
  health_check_instance "${id}" "${kind}" "${project}" || return 1
}

# ── Resolve targets ───────────────────────────────────────────────────────────
TARGETS_BUFFER="[]"
while IFS= read -r line; do
  [[ -n "${line}" ]] || continue
  [[ "${line}" == \{* ]] || continue
  TARGETS_BUFFER="$(jq -c --argjson row "${line}" '. + [$row]' <<< "${TARGETS_BUFFER}")"
done < <(resolve_manifest_targets)

merge_discovered_stacks

TARGET_COUNT="$(jq 'length' <<< "${TARGETS_BUFFER}")"
if [[ "${TARGET_COUNT}" -lt 1 ]]; then
  if [[ "${DEPLOY_TARGET}" == "school" ]]; then
    fail "No deployment target for school_id=${SCHOOL_ID:-<unset>}. If this site is demoschool/canary, promote Canary — Demo School (demo). Otherwise ensure ${MANIFEST_PATH} lists this id and stack zawadi-${SCHOOL_ID} exists on the host."
  fi
  fail "No deployment targets resolved for DEPLOY_TARGET=${DEPLOY_TARGET}"
fi

log "════════════════════════════════════════════════════════════"
log "Deploy plan"
log "  Target mode : ${DEPLOY_TARGET}"
log "  Image tag   : ${IMAGE_TAG}"
log "  Instances   : ${TARGET_COUNT}"
log "  Dry run     : ${DRY_RUN}"
jq -r '.[] | "  - \(.id) (\(.kind), tier=\(.tier))"' <<< "${TARGETS_BUFFER}"
log "════════════════════════════════════════════════════════════"

# Validate every selected school before any backup, migration, or restart so a
# malformed key cannot cause a partial all-schools rollout.
while IFS= read -r row; do
  kind="$(printf '%s' "${row}" | jq -r '.kind')"
  if [[ "${kind}" == "main" ]]; then
    validate_encryption_key_in_env "${MAIN_DIR}/.env"
  else
    env_file="$(printf '%s' "${row}" | jq -r '.env_file // empty')"
    validate_encryption_key_in_env "${env_file}"
  fi
done < <(jq -c '.[]' <<< "${TARGETS_BUFFER}")

FAILED=0
SUCCEEDED=0
while IFS= read -r row; do
  row="$(hydrate_stack_row "${row}")"
  id="$(printf '%s' "${row}" | jq -r '.id')"
  kind="$(printf '%s' "${row}" | jq -r '.kind')"
  project="$(printf '%s' "${row}" | jq -r '.compose_project // empty')"
  env_file="$(printf '%s' "${row}" | jq -r '.env_file // empty')"
  static_dir="$(printf '%s' "${row}" | jq -r '.static_publish_dir // empty')"
  public_domain="$(printf '%s' "${row}" | jq -r '.public_domain // empty')"
  if [[ -z "${static_dir}" && "${kind}" == "main" ]]; then
    static_dir="$(jq -r '.defaults.static_publish_dir // empty' "${MANIFEST_PATH}")"
  fi
  if [[ -z "${public_domain}" && "${kind}" == "main" ]]; then
    public_domain="$(jq -r '.defaults.public_domain // empty' "${MANIFEST_PATH}")"
  fi
  if deploy_one "${id}" "${kind}" "${project}" "${env_file}" "${static_dir}" "${public_domain}"; then
    SUCCEEDED=$((SUCCEEDED + 1))
  else
    FAILED=$((FAILED + 1))
    log "FAILED: ${id}"
  fi
done < <(jq -c '.[]' <<< "${TARGETS_BUFFER}")

if [[ "${DEPLOY_CONSOLE}" == "true" && "${DRY_RUN}" != "true" ]]; then
  deploy_console || FAILED=$((FAILED + 1))
fi

if [[ "${FAILED}" -gt 0 ]]; then
  fail "${FAILED} instance(s) failed"
fi

log "════════════════════════════════════════════════════════════"
log "SUCCESS: ${SUCCEEDED}/${TARGET_COUNT} instance(s) deployed with tag ${IMAGE_TAG}"
log "════════════════════════════════════════════════════════════"
