'use strict';

/*
 * db.js - tiny JSON-file "database".
 *
 * The whole database lives in data/db.json:
 *   { meta: { seeded }, users: [], events: [], bookings: [] }
 *
 * load() reads the file, save() writes it back (via a temp file, so a crash
 * in the middle of a write can't leave a half-written db.json).
 * Node runs our request handlers one at a time, and load -> change -> save
 * happens synchronously, so two bookings can never interleave and overbook.
 */

const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, 'data', 'db.json');

const CATEGORIES = [
  'Music',
  'Technology',
  'Comedy',
  'Workshop',
  'Sports',
  'Food & Drink',
  'Arts & Culture'
];

function emptyDb() {
  return { meta: { seeded: false }, users: [], events: [], bookings: [] };
}

function save(data) {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const tmp = DB_PATH + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, DB_PATH);
}

function load() {
  let raw;
  try {
    raw = fs.readFileSync(DB_PATH, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') {
      const fresh = emptyDb();
      save(fresh);
      return fresh;
    }
    throw err;
  }
  let data;
  try {
    data = JSON.parse(raw.replace(/^﻿/, ''));
  } catch (err) {
    throw new Error('data/db.json is corrupted. Fix it or run "npm run reset" to recreate it.');
  }
  data.meta = data.meta || { seeded: false };
  data.users = Array.isArray(data.users) ? data.users : [];
  data.events = Array.isArray(data.events) ? data.events : [];
  data.bookings = Array.isArray(data.bookings) ? data.bookings : [];
  return data;
}

// ---- sample data -----------------------------------------------------------

function pad(n) {
  return String(n).padStart(2, '0');
}

// Date string (YYYY-MM-DD, local time) for "today + n days", so the sample
// events are always in the future no matter when the project is first run.
function inDays(n) {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

function sampleEvents() {
  const now = new Date().toISOString();
  const make = (title, category, description, daysAhead, time, venue, price, capacity) => ({
    id: require('crypto').randomUUID(),
    title,
    description,
    category,
    date: inDays(daysAhead),
    time,
    venue,
    price,
    capacity,
    createdAt: now
  });

  return [
    make('Sunset Sounds Music Festival', 'Music',
      'An open-air evening of live indie, fusion and electronic acts with food stalls, art installations and a glittering sunset stage.',
      12, '17:00', 'Lakeside Open Arena, Hyderabad', 1499, 300),
    make('Full Stack Dev Summit 2026', 'Technology',
      'A one-day conference on modern web development: Node.js, APIs, databases, DevOps and career talks from industry engineers.',
      20, '09:30', 'HITEX Exhibition Centre, Hyderabad', 799, 200),
    make('Stand-Up Saturday Night', 'Comedy',
      'Five of the funniest stand-up comedians in the country in one relaxed, laugh-out-loud night. Recommended for ages 16+.',
      6, '20:00', 'Laugh Factory Studio, Mumbai', 499, 120),
    make('AI & Machine Learning Hands-on Workshop', 'Workshop',
      'A practical beginner-friendly workshop: build and train your first machine learning model. Bring your laptop.',
      9, '10:00', 'Tech Hub Auditorium, Pune', 999, 60),
    make('Intro to Web Dev with Node.js', 'Workshop',
      'A small-batch workshop covering HTML, CSS, JavaScript and your first Express.js server. Limited seats.',
      4, '10:00', 'CodeLab Room 2, Bengaluru', 299, 40),
    make('City Marathon 10K Run', 'Sports',
      'A 10 km community run through the city\'s most scenic roads. T-shirt, medal and refreshments for every finisher.',
      30, '05:30', 'Necklace Road, Hyderabad', 350, 500),
    make('Street Food Carnival', 'Food & Drink',
      'Over 60 stalls serving street food from across India, live music and cooking demos. Come hungry!',
      15, '12:00', 'Central Park Grounds, New Delhi', 199, 400),
    make('Classical Evening: Sitar & Tabla', 'Arts & Culture',
      'An intimate evening of Hindustani classical music by award-winning artists in a heritage hall.',
      18, '18:30', 'Kala Academy, Panaji, Goa', 699, 150),
    make('Chef\'s Table Dinner Experience', 'Food & Drink',
      'A seven-course tasting dinner with a celebrity chef, paired with mocktails. Only 8 seats available.',
      10, '19:30', 'The Spice Atelier, Chennai', 2499, 8)
  ];
}

// Adds the sample events once (only if the database has never been seeded).
function seedIfNeeded(data) {
  if (!data.meta.seeded && data.events.length === 0) {
    data.events = sampleEvents();
    data.meta.seeded = true;
    return true;
  }
  return false;
}

function reset() {
  const data = emptyDb();
  seedIfNeeded(data);
  save(data);
  return data;
}

module.exports = { load, save, seedIfNeeded, reset, CATEGORIES, DB_PATH };

// "npm run reset"  ->  node db.js reset
if (require.main === module) {
  if (process.argv[2] === 'reset') {
    reset();
    console.log('Database reset. Sample events were added; all users and bookings were removed.');
    console.log('Next step: run "npm run setup-admin" to create the demo administrator again.');
  } else {
    console.log('Usage: node db.js reset');
  }
}
