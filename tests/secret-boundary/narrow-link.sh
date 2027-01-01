#!/usr/bin/env bash
# Lab only. Change requested linker flags, never the emitted binary.
set -eu
args=()
for arg; do
  case "$arg" in
    --export-memory|--export-if-defined=__wasm_call_ctors) ;;
    *) args+=("$arg");;
  esac
done
exec "$PROBE_REAL_LD" "${args[@]}"
