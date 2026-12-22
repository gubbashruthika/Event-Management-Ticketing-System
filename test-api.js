'use strict';

/*
 * test-api.js - automatic smoke test for the running server.
 *
 *   1. Start the server in one terminal:   npm start
 *   2. Make sure the admin exists:         npm run setup-admin
 *   3. In a SECOND terminal run:           npm test
 *
 * It checks registration, login, search, booking, overbooking protection,
 * admin permissions and the demo-payment wording, and prints PASS or FAIL
 * for every check.
 *
 * NOTE: the test creates a few test users and one "[TEST] ..." event with
 * bookings. When you are done, clean up with:
 *     npm run reset      (then)    npm run setup-admin
 */

const fs = require('fs');
const path = require('path');

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@example.com';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Admin@12345';

let passed = 0;
let failed = 0;
let skipped = 0;

function section(title) { console.log('\n' + title); }

function check(name, condition, detail) {
  if (condition) {
    passed++;
    console.log('  PASS  ' + name);
  } else {
    failed++;
    console.log('  FAIL  ' + name + (detail ? '   -> ' + detail : ''));
  }
}

function skip(name, why) {
  skipped++;
  console.log('  SKIP  ' + name + '   (' + why + ')');
}

// Keeps the cookies a server sets, like a browser would.
function applySetCookies(jar, setCookies) {
  jar.cookies = jar.cookies || {};
  (setCookies || []).forEach(function (line) {
    const pair = line.split(';')[0];
    const i = pair.indexOf('=');
    const name = pair.slice(0, i).trim();
    const value = pair.slice(i + 1).trim();
    if (!value || /expires=thu, 01 jan 1970/i.test(line)) delete jar.cookies[name];
    else jar.cookies[name] = value;
  });
  jar.cookie = Object.keys(jar.cookies).map(function (k) { return k + '=' + jar.cookies[k]; }).join('; ');
}

// Real HTTP transport (used by "npm test").
function liveRequest() {
  return async function request(method, url, body, jar) {
    const headers = { 'Content-Type': 'application/json' };
    if (jar && jar.cookie) headers.Cookie = jar.cookie;
    const res = await fetch(BASE + url, {
      method: method,
      headers: headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      redirect: 'manual'
    });
    if (jar && res.headers.getSetCookie) applySetCookies(jar, res.headers.getSetCookie());
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) { /* not JSON */ }
    return { status: res.status, json: json, text: text };
  };
}

