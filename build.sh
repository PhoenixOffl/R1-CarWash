#!/usr/bin/env bash
set -eux

python -m pip install -r requirements.txt
python -m playwright install chromium
python -m playwright install --list