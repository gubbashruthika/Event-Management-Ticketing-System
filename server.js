'use strict';

/*
 * server.js - Express backend for the Event Management and Ticketing System.
 *
 * Sections:
 *   1. Setup & middleware
 *   2. Helpers & validation
 *   3. Auth routes        /api/auth/*
 *   4. Public event routes /api/events
 *   5. Booking routes     /api/bookings
 *   6. Admin routes       /api/admin/*
 *   7. Error handling & start-up
 */

const path = require('path');
const crypto = require('crypto');
const express = require('express');
const session = require('express-session');
const bcrypt = require('bcryptjs');
const db = require('./db');

const app = express();
const PORT = parseInt(process.env.PORT, 10) || 3000;

const CATEGORIES = db.CATEGORIES;
const MAX_TICKETS_PER_BOOKING = 10;
const PAYMENT_METHODS = ['card', 'upi'];
const DEMO_NOTICE = 'DEMO PAYMENT: this is a simulation. No real money was charged.';
// Used so that a login for an unknown email takes as long as one for a known email.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

/* ------------------------------------------------------------------ */
/* 1. Setup & middleware                                               */
/* ------------------------------------------------------------------ */

// The session secret signs the session cookie. Set SESSION_SECRET in your
// environment for a stable secret; otherwise a random one is made at start-up
// (logins are then forgotten whenever the server restarts - fine for a demo).
const sessionSecret = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

app.disable('x-powered-by');

// Basic security headers.
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
  );
  next();
});

app.use(express.json({ limit: '10kb' }));

app.use(
  session({
    name: 'ems.sid',
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true, // JavaScript in the page cannot read the cookie
      sameSite: 'lax', // basic protection against cross-site request forgery
      maxAge: 1000 * 60 * 60 * 2 // 2 hours
    }
  })
);

// Look up the logged-in user (if any) on every request.
app.use((req, res, next) => {
  if (req.session && req.session.userId) {
    const user = db.load().users.find((u) => u.id === req.session.userId);
    if (user) req.user = user;
  }
  next();
});

app.use(express.static(path.join(__dirname, 'public')));

/* ------------------------------------------------------------------ */
/* 2. Helpers & validation                                             */
/* ------------------------------------------------------------------ */

// Lets async route handlers pass errors to Express's error handler.
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

const str = (v) => (typeof v === 'string' ? v.trim() : '');

// Accepts 5, "5" -> 5. Anything else -> NaN.
function toInt(v) {
  if (typeof v === 'number' && Number.isInteger(v)) return v;
  if (typeof v === 'string' && /^\d{1,9}$/.test(v.trim())) return parseInt(v.trim(), 10);
  return NaN;
}

function fail(res, status, message, extra) {
  return res.status(status).json(Object.assign({ error: message }, extra));
}

function publicUser(u) {
  // Never send the password hash to the browser.
  return { id: u.id, name: u.name, email: u.email, role: u.role };
}

function isValidDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

function isValidTime(s) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
}

function eventStart(date, time) {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm);
}

function isPast(ev) {
  return eventStart(ev.date, ev.time).getTime() <= Date.now();
}

function bookedSeats(data, eventId) {
  return data.bookings
    .filter((b) => b.eventId === eventId && b.status === 'confirmed')
    .reduce((sum, b) => sum + b.quantity, 0);
}

// Event + calculated seat numbers, ready to send to the browser.
function eventView(data, ev) {
  const booked = bookedSeats(data, ev.id);
  const available = Math.max(0, ev.capacity - booked);
  return Object.assign({}, ev, {
    bookedSeats: booked,
    availableSeats: available,
    soldOut: available === 0,
    past: isPast(ev)
  });
}

function byStart(a, b) {
  return eventStart(a.date, a.time) - eventStart(b.date, b.time);
}

function newReference(data) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no confusing 0/O/1/I
  for (;;) {
    let ref = 'EVT-';
    const bytes = crypto.randomBytes(8);
    for (let i = 0; i < 8; i++) ref += alphabet[bytes[i] % alphabet.length];
    if (!data.bookings.some((b) => b.reference === ref)) return ref;
  }
}

