import { readFileSync, writeFileSync, existsSync, mkdirSync } from "fs";
import nodemailer from "nodemailer";
import * as cheerio from "cheerio";

// ---- CONFIG ----
const URL = process.env.CHECK_URL;
const EMAIL_TO = process.env.EMAIL_TO;
const EMAIL_FROM = process.env.EMAIL_FROM;
const EMAIL_PASS = process.env.EMAIL_PASS;
const STATE_DIR = "state";
const EVENTS_FILE = `${STATE_DIR}/events.json`;

if (!URL) {
  console.error("Missing CHECK_URL env var.");
  process.exit(1);
}

// Extract unique events by the "id" query param in ticket links.
// Each event's link appears more than once (desktop/mobile, icon link),
// so we dedupe by id and merge all distinct visible text we find for it.
function extractEvents(html) {
  const $ = cheerio.load(html);
  const map = new Map();

  $('a[href*="tickets.comedybar.net"]').each((_, el) => {
    const href = $(el).attr("href");
    if (!href) return;
    const match = href.match(/[?&]id=(\d+)/);
    if (!match) return;
    const id = match[1];
    const text = $(el).text().trim();
    if (!text) return; // skip icon-only links with no text

    if (!map.has(id)) map.set(id, new Set());
    map.get(id).add(text);
  });

  const events = {};
  for (const [id, textsSet] of map.entries()) {
    // dedupe repeated identical texts (desktop/mobile duplicates), keep order
    const texts = [...textsSet];
    events[id] = texts.join(" | ");
  }
  return events;
}

async function sendEmail(subject, text) {
  if (!EMAIL_TO || !EMAIL_FROM || !EMAIL_PASS) {
    console.log("Email env vars not set, skipping email.");
    return;
  }

  const transporter = nodemailer.createTransport({
    service: "gmail",
    auth: { user: EMAIL_FROM, pass: EMAIL_PASS },
  });

  try {
    await transporter.sendMail({ from: EMAIL_FROM, to: EMAIL_TO, subject, text });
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
  const currentEvents = extractEvents(html);
  const currentIds = Object.keys(currentEvents);
  console.log(`Found ${currentIds.length} event(s) on the page.`);

  if (!existsSync(STATE_DIR)) mkdirSync(STATE_DIR);

  let previousEvents = null;
  if (existsSync(EVENTS_FILE)) {
    previousEvents = JSON.parse(readFileSync(EVENTS_FILE, "utf-8"));
  }

  if (previousEvents === null) {
    console.log("No previous state found. Saving baseline.");
    writeFileSync(EVENTS_FILE, JSON.stringify(currentEvents, null, 2));
    return; // no email on first run
  }

  const previousIds = Object.keys(previousEvents);
  const addedIds = currentIds.filter((id) => !previousIds.includes(id));
  const removedIds = previousIds.filter((id) => !currentIds.includes(id));

  if (addedIds.length > 0 || removedIds.length > 0) {
    console.log("List change detected!");

    let body = `Event list changed on ${URL}\n\n`;

    if (addedIds.length > 0) {
      body += "ADDED:\n";
      addedIds.forEach((id) => {
        body += `+ [${id}] ${currentEvents[id]}\n`;
      });
      body += "\n";
    }

    if (removedIds.length > 0) {
      body += "REMOVED:\n";
      removedIds.forEach((id) => {
        body += `- [${id}] ${previousEvents[id]}\n`;
      });
    }

    writeFileSync(EVENTS_FILE, JSON.stringify(currentEvents, null, 2));
    await sendEmail(`Event list changed: ${URL}`, body);
  } else {
    console.log("No change in event list.");
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
