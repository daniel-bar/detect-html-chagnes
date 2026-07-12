import { readFileSync, writeFileSync, existsSync, mkdirSync } from "fs";
import { createHash } from "crypto";
import nodemailer from "nodemailer";

// ---- CONFIG ----
const URL = process.env.CHECK_URL;
const EMAIL_TO = process.env.EMAIL_TO;
const EMAIL_FROM = process.env.EMAIL_FROM;       // your Gmail address
const EMAIL_PASS = process.env.EMAIL_PASS;       // Gmail App Password (not your real password)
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

async function sendEmail(subject, text) {
  if (!EMAIL_TO || !EMAIL_FROM || !EMAIL_PASS) {
    console.log("Email env vars not set, skipping email.");
    return;
  }

  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: {
      user: EMAIL_FROM,
      pass: EMAIL_PASS,
    },
  });

  try {
    await transporter.sendMail({
      from: EMAIL_FROM,
      to: EMAIL_TO,
      subject,
      text,
    });
    console.log("Email sent.");
  } catch (e) {
    console.error("Email failed:", e.message);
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
    return; // no email on first run, nothing to compare yet
  }

  if (currentHash !== previousHash) {
    console.log("Change detected!");
    writeFileSync(HASH_FILE, currentHash);
    writeFileSync(SNAPSHOT_FILE, html);
    await sendEmail(
      `Change detected: ${URL}`,
      `The page ${URL} has changed.\n\nCheck it out: ${URL}\n\nA snapshot was committed to the repo under state/last-snapshot.html.`
    );
  } else {
    console.log("No change.");
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