function validateRegistration(body) {
  const errors = [];
  const name = str(body.name);
  const email = str(body.email).toLowerCase();
  const password = typeof body.password === 'string' ? body.password : '';

  if (!/^[\p{L}\p{M}][\p{L}\p{M}\s.'-]{1,59}$/u.test(name)) {
    errors.push('Name must be 2-60 characters and contain only letters, spaces, dots, apostrophes or hyphens.');
  }
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    errors.push('Please enter a valid email address.');
  }
  if (password.length < 8 || password.length > 64 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    errors.push('Password must be 8-64 characters and include at least one letter and one number.');
  }
  return { errors, name, email, password };
}

// Validates admin event input. `existing` is set when editing.
function parseEventInput(body, existing, alreadyBooked) {
  const errors = [];
  const title = str(body.title);
  const description = str(body.description);
  const category = str(body.category);
  const date = str(body.date);
  const time = str(body.time);
  const venue = str(body.venue);
  const price = toInt(body.price);
  const capacity = toInt(body.capacity);

  if (title.length < 3 || title.length > 100) errors.push('Title must be 3-100 characters.');
  if (description.length < 10 || description.length > 1000) errors.push('Description must be 10-1000 characters.');
  if (!CATEGORIES.includes(category)) errors.push('Please choose a valid category.');
  if (!isValidDate(date)) errors.push('Date must be a valid date.');
  if (!isValidTime(time)) errors.push('Time must be a valid time (HH:MM).');
  if (venue.length < 3 || venue.length > 120) errors.push('Venue must be 3-120 characters.');
  if (Number.isNaN(price) || price < 0 || price > 100000) {
    errors.push('Ticket price must be a whole number of rupees between 0 and 100000.');
  }
  if (Number.isNaN(capacity) || capacity < 1 || capacity > 100000) {
    errors.push('Seat capacity must be a whole number between 1 and 100000.');
  } else if (alreadyBooked && capacity < alreadyBooked) {
    errors.push('Seat capacity cannot be lower than the ' + alreadyBooked + ' seats already booked.');
  }

  if (!errors.length) {
    const changed = !existing || existing.date !== date || existing.time !== time;
    if (changed && eventStart(date, time).getTime() <= Date.now()) {
      errors.push('Event date and time must be in the future.');
    }
  }
  return { errors, value: { title, description, category, date, time, venue, price, capacity } };
}

function requireAuth(req, res, next) {
  if (!req.user) return fail(res, 401, 'Please log in to continue.');
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user) return fail(res, 401, 'Please log in to continue.');
  if (req.user.role !== 'admin') return fail(res, 403, 'Administrator access required.');
  next();
}

/* ------------------------------------------------------------------ */
/* 3. Auth routes                                                      */
/* ------------------------------------------------------------------ */

app.post(
  '/api/auth/register',
  wrap(async (req, res) => {
    const { errors, name, email, password } = validateRegistration(req.body || {});
    if (errors.length) return fail(res, 400, errors.join(' '), { errors });

    const passwordHash = await bcrypt.hash(password, 10); // bcrypt: salted, slow on purpose

    // Re-read the file AFTER hashing so duplicate checks use the latest data.
    const data = db.load();
    if (data.users.some((u) => u.email === email)) {
      return fail(res, 409, 'An account with this email already exists. Please log in instead.');
    }
    const user = {
      id: crypto.randomUUID(),
      name,
      email,
      passwordHash,
      role: 'user', // public registration can never create an admin
      createdAt: new Date().toISOString()
    };
    data.users.push(user);
    db.save(data);

    await new Promise((resolve, reject) => req.session.regenerate((e) => (e ? reject(e) : resolve())));
    req.session.userId = user.id;
    res.status(201).json({ message: 'Registration successful. Welcome, ' + name + '!', user: publicUser(user) });
  })
);

app.post(
  '/api/auth/login',
  wrap(async (req, res) => {
    const email = str((req.body || {}).email).toLowerCase();
    const password = typeof (req.body || {}).password === 'string' ? req.body.password : '';
    if (!email || !password) return fail(res, 400, 'Please enter your email and password.');

    const user = db.load().users.find((u) => u.email === email);
    const ok = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);
    if (!user || !ok) return fail(res, 401, 'Invalid email or password.');

    await new Promise((resolve, reject) => req.session.regenerate((e) => (e ? reject(e) : resolve())));
    req.session.userId = user.id;
    res.json({ message: 'Login successful. Welcome back, ' + user.name + '!', user: publicUser(user) });
  })
);