function futureDate(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  const p = function (n) { return String(n).padStart(2, '0'); };
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

async function runChecks(request, options) {
  const opts = options || {};
  const stamp = Date.now().toString(36);
  const email1 = 'student1.' + stamp + '@example.com';
  const email2 = 'student2.' + stamp + '@example.com';
  const password = 'Passw0rd1';
  const user = {}; const user2 = {}; const admin = {}; const guest = {};

  /* ---------------- Homepage & events ---------------- */
  section('Homepage and event list');
  let r = await request('GET', '/');
  check('Homepage loads (HTTP 200) and contains the site name', r.status === 200 && /EventPass/.test(r.text || ''), 'status ' + r.status);

  r = await request('GET', '/api/events');
  const events = (r.json && r.json.events) || [];
  check('GET /api/events returns 200 and a list', r.status === 200 && Array.isArray(r.json && r.json.events), 'status ' + r.status);
  check('At least one upcoming event is listed', events.length > 0, 'run "npm run reset" if the database was emptied');
  const first = events[0] || {};
  check('Event has title, category, date, time, venue, price and seats',
    ['title', 'category', 'date', 'time', 'venue', 'price', 'availableSeats'].every(function (k) { return first[k] !== undefined; }));

  /* ---------------- Search & filter ---------------- */
  section('Search and category filter');
  if (first.title) {
    r = await request('GET', '/api/events?search=' + encodeURIComponent(first.title));
    check('Search by event name finds that event', r.status === 200 && r.json.events.some(function (e) { return e.id === first.id; }));
    r = await request('GET', '/api/events?search=' + encodeURIComponent(first.title.toUpperCase()));
    check('Search ignores upper/lower case', r.json.events.some(function (e) { return e.id === first.id; }));
    r = await request('GET', '/api/events?category=' + encodeURIComponent(first.category));
    check('Category filter returns only that category',
      r.json.events.length > 0 && r.json.events.every(function (e) { return e.category === first.category; }));
  }
  r = await request('GET', '/api/events?search=zzzxqjnotanevent');
  check('Search with no match returns an empty list', r.status === 200 && r.json.events.length === 0);

  /* ---------------- Registration & login ---------------- */
  section('Registration, login and logout');
  r = await request('POST', '/api/auth/register', { name: 'Test Student', email: email1, password: password }, user);
  check('Register a new user (201)', r.status === 201, 'status ' + r.status + ' ' + JSON.stringify(r.json));
  check('Response never contains password or hash', r.json && r.json.user && !('password' in r.json.user) && !('passwordHash' in r.json.user) && !/\$2[aby]\$/.test(r.text));
  check('Public registration creates a normal user, not an admin', r.json && r.json.user && r.json.user.role === 'user');

  r = await request('POST', '/api/auth/register', { name: 'Test Student', email: email1.toUpperCase(), password: password }, {});
  check('Duplicate email is rejected (409), even in capital letters', r.status === 409, 'status ' + r.status);
  r = await request('POST', '/api/auth/register', { name: 'X', email: 'not-an-email', password: 'short' }, {});
  check('Invalid name / email / password are rejected (400)', r.status === 400, 'status ' + r.status);
  r = await request('POST', '/api/auth/register', { name: 'Test Student', email: 'weak.' + stamp + '@example.com', password: 'onlyletters' }, {});
  check('Password without a number is rejected (400)', r.status === 400, 'status ' + r.status);
  r = await request('POST', '/api/auth/register', { name: '<script>alert(1)</script>', email: 'xss.' + stamp + '@example.com', password: password }, {});
  check('Name containing HTML tags is rejected (400)', r.status === 400, 'status ' + r.status);

  r = await request('GET', '/api/auth/me', undefined, user);
  check('Registration logs the user in (/api/auth/me shows the user)', r.json && r.json.user && r.json.user.email === email1.toLowerCase());

  r = await request('POST', '/api/auth/logout', {}, user);
  check('Logout works (200)', r.status === 200, 'status ' + r.status);
  r = await request('GET', '/api/auth/me', undefined, user);
  check('After logout /api/auth/me shows no user', r.json && r.json.user === null);

  r = await request('POST', '/api/auth/login', { email: email1, password: 'WrongPass9' }, {});
  check('Wrong password is rejected (401)', r.status === 401, 'status ' + r.status);
  r = await request('POST', '/api/auth/login', { email: 'nobody.' + stamp + '@example.com', password: password }, {});
  check('Unknown email is rejected (401)', r.status === 401, 'status ' + r.status);
  r = await request('POST', '/api/auth/login', { email: email1, password: password }, user);
  check('Correct credentials log in (200)', r.status === 200 && r.json.user && r.json.user.email === email1.toLowerCase(), 'status ' + r.status);

  r = await request('POST', '/api/auth/register', { name: 'Second Student', email: email2, password: password }, user2);
  check('Register a second user', r.status === 201);

  /* ---------------- Permissions ---------------- */
  section('Access control');
  r = await request('POST', '/api/bookings', { eventId: first.id, quantity: 1, paymentMethod: 'card' }, guest);
  check('Booking while logged out is rejected (401)', r.status === 401, 'status ' + r.status);
  r = await request('GET', '/api/admin/stats', undefined, guest);
  check('Admin stats while logged out is rejected (401)', r.status === 401, 'status ' + r.status);
  r = await request('GET', '/api/admin/stats', undefined, user);
  check('Normal user cannot read admin stats (403)', r.status === 403, 'status ' + r.status);
  r = await request('POST', '/api/admin/events', { title: 'Hack' }, user);
  check('Normal user cannot create events (403)', r.status === 403, 'status ' + r.status);
  r = await request('PUT', '/api/admin/events/' + first.id, { title: 'Hack' }, user);
  check('Normal user cannot edit events (403)', r.status === 403, 'status ' + r.status);
  r = await request('DELETE', '/api/admin/events/' + first.id, undefined, user);
  check('Normal user cannot delete events (403)', r.status === 403, 'status ' + r.status);
  r = await request('GET', '/api/admin/bookings', undefined, user);
  check('Normal user cannot list all bookings (403)', r.status === 403, 'status ' + r.status);

  /* ---------------- Admin ---------------- */
  section('Administrator: event management');
  r = await request('POST', '/api/auth/login', { email: ADMIN_EMAIL, password: ADMIN_PASSWORD }, admin);
  const adminOk = r.status === 200 && r.json.user && r.json.user.role === 'admin';
  check('Admin can log in with the demo credentials', adminOk, 'status ' + r.status + ' - did you run "npm run setup-admin"?');

  let testEvent = null;
  const eventBody = {
    title: '[TEST] Smoke Test Concert', description: 'Created by test-api.js to check booking rules.',
    category: 'Music', date: futureDate(30), time: '19:00', venue: 'Test Hall, Hyderabad', price: 500, capacity: 3
  };

  if (!adminOk) {
    skip('Admin create / edit / delete / booking tests', 'admin login failed');
  } else {
    r = await request('GET', '/api/admin/stats', undefined, admin);
    check('Admin stats include users, events, bookings and tickets sold',
      r.status === 200 && ['totalUsers', 'totalEvents', 'totalBookings', 'ticketsSold'].every(function (k) { return typeof r.json.stats[k] === 'number'; }));
    const statsBefore = r.json.stats;

    r = await request('POST', '/api/admin/events', Object.assign({}, eventBody, { date: '2020-01-01' }), admin);
    check('Event with a past date is rejected (400)', r.status === 400, 'status ' + r.status);
    r = await request('POST', '/api/admin/events', Object.assign({}, eventBody, { price: -5 }), admin);
    check('Event with a negative price is rejected (400)', r.status === 400, 'status ' + r.status);
    r = await request('POST', '/api/admin/events', Object.assign({}, eventBody, { category: 'Nonsense' }), admin);
    check('Event with an unknown category is rejected (400)', r.status === 400, 'status ' + r.status);

    r = await request('POST', '/api/admin/events', eventBody, admin);
    check('Admin can create an event (201)', r.status === 201 && r.json.event && r.json.event.id, 'status ' + r.status + ' ' + JSON.stringify(r.json));
    testEvent = r.json && r.json.event;

    if (testEvent) {
      check('New event shows 3 available seats', testEvent.availableSeats === 3);
      r = await request('GET', '/api/events?search=' + encodeURIComponent('[TEST] Smoke'), undefined, guest);
      check('New event appears in the public list', r.json.events.some(function (e) { return e.id === testEvent.id; }));

      r = await request('PUT', '/api/admin/events/' + testEvent.id, Object.assign({}, eventBody, { price: 600, title: '[TEST] Smoke Test Concert (edited)' }), admin);
      check('Admin can edit an event (200)', r.status === 200 && r.json.event.price === 600 && /edited/.test(r.json.event.title), 'status ' + r.status);
      r = await request('PUT', '/api/admin/events/does-not-exist', eventBody, admin);
      check('Editing a missing event returns 404', r.status === 404, 'status ' + r.status);
    }
  }

  /* ---------------- Booking ---------------- */
  section('Ticket booking, demo payment and overbooking');
  if (!testEvent) {
    skip('Booking tests', 'no test event could be created');
  } else {
    const book = function (qty, method, jar, eventId) {
      return request('POST', '/api/bookings', { eventId: eventId || testEvent.id, quantity: qty, paymentMethod: method }, jar || user);
    };

    r = await book(0, 'card');
    check('Quantity 0 is rejected (400)', r.status === 400, 'status ' + r.status);
    r = await book(11, 'card');
    check('Quantity above the limit (11) is rejected (400)', r.status === 400, 'status ' + r.status);
    r = await book('abc', 'card');
    check('Non-numeric quantity is rejected (400)', r.status === 400, 'status ' + r.status);
    r = await book(1.5, 'card');
    check('Fractional quantity is rejected (400)', r.status === 400, 'status ' + r.status);
    r = await book(1, 'bitcoin');
    check('Unknown payment method is rejected (400)', r.status === 400, 'status ' + r.status);
    r = await book(1, 'card', user, 'no-such-event');
    check('Booking a missing event returns 404', r.status === 404, 'status ' + r.status);

    r = await book(2, 'card');
    const b1 = r.json && r.json.booking;
    check('Booking 2 tickets succeeds (201)', r.status === 201 && b1, 'status ' + r.status + ' ' + JSON.stringify(r.json));
    if (b1) {
      check('Booking reference looks like EVT-XXXXXXXX', /^EVT-[A-Z2-9]{8}$/.test(b1.reference), b1.reference);
      check('Amount = price x quantity (600 x 2 = 1200)', b1.amount === 1200, String(b1.amount));
      check('Confirmation contains event title, date, venue and quantity', b1.eventTitle && b1.eventDate && b1.eventVenue && b1.quantity === 2);
      check('Payment is stored as DEMO / DEMO_SUCCESS', b1.paymentMode === 'DEMO' && b1.paymentStatus === 'DEMO_SUCCESS');
      check('Response says the payment is a demo and no real money was charged',
        /no real money/i.test(r.json.message) && /simulat|demo/i.test(r.json.notice || ''), r.json.message);
    }

    r = await request('GET', '/api/events/' + testEvent.id);
    check('Available seats dropped from 3 to 1', r.json.event.availableSeats === 1, 'seats ' + r.json.event.availableSeats);

    r = await book(2, 'upi');
    check('Booking more tickets than are left is rejected (409) - no overbooking', r.status === 409, 'status ' + r.status + ' ' + JSON.stringify(r.json));
    r = await request('GET', '/api/events/' + testEvent.id);
    check('Seats unchanged after the failed booking (still 1)', r.json.event.availableSeats === 1);

    r = await book(1, 'upi', user2);
    check('Second user books the last seat via UPI (201)', r.status === 201, 'status ' + r.status);
    const b2 = r.json && r.json.booking;
    r = await request('GET', '/api/events/' + testEvent.id);
    check('Event is now sold out (0 seats, soldOut = true)', r.json.event.availableSeats === 0 && r.json.event.soldOut === true);
    r = await book(1, 'card');
    check('Booking a sold-out event is rejected (409)', r.status === 409, 'status ' + r.status);

    section('Booking history');
    r = await request('GET', '/api/bookings/mine', undefined, user);
    check('My bookings lists the booking made above',
      r.status === 200 && b1 && r.json.bookings.some(function (b) { return b.reference === b1.reference; }));
    check('My bookings only shows my own bookings', b2 && !r.json.bookings.some(function (b) { return b.reference === b2.reference; }));
    if (b1) {
      r = await request('GET', '/api/bookings/' + b1.reference, undefined, user);
      check('Owner can open the booking confirmation (200)', r.status === 200 && r.json.booking.reference === b1.reference);
      r = await request('GET', '/api/bookings/' + b1.reference, undefined, user2);
      check("Another user cannot open someone else's booking (404)", r.status === 404, 'status ' + r.status);
    }

    if (adminOk) {
      section('Administrator: stats, edit and delete rules');
      r = await request('GET', '/api/admin/stats', undefined, admin);
      check('Admin stats count the new bookings and tickets', r.json.stats.totalBookings >= 2 && r.json.stats.ticketsSold >= 3);
      r = await request('GET', '/api/admin/bookings', undefined, admin);
      check('Admin can list all bookings with customer details', r.status === 200 && r.json.bookings.length >= 2 && !!r.json.bookings[0].userEmail);

      r = await request('PUT', '/api/admin/events/' + testEvent.id, Object.assign({}, eventBody, { capacity: 2 }), admin);
      check('Capacity cannot be set below the seats already sold (400)', r.status === 400, 'status ' + r.status);
      r = await request('DELETE', '/api/admin/events/' + testEvent.id, undefined, admin);
      check('Event with confirmed bookings cannot be deleted (409)', r.status === 409, 'status ' + r.status);

      r = await request('POST', '/api/admin/events', Object.assign({}, eventBody, { title: '[TEST] Deletable Event' }), admin);
      const tmp = r.json && r.json.event;
      check('Create a second test event', r.status === 201 && tmp);
      if (tmp) {
        r = await request('DELETE', '/api/admin/events/' + tmp.id, undefined, admin);
        check('Admin can delete an event with no bookings (200)', r.status === 200, 'status ' + r.status);
        r = await request('GET', '/api/events/' + tmp.id);
        check('Deleted event is gone (404)', r.status === 404, 'status ' + r.status);
      }
    }
  }

  /* ---------------- Demo payment wording & storage ---------------- */
  section('Demo payment wording and password storage');
  r = await request('GET', '/app.js');
  check('Checkout page text says the payment is simulated', /simulated payment/i.test(r.text || ''));
  check('Checkout page text says no real money is charged', /No real money/i.test(r.text || ''));
  check('Frontend escapes user text before showing it (esc function present)', /function esc\(/.test(r.text || ''));
  check('Frontend never sends card details to the server (only eventId, quantity, paymentMethod)',
    /body: \{ eventId: ev\.id, quantity: qty, paymentMethod: method \}/.test(r.text || ''));

  const dbFile = opts.dbFile || path.join(__dirname, 'data', 'db.json');
  if (fs.existsSync(dbFile)) {
    const raw = fs.readFileSync(dbFile, 'utf8');
    const db = JSON.parse(raw);
    check('db.json does not contain any plain-text password', !raw.includes(password));
    check('All stored passwords are bcrypt hashes', db.users.length > 0 && db.users.every(function (u) { return /^\$2[aby]\$/.test(u.passwordHash); }));
  } else {
    skip('db.json password checks', 'data/db.json not found next to this script');
  }

  return { passed: passed, failed: failed, skipped: skipped };
}

function summary() {
  console.log('\n----------------------------------------');
  console.log('Passed: ' + passed + '   Failed: ' + failed + '   Skipped: ' + skipped);
  console.log('----------------------------------------');
  if (failed === 0) console.log('All checks passed. Remember: npm run reset && npm run setup-admin to clean up test data.');
}

module.exports = { runChecks, applySetCookies, summary };

if (require.main === module) {
  console.log('Testing the server at ' + BASE);
  runChecks(liveRequest())
    .then(function () { summary(); process.exit(failed ? 1 : 0); })
    .catch(function (err) {
      console.error('\nCould not run the tests: ' + err.message);
      console.error('Is the server running? Start it with "npm start" in another terminal.');
      process.exit(1);
    });
}
