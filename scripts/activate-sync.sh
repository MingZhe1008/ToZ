#!/usr/bin/env bash
# On the existing ToZ host, run as root from a fresh, verified staging directory.
set -euo pipefail
base=/opt/toz-sync
candidate=$(realpath "${1:?staged app directory required}")
case "$candidate" in /opt/toz-sync/stage-*/app) ;; *) echo "Invalid stage" >&2; exit 1;; esac
live=$base/app
node=$base/node/bin/node
stamp=$(date -u +%Y%m%dT%H%M%SZ)
previous=$base/app-before-$stamp
data=/var/lib/toz-sync/sync.sqlite
backup=/var/lib/toz-sync/before-upgrade-$stamp.sqlite
test -f "$data" && test -d "$live" && test ! -L "$live" || exit 1
test ! -e "$previous" && test ! -e "$backup" || exit 1
exec 9>"$base/deploy.lock"
flock -n 9
systemctl is-active --quiet toz-sync
systemctl is-active --quiet nginx
cd "$candidate"
test -f sync-server/server.cjs
test ! -e sync-server/node_modules
# Reuse the installed pure JS dependency only when the entire locked graph matches.
"$node" - "$live" <<'NODE'
const assert=require('node:assert/strict');
const previous=require(process.argv[2]+'/sync-server/package-lock.json');
const current=require('./sync-server/package-lock.json');
const deps=lock=>Object.fromEntries(Object.entries(lock.packages).filter(([name])=>name));
assert.deepEqual(deps(current),deps(previous));
assert.equal(require(process.argv[2]+'/sync-server/node_modules/nodemailer/package.json').version,
  current.packages['node_modules/nodemailer'].version);
NODE
cp -a "$live/sync-server/node_modules" sync-server/
chown -R root:root "$candidate"
chmod -R go-w,a+rX "$candidate"
runuser -u toz-sync -- "$node" -e 'require("./sync-server/server.cjs");require("./sync-server/node_modules/nodemailer");'
version=$("$node" -p 'require("./sync-server/package.json").version')
cd "$base"
# Allow automatic code rollback only if no notebook accounts have been activated.
rollback(){
  trap - ERR
  set +e
  if test -d "$previous"; then
    systemctl stop toz-sync || exit 1
    if ! "$node" - "$data" <<'NODE'
const db=new (require('node:sqlite').DatabaseSync)(process.argv[2],{readOnly:true});
for(const table of ['notebook_accounts','books']){
  if(db.prepare("SELECT 1 FROM sqlite_master WHERE name=?").get(table)&&
     db.prepare('SELECT 1 FROM '+table+' LIMIT 1').get())process.exitCode=1;
}
db.close();
NODE
    then
      echo 'Old code rollback blocked. Keep notebook protocol protection.' >&2
      systemctl start toz-sync
      exit 1
    fi
    if test -d "$live"; then mv -T "$live" "$base/app-failed-$stamp" || exit 1; fi
    mv -T "$previous" "$live" || exit 1
  fi
  systemctl start toz-sync
  exit 1
}
trap rollback ERR
systemctl stop toz-sync
umask 077
"$node" - "$data" "$backup" <<'NODE'
const {DatabaseSync}=require('node:sqlite'),assert=require('node:assert/strict');
const db=new DatabaseSync(process.argv[2],{readOnly:true});
db.prepare('VACUUM INTO ?').run(process.argv[3]);
const copy=new DatabaseSync(process.argv[3],{readOnly:true});
assert.equal(copy.prepare('PRAGMA quick_check').get().quick_check,'ok');
for(const table of ['users','identities','documents','revisions','sessions','notebook_accounts','books','book_revisions']){
  if(['books','book_revisions'].includes(table)&&!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table))continue;
  const sql='SELECT count(*) AS n FROM '+table;
  assert.equal(copy.prepare(sql).get().n,db.prepare(sql).get().n);
}
copy.close();db.close();
NODE
echo "Backup: $backup"
mv -T "$live" "$previous"
mv -T "$candidate" "$live"
systemctl start toz-sync
curl --max-time 6 --retry 6 --retry-delay 1 --retry-connrefused -fsS http://127.0.0.1:8787/health |
  "$node" -e 'const h=JSON.parse(require("node:fs").readFileSync(0,"utf8"));if(!h.ok||h.version!==process.argv[1]||!["task-notes-v1","notebook-v1","notebook-spaces-v1"].every(c=>h.capabilities?.includes(c)))process.exit(1);' "$version"
"$node" - "$data" <<'NODE'
const db=new (require('node:sqlite').DatabaseSync)(process.argv[2],{readOnly:true});
for(const table of ['notebook_accounts','books','book_revisions'])db.prepare('SELECT user_id FROM '+table+' LIMIT 0').all();
db.close();
NODE
systemctl is-active --quiet toz-sync
trap - ERR
echo "Active: $version; previous app: $previous"
