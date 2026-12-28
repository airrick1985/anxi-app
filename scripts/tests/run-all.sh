#!/bin/sh
# 平行執行全部單元測試；只列出失敗的檔案
cd "$(dirname "$0")/../.." || exit 1
ls scripts/tests/*.test.mjs scripts/tests/*.test.js functions/tests/*.test.cjs | xargs -P 6 -I{} sh -c 'node --test "{}" >/dev/null 2>&1 || echo "FAIL {}"'
