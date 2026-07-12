import { readFileSync, writeFileSync, existsSync, mkdirSync } from "fs";
import { createHash } from "crypto";

// ---- CONFIG ----
const URL = process.env.CHECK_URL; // set as a GitHub Actions secret/variable
const NTFY_TOPIC = process.env.NTFY_TOPIC; // optional, for push notifications via ntfy.sh
const STATE_DIR = "state";
const HASH_FILE = `${STATE_DIR}/last-hash.txt`;
const SNAPSHOT_FILE = `${STATE_DIR}/last-snapshot.html`;

if (!URL) {
  console.error("Missing CHECK_URL env var.");
  process.exit(1);
}

function hash(content) {
  return createHash("sha256").update(content).digest("hex");
}

async function notify(message) {
  if (!NTFY_TOPIC) return;
  try {
    await fetch(`https://ntfy.sh/${NTFY_TOPIC}`, {
      method: "POST",
      body: message,
    });
  } catch (e) {
    console.error("Notify failed:", e.message);
  }
}

async function main() {
  console.log(`Fetching ${URL} ...`);
  const res = await fetch(URL, {
    headers: { "User-Agent": "Mozilla/5.0 (html-change-checker bot)" },
  });

  if (!res.ok) {
    console.error(`Fetch failed: ${res.status} ${res.statusText}`);
    process.exit(1);
  }

  const html = await res.text();
  const currentHash = hash(html);

  if (!existsSync(STATE_DIR)) mkdirSync(STATE_DIR);

  let previousHash = null;
  if (existsSync(HASH_FILE)) {
    previousHash = readFileSync(HASH_FILE, "utf-8").trim();
  }

  if (previousHash === null) {
    console.log("No previous snapshot found. Saving baseline.");
    writeFileSync(HASH_FILE, currentHash);
    writeFileSync(SNAPSHOT_FILE, html);
    return;
  }

  if (currentHash !== previousHash) {
    console.log("Change detected!");
    writeFileSync(HASH_FILE, currentHash);
    writeFileSync(SNAPSHOT_FILE, html);
    await notify(`Change detected on ${URL}`);
  } else {
    console.log("No change.");
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
