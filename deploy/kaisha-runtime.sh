#!/usr/bin/env bash
# Sourced by mam-kaisha.sh; uses the same Compose environment and Docker daemon.

runtime_compose_file="docker-compose.kaisha-runtime.yml"

runtime_config() {
  dc -f "${runtime_compose_file}" config --format json | python3 -c '
import hashlib, json, pathlib, sys
services = json.load(sys.stdin)["services"]
runtime = services["kaisha-runtime"]
build = runtime["build"]
for name in ("app", "s3-share-worker"):
    if name in services and services[name]["build"]["args"].get("MAM_RUNTIME_IMAGE") != runtime["image"]:
        sys.exit(f"{name} and runtime image tags must match")
args = {k: v for k, v in build.get("args", {}).items() if k != "HF_TOKEN"}
fingerprint = hashlib.sha256(json.dumps(args, sort_keys=True).encode())
for filename in ("Dockerfile", "scripts/prepare_offline_models.py"):
    fingerprint.update(pathlib.Path(filename).read_bytes())
print(runtime["image"], fingerprint.hexdigest(), services["app"]["image"],
      services["oauth2-proxy"]["image"], sep="\t")
'
}

ensure_kaisha_runtime() {
  if ! command -v python3 >/dev/null 2>&1; then
    echo "Python 3 is required to resolve Kaisha runtime build settings." >&2
    return 1
  fi
  local config actual_hash builder_info
  # A docker-container builder cannot reliably resolve a daemon-local base image.
  KAISHA_BUILD_BUILDER="$(${DOCKER_CMD} context show)" || return 1
  builder_info="$(${DOCKER_CMD} buildx inspect "${KAISHA_BUILD_BUILDER}")" || return 1
  if ! grep -Eq '^Driver:[[:space:]]+docker[[:space:]]*$' <<< "${builder_info}"; then
    echo "Kaisha requires the Docker-driver builder for context ${KAISHA_BUILD_BUILDER}." >&2
    return 1
  fi
  config="$(runtime_config)" || return 1
  IFS=$'\t' read -r KAISHA_RUNTIME_IMAGE KAISHA_RUNTIME_INPUT_HASH KAISHA_APP_IMAGE KAISHA_OAUTH_IMAGE <<< "${config}"
  if [[ -z "${KAISHA_RUNTIME_IMAGE}" || -z "${KAISHA_RUNTIME_INPUT_HASH}" || -z "${KAISHA_APP_IMAGE}" || -z "${KAISHA_OAUTH_IMAGE}" ]]; then
    echo "Unable to resolve required Kaisha image configuration." >&2
    return 1
  fi
  actual_hash="$(${DOCKER_CMD} image inspect -f '{{ index .Config.Labels "org.belgelik.runtime.input-hash" }}' "${KAISHA_RUNTIME_IMAGE}" 2>/dev/null || true)"
  if [[ "${actual_hash}" == "${KAISHA_RUNTIME_INPUT_HASH}" && "${1:-}" != "--force" ]]; then
    echo "Runtime image is current: ${KAISHA_RUNTIME_IMAGE}; skipping OS/ML build."
  else
    echo "Runtime image missing, changed or explicitly requested: ${KAISHA_RUNTIME_IMAGE}."
    if [[ "${1:-}" == "--force" ]]; then
      dc -f "${runtime_compose_file}" build --builder "${KAISHA_BUILD_BUILDER}" --pull --no-cache --build-arg "KAISHA_RUNTIME_INPUT_HASH=${KAISHA_RUNTIME_INPUT_HASH}" kaisha-runtime || return 1
    else
      dc -f "${runtime_compose_file}" build --builder "${KAISHA_BUILD_BUILDER}" --build-arg "KAISHA_RUNTIME_INPUT_HASH=${KAISHA_RUNTIME_INPUT_HASH}" kaisha-runtime || return 1
    fi
  fi
  actual_hash="$(${DOCKER_CMD} image inspect -f '{{ index .Config.Labels "org.belgelik.runtime.input-hash" }}' "${KAISHA_RUNTIME_IMAGE}")" || return 1
  if [[ "${actual_hash}" != "${KAISHA_RUNTIME_INPUT_HASH}" ]]; then
    echo "Runtime image was not loaded with the expected build fingerprint." >&2
    return 1
  fi
  KAISHA_RUNTIME_IMAGE_ID="$(${DOCKER_CMD} image inspect -f '{{.Id}}' "${KAISHA_RUNTIME_IMAGE}")" || return 1
  [[ -n "${KAISHA_RUNTIME_IMAGE_ID}" ]] || return 1
  export KAISHA_RUNTIME_IMAGE_ID
}

image_uses_kaisha_runtime() {
  local runtime_id
  runtime_id="$(${DOCKER_CMD} image inspect -f '{{ index .Config.Labels "org.belgelik.runtime.image-id" }}' "$1" 2>/dev/null || true)"
  [[ -n "${KAISHA_RUNTIME_IMAGE_ID:-}" && "${runtime_id}" == "${KAISHA_RUNTIME_IMAGE_ID}" ]]
}
