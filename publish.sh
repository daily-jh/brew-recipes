#!/bin/sh
# dist/ 를 gh-pages 브랜치에 올린다. GitHub Pages 가 이 브랜치를 그대로 보여 준다.
set -eu
cd "$(dirname "$0")"
[ -z "$(git status --porcelain)" ] || { echo "커밋하지 않은 변경이 있습니다"; exit 1; }
git fetch -q origin gh-pages
tree=$(git rev-parse HEAD:dist)
commit=$(git commit-tree "$tree" -p FETCH_HEAD -m "dist 배포 ($(git rev-parse --short HEAD))")
git push origin "$commit:refs/heads/gh-pages"
