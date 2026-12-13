// Unlock screen: fetches ./data.enc.json, decrypts with a key derived from the passphrase
// (PBKDF2-SHA256 -> AES-GCM). The derived key can be remembered as a non-extractable CryptoKey in IndexedDB.
const enc = new TextEncoder(), dec = new TextDecoder();
const $ = (s) => document.querySelector(s);
const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open("brain-lock", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("k");
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function idbOp(mode, fn) {
  try {
    const db = await idb();
    return await new Promise((res, rej) => {
      const tx = db.transaction("k", mode); const req = fn(tx.objectStore("k"));
      tx.oncomplete = () => { db.close(); res(req ? req.result : undefined); };
      tx.onerror = () => { db.close(); rej(tx.error); };
    });
  } catch { return undefined; }
}
const saveKey = (k) => idbOp("readwrite", (s) => s.put(k, "key"));
const loadKey = () => idbOp("readonly", (s) => s.get("key"));
const forgetKey = () => idbOp("readwrite", (s) => s.delete("key"));

async function fetchEnc() {
  const r = await fetch("./data.enc.json?t=" + Date.now(), { cache: "no-store" });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}
async function deriveKey(pass, salt, iterations) {
  const base = await crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
}
async function decrypt(key, blob) {
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64(blob.iv) }, key, b64(blob.ct));
  return JSON.parse(dec.decode(pt));
}

let KEY = null, started = false;
window.__brainGetData = async () => decrypt(KEY, await fetchEnc());
window.__brainLock = async () => { await forgetKey(); location.reload(); };

function showLock(msg) {
  $("#lock").hidden = false;
  $("#app").style.visibility = "hidden";
  if (msg) { $("#lockmsg").textContent = msg; }
  setTimeout(() => $("#pass").focus(), 50);
}

async function start() {
  if (started) return;
  started = true;
  $("#lock").hidden = true;
  $("#app").style.visibility = "";
  await import("./app.js");
}

async function tryRemembered() {
  const k = await loadKey();
  if (!k) return false;
  try { await decrypt(k, await fetchEnc()); KEY = k; return true; } catch { return false; }
}

async function unlock(e) {
  e.preventDefault();
  const pass = $("#pass").value;
  if (!pass) return;
  const btn = $("#unlockbtn");
  btn.disabled = true; btn.textContent = "Unlocking…";
  $("#lockmsg").textContent = "";
  try {
    const blob = await fetchEnc();
    const key = await deriveKey(pass, b64(blob.salt), blob.iterations || 310000);
    try { await decrypt(key, blob); } catch { $("#lockmsg").textContent = "That passphrase didn't work. Try again."; $("#pass").select(); return; }
    KEY = key;
    $("#pass").value = "";
    if ($("#remember").checked) await saveKey(key); else await forgetKey();
    await start();
  } catch (err) {
    $("#lockmsg").textContent = "Couldn't load the data. Check your connection and try again.";
  } finally { btn.disabled = false; btn.textContent = "Unlock"; }
}

$("#lockform").addEventListener("submit", unlock);
if (!window.crypto || !crypto.subtle) {
  showLock("This browser can't decrypt here. Open the site over HTTPS.");
} else if (await tryRemembered()) {
  await start();
} else {
  showLock();
}
