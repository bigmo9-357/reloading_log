#!/bin/sh
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then echo "Node.js not found. Install the LTS version from https://nodejs.org"; exit 1; fi
node --disable-warning=ExperimentalWarning server.js
