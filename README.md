# Bot Brain (standalone site, passphrase-locked)

Repo: https://github.com/em0ryy04/bot-brain · Site: https://em0ryy04.github.io/bot-brain/ (served by `.github/workflows/pages.yml`)

Static site (plain HTML/JS + vendored Three.js r160), relative paths so it works under `/bot-brain/`.

- All bot data is published only as `data.enc.json`: AES-GCM ciphertext, key derived with PBKDF2-SHA256 (310,000 iterations, 16-byte salt, 12-byte IV). Fields: `v, alg, kdf, iterations, salt, iv, ct` (base64).
- The page shows an unlock screen. With "Remember on this device" the derived key is kept as a non-extractable CryptoKey in IndexedDB. "Lock" (in Menu on phones, in Settings on wide screens) forgets it.
- After unlock the page decrypts `data.enc.json` on load and every 60 s. The service worker never handles `data.enc.json`, so it is always fetched fresh.
- Plaintext `public/data.json` stays only on the box and is gitignored. Never commit it.

## Refresh (hourly)
```
cd /workspace/bot-brain-site
# 1. update public/data.json with each bot's real latest activity (bump "updated" and "updatedISO")
# 2. validate
python3 scripts/validate_data.py            # must print OK
# 3. encrypt (reads BRAIN_PASSPHRASE from the environment; reuses the existing salt so remembered devices keep working)
node scripts/encrypt_data.mjs               # writes public/data.enc.json
# 4. commit and push only the encrypted file
cd repo
git pull -q --rebase
cp ../public/data.enc.json data.enc.json
git add data.enc.json
git commit -qm "Refresh data" && git -c credential.helper= -c credential.helper='!gh auth git-credential' push -q origin main
# 5. verify
gh run list -R em0ryy04/bot-brain --limit 1
curl -s -o /dev/null -w "%{http_code}\n" https://em0ryy04.github.io/bot-brain/data.enc.json
```
Alternative for step 4: GitHub MCP `push_files` / `create_or_update_file` on em0ryy04/bot-brain, branch main, path `data.enc.json`.

Code changes: copy changed files from public/ into repo/ (never data.json), commit, push the same way.

## Local preview (subpath)
```
rm -rf /tmp/ghp && mkdir -p /tmp/ghp && cp -r public /tmp/ghp/bot-brain && rm -f /tmp/ghp/bot-brain/data.json
cd /tmp/ghp && python3 -m http.server 8124      # open http://localhost:8124/bot-brain/
python3 /workspace/bot-brain-site/scripts/locktest.py   # unlock / wrong-passphrase / remember / lock checks
```

## Install on a phone
iOS Safari: Share → Add to Home Screen. Android Chrome: menu → Install app.
