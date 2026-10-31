#!/bin/sh
set -eu

LLAMA_BUILD=b10930
LLAMA_ARCHIVE=llama-b10930-bin-ubuntu-x64.tar.gz
LLAMA_SHA256=f86ff7e5efe61e53a14663c91e2afc14c0bd74052778484369f0c6bbf5fce136
MODEL_FILE=Qwen3-4B-Q4_K_M.gguf
MODEL_SHA256=7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5
INSTALL_ROOT=/opt/llama.cpp-wickcentral
MODEL_ROOT=/var/lib/llama.cpp-wickcentral/models

if [ "$(id -u)" -ne 0 ]; then
  echo "Run this installer as root." >&2
  exit 1
fi

install -d -m 0755 "$INSTALL_ROOT/releases/$LLAMA_BUILD" "$MODEL_ROOT"

if [ ! -f "$INSTALL_ROOT/$LLAMA_ARCHIVE" ]; then
  curl -fL --retry 10 --retry-all-errors --retry-delay 5 \
    -o "$INSTALL_ROOT/$LLAMA_ARCHIVE.part" \
    "https://github.com/ggml-org/llama.cpp/releases/download/$LLAMA_BUILD/$LLAMA_ARCHIVE"
  printf '%s  %s\n' "$LLAMA_SHA256" "$INSTALL_ROOT/$LLAMA_ARCHIVE.part" | sha256sum -c -
  mv "$INSTALL_ROOT/$LLAMA_ARCHIVE.part" "$INSTALL_ROOT/$LLAMA_ARCHIVE"
fi

tar -xzf "$INSTALL_ROOT/$LLAMA_ARCHIVE" -C "$INSTALL_ROOT/releases/$LLAMA_BUILD"
SERVER_BIN=$(find "$INSTALL_ROOT/releases/$LLAMA_BUILD" -type f -name llama-server -print -quit)
if [ -z "$SERVER_BIN" ]; then
  echo "The llama.cpp archive did not contain llama-server." >&2
  exit 1
fi
ln -sfn "$(dirname "$SERVER_BIN")" "$INSTALL_ROOT/current"

if [ ! -f "$MODEL_ROOT/$MODEL_FILE" ]; then
  curl -fL --retry 10 --retry-all-errors --retry-delay 5 \
    -o "$MODEL_ROOT/$MODEL_FILE.part" \
    "https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/main/$MODEL_FILE?download=true"
  printf '%s  %s\n' "$MODEL_SHA256" "$MODEL_ROOT/$MODEL_FILE.part" | sha256sum -c -
  mv "$MODEL_ROOT/$MODEL_FILE.part" "$MODEL_ROOT/$MODEL_FILE"
fi

install -m 0644 ops/llama.cpp-wickcentral.service /etc/systemd/system/llama.cpp-wickcentral.service
systemctl daemon-reload
systemctl enable --now llama.cpp-wickcentral.service
