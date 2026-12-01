#!/bin/sh
set -eu

compose_file=${COMPOSE_FILE:-docker-compose.prod.yml}
env_file=${ENV_FILE:-.env.production}
candidate_image=${1:?Usage: deploy/release.sh ghcr.io/owner/dpoker@sha256:digest}
state_dir=${STATE_DIR:-.deploy}
backup_dir=${BACKUP_DIR:-backups}
mkdir -p "$state_dir" "$backup_dir"

case "$candidate_image" in
  *@sha256:*) ;;
  *) echo "Refusing mutable image reference: $candidate_image" >&2; exit 2 ;;
esac

old_image=$(sed -n 's/^DPOKER_IMAGE=//p' "$env_file" | tail -n 1)
test -n "$old_image" || { echo "DPOKER_IMAGE is missing from $env_file" >&2; exit 2; }
printf '%s\n' "$old_image" > "$state_dir/previous-image"

docker pull "$candidate_image"
docker image inspect "$candidate_image" >/dev/null

candidate_name=dpoker-candidate-$$
docker run -d --name "$candidate_name" --read-only --tmpfs /tmp \
  -e NODE_ENV=production -e PORT=3000 -e DB_PATH=/data/dpoker.db \
  -e JWT_SECRET=candidate-only-not-for-production \
  -p 127.0.0.1::3000 "$candidate_image" >/dev/null
cleanup() { docker rm -f "$candidate_name" >/dev/null 2>&1 || true; }
trap cleanup EXIT INT TERM
candidate_port=$(docker port "$candidate_name" 3000/tcp | sed 's/.*://')
i=0
until wget -q -O /dev/null "http://127.0.0.1:$candidate_port/health"; do
  i=$((i + 1)); test "$i" -lt 20 || { docker logs "$candidate_name"; exit 1; }; sleep 1
done
cleanup
trap - EXIT INT TERM

stamp=$(date +%Y%m%d-%H%M%S)
docker compose --env-file "$env_file" -f "$compose_file" exec -T dpoker node -e \
  "const D=require('better-sqlite3');const d=new D('/data/dpoker.db');d.backup('/data/pre-release-$stamp.db').then(()=>d.close())"
docker compose --env-file "$env_file" -f "$compose_file" cp \
  "dpoker:/data/pre-release-$stamp.db" "$backup_dir/dpoker-$stamp.db"

tmp_env="$env_file.tmp.$$"
sed "s|^DPOKER_IMAGE=.*|DPOKER_IMAGE=$candidate_image|" "$env_file" > "$tmp_env"
chmod 600 "$tmp_env"
mv "$tmp_env" "$env_file"

if docker compose --env-file "$env_file" -f "$compose_file" up -d --no-build --wait dpoker; then
  docker compose --env-file "$env_file" -f "$compose_file" exec -T dpoker node -e \
    "const D=require('better-sqlite3');const d=new D('/data/dpoker.db',{readonly:true});const r=d.pragma('integrity_check');d.close();if(r[0].integrity_check!=='ok')process.exit(1)"
  printf '%s\n' "$candidate_image" > "$state_dir/current-image"
  echo "Released $candidate_image"
else
  sed "s|^DPOKER_IMAGE=.*|DPOKER_IMAGE=$old_image|" "$env_file" > "$tmp_env"
  chmod 600 "$tmp_env" && mv "$tmp_env" "$env_file"
  docker compose --env-file "$env_file" -f "$compose_file" up -d --no-build --wait dpoker
  echo "Release failed; restored $old_image" >&2
  exit 1
fi
