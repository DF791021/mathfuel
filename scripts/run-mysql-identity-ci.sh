#!/usr/bin/env bash
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == "true" && -n "${RUNNER_TEMP:-}" ]] || exit 2
dir="$(mktemp -d "$RUNNER_TEMP/mathfuel-tls.XXXXXXXX")"
container="mathfuel-tls-fixture-$RANDOM-$RANDOM"
trap 'docker rm -f "$container" >/dev/null 2>&1 || true; rm -rf "$dir"' EXIT
# Synthetic CA, leaf, and unrelated CA; no material reused outside this runner.
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=FictionalCA -addext basicConstraints=critical,CA:TRUE -keyout "$dir/ca.key" -out "$dir/ca.pem" 2>/dev/null
openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj /CN=UnrelatedCA -addext basicConstraints=critical,CA:TRUE -keyout "$dir/other-ca.key" -out "$dir/other-ca.pem" 2>/dev/null
openssl req -new -newkey rsa:2048 -nodes -subj /CN=db-good.mathfuel.test -keyout "$dir/server-key.pem" -out "$dir/server.csr" 2>/dev/null
cat > "$dir/ext.cnf" <<'EXT'
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth,clientAuth
subjectAltName=DNS:db-good.mathfuel.test
EXT
openssl x509 -req -in "$dir/server.csr" -CA "$dir/ca.pem" -CAkey "$dir/ca.key" -CAcreateserial -days 2 -extfile "$dir/ext.cnf" -out "$dir/server-cert.pem" 2>/dev/null
# Only leaf certificate/key and CA public certificate enter this disposable
# server container. All fixture material is removed at job exit.
mkdir "$dir/mount"
cp "$dir/"{ca.pem,server-key.pem,server-cert.pem} "$dir/mount/"
chmod 755 "$dir" "$dir/mount"; chmod 644 "$dir/mount/"*.pem
printf '127.0.0.1 db-good.mathfuel.test db-wrong.mathfuel.test\n' | sudo tee -a /etc/hosts >/dev/null
docker run -d --name "$container" -p 127.0.0.1:3307:3306 -v "$dir/mount:/tls:ro" \
  -e MYSQL_ROOT_PASSWORD=fictional_unused_root -e MYSQL_DATABASE=mathfuel_tls_fixture \
  -e MYSQL_USER=mf_tls_fixture -e MYSQL_PASSWORD=fixture_only_password mysql:8.4 \
  --ssl-ca=/tls/ca.pem --ssl-cert=/tls/server-cert.pem --ssl-key=/tls/server-key.pem --require-secure-transport=ON >/dev/null
for attempt in $(seq 1 60); do
  if docker exec "$container" mysqladmin --protocol=tcp -h 127.0.0.1 ping --silent >/dev/null 2>&1; then break; fi
  sleep 2
done
MATHFUEL_TLS_FIXTURE_DIR="$dir" node --import tsx scripts/verify-mysql-identity.mjs
