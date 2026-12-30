"use strict";
// Executed only in the opaque sandbox. Never send a key or passphrase
// through the port. Bind each encrypted part to its role and random ID.
const Vault = (() => {
  const enc = new TextEncoder(),
    dec = new TextDecoder("utf-8", { fatal: true });
  const random = (n) => crypto.getRandomValues(new Uint8Array(n));
  const uuid = () => Array.from(random(16), (n) => n.toString(16).padStart(2, "0")).join("");
  const CHUNK = 4 * 1024 * 1024;
  const magic = "JNY01";
  const failure = (message) => {
    throw new Error(message);
  };
  async function derive(pass, salt) {
    const secret = await crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, [
      "deriveKey",
    ]);
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: new Uint8Array(salt), hash: "SHA-256", iterations: 600000 },
      secret,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  }
  async function transform(key, blob, label, reading = false, onChunk = () => {}) {
    const parts = [];
    const size = reading ? CHUNK + 28 : CHUNK;
    const count = Math.ceil(blob.size / size);
    if (!count) failure("Empty or damaged file.");
    for (let i = 0; i < count; i++) {
      onChunk();
      const bytes = new Uint8Array(await blob.slice(i * size, (i + 1) * size).arrayBuffer());
      const iv = reading ? bytes.slice(0, 12) : random(12);
      const algorithm = { name: "AES-GCM", iv, additionalData: enc.encode([label, i, count].join("/")) };
      if (reading) parts.push(await crypto.subtle.decrypt(algorithm, key, bytes.subarray(12)));
      else parts.push(iv, await crypto.subtle.encrypt(algorithm, key, bytes));
    }
    return new Blob(parts);
  }
  async function seal(data, key, salt) {
    const rev = uuid();
    const body = await transform(key, new Blob([JSON.stringify(data)]), "index/" + rev);
    return { salt, rev, body };
  }
  async function unlock(head, pass) {
    try {
      const key = await derive(pass, head.salt);
      const body = await transform(key, head.body, "index/" + head.rev, true);
      const data = JSON.parse(dec.decode(await body.arrayBuffer()));
      if (!Array.isArray(data.items) || !data.nights || !data.days) throw new Error();
      return { key, data };
    } catch {
      failure("Incorrect passphrase or damaged backup. Try again.");
    }
  }
  function backup(head, files) {
    const header = enc.encode(
      JSON.stringify({
        salt: head.salt,
        rev: head.rev,
        length: head.body.size,
        files: files.map(([id, b]) => [id, b.size]),
      }),
    );
    const length = new DataView(new ArrayBuffer(4));
    length.setUint32(0, header.length);
    return new Blob([magic, length, header, head.body, ...files.map((f) => f[1])], {
      type: "application/octet-stream",
    });
  }
  async function unpack(blob, pass) {
    const fail = () => failure("Choose a complete encrypted .pause backup.");
    if ((await blob.slice(0, 5).text()) !== magic || blob.size < 10) fail();
    let pos = 9;
    function take(n) {
      if (!Number.isSafeInteger(n) || n <= 0 || pos + n > blob.size) fail();
      pos += n;
      return blob.slice(pos - n, pos);
    }
    const length = new DataView(await blob.slice(5, 9).arrayBuffer()).getUint32(0);
    if (length > 16 * 1024 * 1024) fail();
    let meta;
    try {
      meta = JSON.parse(await take(length).text());
    } catch {
      fail();
    }
    if (!Array.isArray(meta?.salt) || meta.salt.length !== 16 || !Array.isArray(meta.files)) fail();
    const head = { rev: meta.rev, salt: meta.salt, body: take(meta.length) };
    const { key, data } = await unlock(head, pass);
    const ids = new Set(data.items.filter((item) => item.mime).map((item) => item.id));
    const files = [];
    for (const [id, n] of meta.files) {
      if (!ids.delete(id)) fail();
      const file = take(n);
      await transform(key, file, id, true);
      files.push([id, file]);
    }
    if (pos !== blob.size || ids.size) fail();
    return { head, key, data, files };
  }
  return { uuid, derive, transform, seal, unlock, backup, unpack, random };
})();
if (typeof module !== "undefined") module.exports = Vault;
