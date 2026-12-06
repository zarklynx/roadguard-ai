// Runs the server against fake Gemini and Firebase endpoints (no keys, no network needed).
// Run from the server folder:  node --test test.js
import { test, after } from "node:test";
import assert from "node:assert";
import http from "node:http";

let seen, seenPath, seenKey, fakeVerdict, fakeStatus = 200;
const fake = http.createServer(async (req, res) => {
  let body = ""; for await (const c of req) body += c;
  res.setHeader("Content-Type", "application/json");
  if (req.url.startsWith("/v1/accounts:lookup")) {
    const tok = JSON.parse(body).idToken; const ok = tok.startsWith("good");
    res.writeHead(ok ? 200 : 400); return res.end(JSON.stringify(ok ? { users: [{ localId: tok + "-uid" }] } : { error: {} }));
  }
  if (req.url.startsWith("/v1beta/models/")) {
    seen = JSON.parse(body); seenPath = req.url; seenKey = req.headers["x-goog-api-key"];
    res.writeHead(fakeStatus);
    return res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(fakeVerdict) }] } }] }));
  }
  res.writeHead(404); res.end("{}");
});
await new Promise((r) => fake.listen(0, r));
const base = `http://localhost:${fake.address().port}`;
Object.assign(process.env, {
  GEMINI_API_KEY: "k", FIREBASE_API_KEY: "f", GEMINI_BASE_URL: base, IDENTITY_BASE_URL: base, RATE_PER_HOUR: "3",
});
delete process.env.AI_MODEL;
const { server, reloadConfig } = await import("./index.js");
reloadConfig();
await new Promise((r) => server.listen(0, r));
const url = `http://localhost:${server.address().port}/api/validate-photo`;
const img = "data:image/jpeg;base64,AAAA";
let n = 0; // a fresh user per test so rate limits do not overlap
const post = (body, token = "good" + n++) =>
  fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }) }, body: JSON.stringify(body) });

fakeVerdict = { status: "consistent", authentic: "real", confidence: 0.9, note: "ok" };
after(() => { server.close(); fake.close(); });

test("rejects missing or invalid sign-in", async () => {
  assert.equal((await post({}, null)).status, 401);
  assert.equal((await post({ kind: "complaint", images: [img], hazardType: "Pothole" }, "bad")).status, 401);
});

test("complaint: sends the image to Gemini and returns a clean verdict", async () => {
  fakeVerdict = { status: "consistent", authentic: "real", confidence: 0.93, note: "A large pothole is visible." };
  const r = await post({ kind: "complaint", images: [img], hazardType: "Pothole" });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), fakeVerdict);
  assert.match(seenPath, /^\/v1beta\/models\/gemini-3\.5-flash-lite:generateContent/);
  assert.equal(seenKey, "k");
  assert.equal(seen.contents[0].parts[0].inline_data.mime_type, "image/jpeg");
  assert.match(seen.contents[0].parts.at(-1).text, /Pothole/);
  assert.equal(seen.generationConfig.temperature, undefined); // Gemini 3.x: defaults
});

test("resolution sends both photos", async () => {
  await post({ kind: "resolution", images: [img, img], hazardType: "Pothole" });
  assert.equal(seen.contents[0].parts.filter((p) => p.inline_data).length, 2);
});

test("bad model output is normalised, never trusted", async () => {
  fakeVerdict = { status: "great", authentic: "maybe", confidence: 7, note: "" };
  const v = await (await post({ kind: "complaint", images: [img], hazardType: "Pothole" })).json();
  assert.deepEqual(v, { status: "unverified", authentic: "real", confidence: 1, note: "No details given" });
});

test("rejects bad input", async () => {
  assert.equal((await post({ kind: "complaint", images: [img], hazardType: "Alien" })).status, 400);
  assert.equal((await post({ kind: "complaint", images: ["http://evil/x.jpg"], hazardType: "Pothole" })).status, 400);
  assert.equal((await post({ kind: "complaint", images: ["data:image/gif;base64,AAAA"], hazardType: "Pothole" })).status, 400);
  assert.equal((await post({ kind: "resolution", images: [img], hazardType: "Pothole" })).status, 400);
  assert.equal((await post({ kind: "assessment", images: [img], parameter: "Potholes" })).status, 400);
});

test("model API failure becomes 502 (the app then shows 'check again')", async () => {
  fakeStatus = 500;
  assert.equal((await post({ kind: "assessment", images: [img], parameter: "Potholes", answer: "Many" })).status, 502);
  fakeStatus = 200;
});

test("Gemini rate limit becomes 429", async () => {
  fakeStatus = 429;
  assert.equal((await post({ kind: "assessment", images: [img], parameter: "Potholes", answer: "Many" })).status, 429);
  fakeStatus = 200;
});

test("rate limit per user", async () => {
  const codes = [];
  for (let i = 0; i < 4; i++) codes.push((await post({ kind: "assessment", images: [img], parameter: "Potholes", answer: "Many" }, "good-rate")).status);
  assert.deepEqual(codes, [200, 200, 200, 429]);
});