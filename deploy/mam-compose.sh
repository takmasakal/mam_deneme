#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT_DIR}"

usage() {
  cat <<'EOF'
MetMAM ana docker-compose.yml yığını için yardımcı komutlar.

Kullanım:
  ./deploy/mam-compose.sh up [-s3]
  ./deploy/mam-compose.sh stop
  ./deploy/mam-compose.sh down
  ./deploy/mam-compose.sh ps
  ./deploy/mam-compose.sh logs [servis...]

Örnek:
  ./deploy/mam-compose.sh up
  ./deploy/mam-compose.sh up -s3
EOF
}

if docker info >/dev/null 2>&1; then
  DOCKER=(docker)
elif command -v sudo >/dev/null 2>&1 && sudo docker info >/dev/null 2>&1; then
  DOCKER=(sudo docker)
else
  echo "Docker daemon'a erişilemiyor. Docker'ı başlatın veya sudo yetkisini kontrol edin." >&2
  exit 1
fi

dc() {
  "${DOCKER[@]}" compose "$@"
}

ensure_s3_credentials_key() {
  local secret_file="deploy/secrets/s3_share_credentials_key"
  mkdir -p "$(dirname "${secret_file}")"
  chmod 700 "$(dirname "${secret_file}")"
  if [[ -s "${secret_file}" ]]; then
    chmod 600 "${secret_file}"
    return
  fi
  if ! command -v openssl >/dev/null 2>&1; then
    echo "S3 kimlik bilgisi anahtarı için OpenSSL gerekli." >&2
    exit 1
  fi
  local temporary_file
  temporary_file="$(mktemp "${secret_file}.XXXXXX")"
  openssl rand -base64 32 | tr -d '\n' > "${temporary_file}"
  chmod 600 "${temporary_file}"
  mv "${temporary_file}" "${secret_file}"
  echo "S3 kimlik bilgileri için kalıcı şifreleme anahtarı oluşturuldu. Bu dosyayı silmeyin: ${secret_file}"
}

command_name="${1:-up}"
if [[ "$#" -gt 0 ]]; then shift; fi
s3_enabled=false
extra_args=()
for arg in "$@"; do
  case "${arg}" in
    -s3|--s3) s3_enabled=true ;;
    *) extra_args+=("${arg}") ;;
  esac
done

case "${command_name}" in
  up)
    if [[ "${#extra_args[@]}" -gt 0 ]]; then
      usage >&2
      exit 2
    fi
    if [[ "${s3_enabled}" == true ]]; then
      ensure_s3_credentials_key
    fi
    export S3_SHARING_ENABLED="${s3_enabled}"
    compose_files=(-f docker-compose.yml -f docker-compose.processing-workers.yml)
    # Stop an AI worker left over from older script versions. The processing
    # compose file stays included so Compose recognizes the optional service.
    dc "${compose_files[@]}" --profile processing-workers stop ai-operations-worker >/dev/null 2>&1 || true
    if [[ "${s3_enabled}" == true ]]; then
      dc "${compose_files[@]}" --profile s3-sharing build s3-share-worker
      dc "${compose_files[@]}" --profile s3-sharing up -d
      echo "MetMAM S3 paylaşımı açık."
    else
      # Stop the optional S3 worker when returning to normal mode.
      dc "${compose_files[@]}" --profile s3-sharing stop s3-share-worker >/dev/null 2>&1 || true
      dc "${compose_files[@]}" up -d
      echo "MetMAM normal modda başlatıldı; S3 paylaşımı kapalı."
    fi
    ;;
  stop)
    if [[ "${#extra_args[@]}" -gt 0 ]]; then
      dc -f docker-compose.yml -f docker-compose.processing-workers.yml --profile s3-sharing --profile processing-workers stop "${extra_args[@]}"
    else
      dc -f docker-compose.yml -f docker-compose.processing-workers.yml --profile s3-sharing --profile processing-workers stop
    fi
    ;;
  down)
    if [[ "${#extra_args[@]}" -gt 0 ]]; then
      dc -f docker-compose.yml -f docker-compose.processing-workers.yml --profile s3-sharing --profile processing-workers down "${extra_args[@]}"
    else
      dc -f docker-compose.yml -f docker-compose.processing-workers.yml --profile s3-sharing --profile processing-workers down
    fi
    ;;
  ps)
    if [[ "${#extra_args[@]}" -gt 0 ]]; then
      dc -f docker-compose.yml -f docker-compose.processing-workers.yml --profile s3-sharing --profile processing-workers ps "${extra_args[@]}"
    else
      dc -f docker-compose.yml -f docker-compose.processing-workers.yml --profile s3-sharing --profile processing-workers ps
    fi
    ;;
  logs)
    dc -f docker-compose.yml -f docker-compose.processing-workers.yml --profile s3-sharing --profile processing-workers logs -f "${extra_args[@]}"
    ;;
  -h|--help|help)
    usage
    ;;
  *)
    echo "Bilinmeyen komut: ${command_name}" >&2
    usage >&2
    exit 2
    ;;
esac
