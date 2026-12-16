#!/bin/sh
# Создаёт короткие ссылки вида /boxing/ из index.html.
# Запуск из корня репозитория: sh tools/make-pages.sh boxing water-polo wrestling other
set -e
for d in "$@"; do
  mkdir -p "$d"
  sed -e "s|<html lang=\"ru\">|<html lang=\"ru\" data-discipline=\"$d\">|" \
      -e "s|<meta charset=\"utf-8\">|<meta charset=\"utf-8\">\n  <base href=\"../\">|" \
      index.html > "$d/index.html"
  echo "ok: $d/index.html"
done
