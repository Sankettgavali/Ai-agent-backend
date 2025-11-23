// mapping_rl.js
import fs from "fs";
import path from "path";

const FILE = path.resolve("./mapping_rl.json");

function _read() {
  if (!fs.existsSync(FILE)) fs.writeFileSync(FILE, JSON.stringify({}, null, 2));
  const raw = fs.readFileSync(FILE, "utf8");
  try { return JSON.parse(raw); } catch(e) {
    console.error("mapping_rl.json corrupted, resetting.");
    fs.writeFileSync(FILE, JSON.stringify({}, null, 2));
    return {};
  }
}

function _write(obj) {
  fs.writeFileSync(FILE, JSON.stringify(obj, null, 2));
}

/**
 * ensureIntent(intent, candidates)
 * - creates intent entry if missing
 * - ensures each candidate exists with default {pulls:0,reward:0}
 */
export function ensureIntent(intent, candidates = []) {
  const db = _read();
  if (!db[intent]) db[intent] = {};
  let changed = false;
  for (const fn of candidates) {
    if (!db[intent][fn]) {
      db[intent][fn] = { pulls: 0, reward: 0 };
      changed = true;
    }
  }
  if (changed) _write(db);
  return;
}

/**
 * chooseWithUCB(intent, candidates)
 * - returns one function name from candidates using UCB1
 * - if any candidate has pulls==0 -> returns it (exploration)
 */
export function chooseWithUCB(intent, candidates = []) {
  const db = _read();

  // if intent unknown, initialize and pick a random candidate
  if (!db[intent]) {
    ensureIntent(intent, candidates);
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  const intentStats = db[intent];
  const totalPulls = Object.values(intentStats).reduce((s,v) => s + (v.pulls||0), 0);

  // exploration: prefer any untried candidate
  for (const fn of candidates) {
    if (!intentStats[fn] || intentStats[fn].pulls === 0) return fn;
  }

  // compute UCB for each candidate
  const c = 1.4; // tunable exploration factor
  let best = null;
  let bestValue = -Infinity;

  for (const fn of candidates) {
    const { pulls, reward } = intentStats[fn];
    const avg = (reward / pulls) || 0;
    const ucb = avg + c * Math.sqrt(Math.log(totalPulls + 1) / pulls);
    if (ucb > bestValue) {
      bestValue = ucb;
      best = fn;
    }
  }

  return best;
}

/**
 * updateReward(intent, funcName, reward)
 * - reward: positive (like) or negative (dislike)
 * - increments pulls and accumulates reward
 */
export function updateReward(intent, funcName, reward = 0) {
  const db = _read();
  if (!db[intent]) db[intent] = {};
  if (!db[intent][funcName]) db[intent][funcName] = { pulls: 0, reward: 0 };

  db[intent][funcName].pulls = (db[intent][funcName].pulls || 0) + 1;
  db[intent][funcName].reward = (db[intent][funcName].reward || 0) + reward;

  _write(db);
  return;
}

export function readAll() {
  return _read();
}