app.post('/api/auth/logout', (req, res, next) => {
  if (!req.session) return res.json({ message: 'Logged out.' });
  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie('ems.sid');
    res.json({ message: 'You have been logged out.' });
  });
});

app.get('/api/auth/me', (req, res) => {
  res.json({ user: req.user ? publicUser(req.user) : null });
});

/* ------------------------------------------------------------------ */
/* 4. Public event routes                                              */
/* ------------------------------------------------------------------ */

app.get('/api/categories', (req, res) => res.json({ categories: CATEGORIES }));

// GET /api/events?search=music&category=Comedy  (upcoming events only)
app.get('/api/events', (req, res) => {
  const data = db.load();
  const search = str(req.query.search).toLowerCase();
  const category = str(req.query.category);

  let list = data.events.filter((ev) => !isPast(ev));
  if (category && category !== 'All') list = list.filter((ev) => ev.category === category);
  if (search) {
    list = list.filter((ev) =>
      [ev.title, ev.description, ev.venue, ev.category].some((field) => field.toLowerCase().includes(search))
    );
  }
  list.sort(byStart);
  res.json({ events: list.map((ev) => eventView(data, ev)) });
});

app.get('/api/events/:id', (req, res) => {
  const data = db.load();
  const ev = data.events.find((e) => e.id === req.params.id);
  if (!ev) return fail(res, 404, 'Event not found.');
  res.json({ event: eventView(data, ev) });
});

/* ------------------------------------------------------------------ */
/* 5. Booking routes (logged-in users)                                 */
/* ------------------------------------------------------------------ */

// Creates a booking AND records the simulated (demo) payment in one step.
app.post('/api/bookings', requireAuth, (req, res) => {
  const body = req.body || {};
  const eventId = str(body.eventId);
  const quantity = toInt(body.quantity);
  const method = str(body.paymentMethod).toLowerCase();

  if (!eventId) return fail(res, 400, 'Please choose an event.');
  if (Number.isNaN(quantity) || quantity < 1 || quantity > MAX_TICKETS_PER_BOOKING) {
    return fail(res, 400, 'Ticket quantity must be a whole number between 1 and ' + MAX_TICKETS_PER_BOOKING + '.');
  }

  // Everything below is synchronous: load -> check -> change -> save.
  // No other request can run in between, so seats can never be oversold.
  const data = db.load();
  const ev = data.events.find((e) => e.id === eventId);
  if (!ev) return fail(res, 404, 'Event not found.');
  if (isPast(ev)) return fail(res, 400, 'This event has already started or finished. Booking is closed.');

  const amount = ev.price * quantity;
  if (amount > 0 && !PAYMENT_METHODS.includes(method)) {
    return fail(res, 400, 'Please choose a demo payment method (Card or UPI).');
  }

  const available = ev.capacity - bookedSeats(data, ev.id);
  if (available <= 0) return fail(res, 409, 'Sorry, this event is sold out.');
  if (quantity > available) {
    return fail(res, 409, 'Only ' + available + ' seat' + (available === 1 ? '' : 's') + ' left for this event. Please reduce the quantity.');
  }

  const booking = {
    id: crypto.randomUUID(),
    reference: newReference(data),
    userId: req.user.id,
    eventId: ev.id,
    // A snapshot, so history stays correct even if the event is edited later.
    eventTitle: ev.title,
    eventCategory: ev.category,
    eventDate: ev.date,
    eventTime: ev.time,
    eventVenue: ev.venue,
    unitPrice: ev.price,
    quantity,
    amount,
    status: 'confirmed',
    paymentMode: 'DEMO',
    paymentMethod: amount > 0 ? method : 'none',
    paymentStatus: amount > 0 ? 'DEMO_SUCCESS' : 'NOT_REQUIRED',
    createdAt: new Date().toISOString()
  };
  data.bookings.push(booking);
  db.save(data);

  res.status(201).json({
    message:
      amount > 0
        ? 'Booking confirmed! (Demo payment successful - no real money was charged.)'
        : 'Booking confirmed! This event is free, so no payment was needed.',
    notice: amount > 0 ? DEMO_NOTICE : null,
    booking
  });
});

