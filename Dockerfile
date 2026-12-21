# syntax=docker/dockerfile:1.7

FROM node:22-bookworm-slim AS os-base

ARG TARGETARCH

ENV NODE_ENV=production \
  DEBIAN_FRONTEND=noninteractive \
  PIP_DISABLE_PIP_VERSION_CHECK=1 \
  PYTHONDONTWRITEBYTECODE=1 \
  MAM_OFFLINE_MODE=true \
  MAM_MODEL_CACHE_DIR=/opt/mam-models \
  MAM_MARIAN_MODEL_DIR=/opt/mam-models/marian/opus-mt-tc-big-en-tr \
  HF_HOME=/opt/mam-models/huggingface \
  HF_HUB_CACHE=/opt/mam-models/huggingface/hub \
  TRANSFORMERS_CACHE=/opt/mam-models/huggingface/transformers \
  WHISPER_MODEL_CACHE=/opt/mam-models/huggingface \
  PADDLE_PDX_CACHE_HOME=/opt/mam-models/paddle \
  PADDLE_HOME=/opt/mam-models/paddle \
  PADDLE_PDX_DISABLE_MODEL_SOURCE_CHECK=True

WORKDIR /app

RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
  --mount=type=cache,target=/var/lib/apt,sharing=locked \
  apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates wget gnupg \
  && wget -qO- https://www.postgresql.org/media/keys/ACCC4CF8.asc | gpg --dearmor -o /usr/share/keyrings/postgresql.gpg \
  && echo "deb [signed-by=/usr/share/keyrings/postgresql.gpg] http://apt.postgresql.org/pub/repos/apt bookworm-pgdg main" > /etc/apt/sources.list.d/pgdg.list \
  && apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg unzip poppler-utils antiword postgresql-client-16 restic python3 python3-pip \
  && rm -rf /var/lib/apt/lists/*

FROM os-base AS ml-deps

ARG TARGETARCH
ARG TORCH_WHEEL_INDEX_URL=https://download.pytorch.org/whl/cpu

RUN --mount=type=cache,target=/root/.cache/pip,sharing=locked \
  pip3 install --break-system-packages --retries 5 --default-timeout=300 requests faster-whisper==1.1.1 opencv-python-headless==4.10.0.84 numpy==1.26.4

RUN --mount=type=cache,target=/root/.cache/pip,sharing=locked \
  if [ -n "$TORCH_WHEEL_INDEX_URL" ]; then \
      pip3 install --break-system-packages --retries 5 --default-timeout=300 --index-url "$TORCH_WHEEL_INDEX_URL" torch==2.6.0 torchaudio==2.6.0; \
    else \
      pip3 install --break-system-packages --retries 5 --default-timeout=300 torch==2.6.0 torchaudio==2.6.0; \
    fi \
  && pip3 install --break-system-packages --retries 5 --default-timeout=300 whisperx==3.3.1

RUN --mount=type=cache,target=/root/.cache/pip,sharing=locked \
  arch="${TARGETARCH}" \
  && if [ -z "$arch" ]; then arch="$(dpkg --print-architecture 2>/dev/null || true)"; fi \
  && if [ -z "$arch" ]; then arch="$(uname -m)"; fi \
  && echo "Detected arch: $arch" \
  && if [ "$arch" = "amd64" ] || [ "$arch" = "arm64" ] || [ "$arch" = "aarch64" ]; then \
      pip3 install --break-system-packages --retries 5 --default-timeout=300 paddleocr==3.4.0 paddlepaddle==3.2.2; \
    else \
      echo "Skipping PaddleOCR install on unsupported arch: $arch"; \
    fi

FROM ml-deps AS deps

ARG INSTALL_LIBREOFFICE=false
ARG PRELOAD_ML_MODELS=false
ARG PRELOAD_PADDLE_OCR=false
ARG PRELOAD_MARIAN_TRANSLATION=false
ARG WHISPER_MODEL=small
ARG HF_TOKEN=""

RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
  --mount=type=cache,target=/var/lib/apt,sharing=locked \
  if [ "$INSTALL_LIBREOFFICE" = "true" ]; then \
      apt-get update \
      && apt-get install -y --no-install-recommends libreoffice-core libreoffice-writer libreoffice-calc libreoffice-impress fonts-dejavu fonts-liberation; \
    fi \
  && apt-get update \
  && apt-get install -y --no-install-recommends libheif-examples \
  && rm -rf /var/lib/apt/lists/*

FROM deps AS runtime

WORKDIR /app

RUN pip3 install --no-cache-dir --break-system-packages 'psycopg[binary]>=3.2,<4' sherpa-onnx==1.13.7

COPY scripts/prepare_offline_models.py ./scripts/prepare_offline_models.py

RUN mkdir -p /opt/mam-models/huggingface /opt/mam-models/paddle /opt/mam-models/marian \
  && if [ "$PRELOAD_ML_MODELS" = "true" ]; then \
      python3 scripts/prepare_offline_models.py --whisper-model "$WHISPER_MODEL" $(if [ "$PRELOAD_PADDLE_OCR" = "true" ]; then printf '%s' "--paddle-ocr"; else printf '%s' "--skip-paddle-ocr"; fi) $(if [ "$PRELOAD_MARIAN_TRANSLATION" = "true" ]; then printf '%s' "--marian-model"; fi); \
    else \
      echo "Skipping offline model preload. Set PRELOAD_ML_MODELS=true to bake model caches into the image."; \
    fi

ARG KAISHA_RUNTIME_INPUT_HASH=unknown
LABEL org.belgelik.runtime.input-hash="${KAISHA_RUNTIME_INPUT_HASH}"

FROM runtime

COPY package*.json ./
RUN --mount=type=cache,target=/root/.npm,sharing=locked \
  npm ci --omit=dev --fetch-retries=5 --fetch-retry-mintimeout=20000 --fetch-retry-maxtimeout=120000 \
  && npm cache clean --force

COPY scripts ./scripts
COPY public ./public
COPY src ./src

RUN mkdir -p /app/uploads /app/uploads/proxies /app/uploads/thumbnails /app/uploads/subtitles /app/uploads/ocr

ARG MAM_GIT_COMMIT=unknown
ARG MAM_GIT_BRANCH=unknown
ARG MAM_BUILD_DATE=unknown

ENV MAM_GIT_COMMIT=${MAM_GIT_COMMIT} \
  MAM_GIT_BRANCH=${MAM_GIT_BRANCH} \
  MAM_BUILD_DATE=${MAM_BUILD_DATE}

LABEL org.opencontainers.image.revision="${MAM_GIT_COMMIT}" \
  org.opencontainers.image.created="${MAM_BUILD_DATE}" \
  org.opencontainers.image.source_branch="${MAM_GIT_BRANCH}" \
  org.opencontainers.image.build-cache="inline-v1"

EXPOSE 3000

CMD ["npm", "start"]