app.get('/api/bookings/mine', requireAuth, (req, res) => {
  const data = db.load();
  const bookings = data.bookings
    .filter((b) => b.userId === req.user.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  res.json({ bookings });
});

app.get('/api/bookings/:reference', requireAuth, (req, res) => {
  const b = db.load().bookings.find((x) => x.reference === req.params.reference);
  // 404 (not 403) so people cannot probe for other users' booking references.
  if (!b || (b.userId !== req.user.id && req.user.role !== 'admin')) return fail(res, 404, 'Booking not found.');
  res.json({ booking: b });
});

/* ------------------------------------------------------------------ */
/* 6. Admin routes                                                     */
/* ------------------------------------------------------------------ */

const admin = express.Router();
admin.use(requireAdmin); // every route below needs an administrator

admin.get('/stats', (req, res) => {
  const data = db.load();
  const confirmed = data.bookings.filter((b) => b.status === 'confirmed');
  res.json({
    stats: {
      totalUsers: data.users.filter((u) => u.role === 'user').length,
      totalEvents: data.events.length,
      totalBookings: confirmed.length,
      ticketsSold: confirmed.reduce((s, b) => s + b.quantity, 0),
      demoRevenue: confirmed.reduce((s, b) => s + b.amount, 0)
    }
  });
});

admin.get('/events', (req, res) => {
  const data = db.load();
  res.json({ events: data.events.slice().sort(byStart).map((ev) => eventView(data, ev)) });
});

admin.post('/events', (req, res) => {
  const { errors, value } = parseEventInput(req.body || {}, null, 0);
  if (errors.length) return fail(res, 400, errors.join(' '), { errors });

  const data = db.load();
  const ev = Object.assign({ id: crypto.randomUUID() }, value, { createdAt: new Date().toISOString() });
  data.events.push(ev);
  db.save(data);
  res.status(201).json({ message: 'Event created.', event: eventView(data, ev) });
});

admin.put('/events/:id', (req, res) => {
  const data = db.load();
  const ev = data.events.find((e) => e.id === req.params.id);
  if (!ev) return fail(res, 404, 'Event not found.');

  const { errors, value } = parseEventInput(req.body || {}, ev, bookedSeats(data, ev.id));
  if (errors.length) return fail(res, 400, errors.join(' '), { errors });

  Object.assign(ev, value, { updatedAt: new Date().toISOString() });
  db.save(data);
  res.json({ message: 'Event updated.', event: eventView(data, ev) });
});

admin.delete('/events/:id', (req, res) => {
  const data = db.load();
  const index = data.events.findIndex((e) => e.id === req.params.id);
  if (index === -1) return fail(res, 404, 'Event not found.');

  if (data.bookings.some((b) => b.eventId === req.params.id && b.status === 'confirmed')) {
    return fail(res, 409, 'This event has confirmed bookings and cannot be deleted.');
  }
  data.events.splice(index, 1);
  db.save(data);
  res.json({ message: 'Event deleted.' });
});

admin.get('/bookings', (req, res) => {
  const data = db.load();
  const bookings = data.bookings
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((b) => {
      const u = data.users.find((x) => x.id === b.userId);
      return Object.assign({}, b, { userName: u ? u.name : 'Unknown', userEmail: u ? u.email : '' });
    });
  res.json({ bookings });
});

app.use('/api/admin', admin);

/* ------------------------------------------------------------------ */
/* 7. Error handling & start-up                                        */
/* ------------------------------------------------------------------ */

app.use('/api', (req, res) => fail(res, 404, 'API route not found.'));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.parse.failed') return fail(res, 400, 'Invalid JSON in request body.');
  if (err && err.type === 'entity.too.large') return fail(res, 413, 'Request body is too large.');
  console.error('Server error:', err);
  fail(res, 500, 'Something went wrong on the server. Please try again.');
});

function start() {
  // Create the database file and add sample events on the first run.
  const data = db.load();
  if (db.seedIfNeeded(data)) {
    db.save(data);
    console.log('First run: sample events added to data/db.json');
  }

  const server = app.listen(PORT, () => {
    console.log('Event Management and Ticketing System running at http://localhost:' + PORT);
    console.log('Press Ctrl + C to stop the server.');
    if (!data.users.some((u) => u.role === 'admin')) {
      console.log('No administrator yet - run "npm run setup-admin" in a second terminal.');
    }
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error('Port ' + PORT + ' is already in use. Stop the other program, or use another port:');
      console.error('  PowerShell:  $env:PORT=3001; npm start');
    } else {
      console.error('Could not start the server:', err.message);
    }
    process.exit(1);
  });
}

if (require.main === module) start();

module.exports = app;
