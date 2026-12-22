'use strict';

/*
 * app.js - the whole frontend (plain JavaScript, no framework).
 *
 * How it works:
 *   - It is a single page. The address after "#" (e.g. #/event/123) decides
 *     which "page" function draws into <main id="app">.
 *   - Every call to the server goes through api().
 *   - Everything that came from the server or a user is passed through esc()
 *     before it is put into HTML, so text can never run as code (XSS safety).
 */
(function () {
  const app = document.getElementById('app');
  const siteNav = document.getElementById('siteNav');
  const navToggle = document.getElementById('navToggle');
  const toastBox = document.getElementById('toasts');

  const state = {
    user: null,
    categories: ['Music', 'Technology', 'Comedy', 'Workshop', 'Sports', 'Food & Drink', 'Arts & Culture'],
    filters: { search: '', category: 'All' },
    next: null // where to go after logging in
  };

  const ICONS = {
    'Music': '\u{1F3B5}',
    'Technology': '\u{1F4BB}',
    'Comedy': '\u{1F3A4}',
    'Workshop': '\u{1F6E0}️',
    'Sports': '\u{1F3C3}',
    'Food & Drink': '\u{1F35C}',
    'Arts & Culture': '\u{1F3A8}'
  };

  let routeToken = 0; // lets a slow page ignore its result if the user already moved on

  /* ------------------------------------------------------------------ */
  /* Small helpers                                                       */
  /* ------------------------------------------------------------------ */

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  const $ = function (sel, root) { return (root || document).querySelector(sel); };

  function inr(n) {
    return Number(n) === 0 ? 'Free' : '₹' + Number(n).toLocaleString('en-IN');
  }

  function fmtDate(s) {
    const p = s.split('-').map(Number);
    return new Date(p[0], p[1] - 1, p[2]).toLocaleDateString('en-IN', {
      weekday: 'short', day: 'numeric', month: 'short', year: 'numeric'
    });
  }

  function dayAndMonth(s) {
    const p = s.split('-').map(Number);
    const d = new Date(p[0], p[1] - 1, p[2]);
    return { day: d.getDate(), month: d.toLocaleDateString('en-IN', { month: 'short' }) };
  }

  function fmtTime(t) {
    const p = t.split(':').map(Number);
    const suffix = p[0] >= 12 ? 'PM' : 'AM';
    const h = p[0] % 12 || 12;
    return h + ':' + String(p[1]).padStart(2, '0') + ' ' + suffix;
  }

  function fmtDateTime(iso) {
    return new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  }

  function todayStr() {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function catClass(category) {
    return 'cat-' + String(category).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  }

  function iconFor(category) {
    return ICONS[category] || '\u{1F39F}️';
  }

  function payLabel(b) {
    if (b.paymentStatus === 'NOT_REQUIRED') return 'Free event - no payment needed';
    return 'Demo payment successful (' + (b.paymentMethod === 'upi' ? 'UPI' : 'Card') + ') - no real money charged';
  }

  function seatsInfo(ev) {
    if (ev.past) return { text: 'Event started', cls: 'none' };
    if (ev.soldOut) return { text: 'Sold out', cls: 'none' };
    if (ev.availableSeats <= 10) return { text: 'Only ' + ev.availableSeats + ' left', cls: 'low' };
    return { text: ev.availableSeats + ' seats left', cls: '' };
  }

  /* ------------------------------------------------------------------ */
  /* Talking to the server                                               */
  /* ------------------------------------------------------------------ */

  async function api(path, options) {
    const opts = options || {};
    let res;
    try {
      res = await fetch('/api' + path, {
        method: opts.method || 'GET',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: opts.body ? JSON.stringify(opts.body) : undefined
      });
    } catch (e) {
      throw new Error('Cannot reach the server. Check that it is still running in your terminal.');
    }
    let data = {};
    try { data = await res.json(); } catch (e) { /* empty body */ }
    if (!res.ok) {
      const err = new Error(data.error || 'Something went wrong. Please try again.');
      err.status = res.status;
      throw err;
    }
    return data;
  }

  /* ------------------------------------------------------------------ */
  /* Toast messages                                                      */
  /* ------------------------------------------------------------------ */

  function toast(message, type) {
    const el = document.createElement('div');
    el.className = 'toast' + (type === 'error' ? ' error' : '');
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');
    const p = document.createElement('p');
    p.textContent = message;
    const close = document.createElement('button');
    close.type = 'button';
    close.setAttribute('aria-label', 'Dismiss message');
    close.textContent = '×';
    close.addEventListener('click', function () { el.remove(); });
    el.append(p, close);
    toastBox.appendChild(el);
    setTimeout(function () { el.remove(); }, type === 'error' ? 8000 : 5000);
  }

  /* ------------------------------------------------------------------ */
  /* Navigation bar                                                      */
  /* ------------------------------------------------------------------ */

  function renderNav() {
    const u = state.user;
    const cur = location.hash || '#/';
    const link = function (href, label) {
      return '<a href="' + href + '"' + (cur === href ? ' aria-current="page"' : '') + '>' + label + '</a>';
    };
    let html = link('#/', 'Events');
    if (u) {
      html += link('#/bookings', 'My bookings');
      if (u.role === 'admin') html += link('#/admin', 'Admin dashboard');
      html += '<span class="nav-user">Hi, ' + esc(u.name.split(' ')[0]) + '</span>';
      html += '<button type="button" class="btn btn-ghost btn-sm" id="logoutBtn">Log out</button>';
    } else {
      html += link('#/login', 'Log in');
      html += '<a class="btn btn-accent btn-sm" href="#/register">Sign up</a>';
    }
    siteNav.innerHTML = html;
    const logoutBtn = $('#logoutBtn');
    if (logoutBtn) logoutBtn.addEventListener('click', logout);
  }

  navToggle.addEventListener('click', function () {
    const open = siteNav.classList.toggle('open');
    navToggle.setAttribute('aria-expanded', String(open));
    navToggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  });

  async function logout() {
    try {
      await api('/auth/logout', { method: 'POST' });
      state.user = null;
      renderNav();
      toast('You have been logged out.');
      location.hash = '#/';
    } catch (e) {
      toast(e.message, 'error');
    }
  }

  /* ------------------------------------------------------------------ */
  /* Reusable HTML pieces                                                */
  /* ------------------------------------------------------------------ */

  function ticketCard(ev) {
    const d = dayAndMonth(ev.date);
    const seats = seatsInfo(ev);
    const href = '#/event/' + encodeURIComponent(ev.id);
    return (
      '<article class="ticket ' + catClass(ev.category) + '">' +
        '<a class="ticket-visual" href="' + href + '" tabindex="-1" aria-hidden="true">' +
          '<span class="ticket-date"><b>' + d.day + '</b><span>' + esc(d.month) + '</span></span>' +
          '<span class="ticket-icon">' + iconFor(ev.category) + '</span>' +
          '<span class="ticket-cat">' + esc(ev.category) + '</span>' +
        '</a>' +
        '<div class="ticket-body">' +
          '<h3><a href="' + href + '">' + esc(ev.title) + '</a></h3>' +
          '<p class="ticket-line">' + esc(fmtDate(ev.date)) + ', ' + esc(fmtTime(ev.time)) + '</p>' +
          '<p class="ticket-line">' + esc(ev.venue) + '</p>' +
          '<div class="ticket-foot">' +
            '<div class="ticket-foot-row"><span class="price">' + esc(inr(ev.price)) + '</span>' +
            '<span class="seats ' + seats.cls + '">' + esc(seats.text) + '</span></div>' +
            '<progress max="' + ev.capacity + '" value="' + ev.bookedSeats + '" aria-label="Seats booked: ' + ev.bookedSeats + ' of ' + ev.capacity + '"></progress>' +
          '</div>' +
        '</div>' +
      '</article>'
    );
  }

  function errorPanel(message) {
    app.innerHTML =
      '<div class="container page"><div class="panel empty">' +
      '<h3>We could not load this page</h3><p>' + esc(message) + '</p>' +
      '<a class="btn btn-primary" href="#/">Back to events</a></div></div>';
  }

  /* ------------------------------------------------------------------ */
  /* Page: home (hero + event list + search + filter)                    */
  /* ------------------------------------------------------------------ */

  async function homePage(token) {
    const f = state.filters;
    const chips = ['All'].concat(state.categories).map(function (c) {
      return '<button type="button" class="chip" data-cat="' + esc(c) + '" aria-pressed="' + (f.category === c) + '">' + esc(c) + '</button>';
    }).join('');

    app.innerHTML =
      '<section class="hero"><div class="container hero-grid">' +
        '<div class="hero-copy">' +
          '<h1>Book tickets to live events across India</h1>' +
          '<p class="lead">Search concerts, workshops, comedy nights and more. Pick your seats and get a booking reference in seconds.</p>' +
          '<form class="search" role="search" id="searchForm">' +
            '<label class="sr-only" for="searchInput">Search events</label>' +
            '<input id="searchInput" type="search" placeholder="Search by name, venue or keyword" autocomplete="off" maxlength="80" value="' + esc(f.search) + '">' +
            '<button class="btn btn-accent" type="submit">Search</button>' +
          '</form>' +
          '<div class="chips" id="chips" role="group" aria-label="Filter by category">' + chips + '</div>' +
        '</div>' +
        '<div class="hero-art" aria-hidden="true">' +
          '<div class="art-ticket cat-music a1"><span>' + ICONS['Music'] + '</span><b>Admit one</b></div>' +
          '<div class="art-ticket cat-technology a2"><span>' + ICONS['Technology'] + '</span><b>Admit one</b></div>' +
          '<div class="art-ticket cat-food-drink a3"><span>' + ICONS['Food & Drink'] + '</span><b>Admit one</b></div>' +
        '</div>' +
      '</div></section>' +
      '<section class="container section" aria-labelledby="listTitle">' +
        '<div class="section-head"><h2 id="listTitle">Upcoming events</h2><p class="muted" id="resultCount" aria-live="polite"></p></div>' +
        '<div class="grid" id="grid"><p class="loading">Loading events&hellip;</p></div>' +
      '</section>';

    const input = $('#searchInput');
    let timer = null;
    input.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(function () { f.search = input.value.trim(); loadEvents(); }, 250);
    });
    $('#searchForm').addEventListener('submit', function (e) {
      e.preventDefault();
      clearTimeout(timer);
      f.search = input.value.trim();
      loadEvents();
    });
    $('#chips').addEventListener('click', function (e) {
      const btn = e.target.closest('.chip');
      if (!btn) return;
      f.category = btn.dataset.cat;
      document.querySelectorAll('#chips .chip').forEach(function (c) {
        c.setAttribute('aria-pressed', String(c.dataset.cat === f.category));
      });
      loadEvents();
    });

    async function loadEvents() {
      const grid = $('#grid');
      const count = $('#resultCount');
      if (!grid) return;
      try {
        const q = '?search=' + encodeURIComponent(f.search) + '&category=' + encodeURIComponent(f.category);
        const data = await api('/events' + q);
        if (token !== routeToken || !$('#grid')) return;
        const events = data.events;
        count.textContent = events.length + (events.length === 1 ? ' event' : ' events');
        if (!events.length) {
          grid.innerHTML =
            '<div class="panel empty" style="grid-column:1/-1"><h3>No events match your search</h3>' +
            '<p>Try a different keyword or clear the filters.</p>' +
            '<button type="button" class="btn btn-primary" id="clearFilters">Clear filters</button></div>';
          $('#clearFilters').addEventListener('click', function () {
            f.search = ''; f.category = 'All';
            homePage(token);
          });
          return;
        }
        grid.innerHTML = events.map(ticketCard).join('');
      } catch (e) {
        grid.innerHTML = '<div class="form-error" role="alert">' + esc(e.message) + '</div>';
      }
    }

    await loadEvents();
  }

  /* ------------------------------------------------------------------ */
  /* Page: one event + ticket quantity                                   */
  /* ------------------------------------------------------------------ */

  async function eventPage(token, id) {
    let ev;
    try {
      ev = (await api('/events/' + encodeURIComponent(id))).event;
    } catch (e) {
      if (token !== routeToken) return;
      return errorPanel(e.status === 404 ? 'This event does not exist or was removed.' : e.message);
    }
    if (token !== routeToken) return;

    const seats = seatsInfo(ev);
    const bookable = !ev.past && !ev.soldOut;
    const maxQty = Math.min(10, ev.availableSeats);

    let panel;
    if (!bookable) {
      panel = '<div class="notice">' + (ev.past ? 'Booking is closed because this event has already started.' : 'This event is sold out.') + '</div>';
    } else {
      panel =
        '<div class="field"><label for="qty">Number of tickets</label>' +
        '<div class="qty"><button type="button" id="qtyDown" aria-label="Fewer tickets">&minus;</button>' +
        '<input id="qty" type="number" inputmode="numeric" min="1" max="' + maxQty + '" value="1">' +
        '<button type="button" id="qtyUp" aria-label="More tickets">+</button></div>' +
        '<p class="hint">You can book up to ' + maxQty + ' ticket' + (maxQty === 1 ? '' : 's') + ' at once.</p></div>' +
        '<div class="totals">' +
          '<div class="row"><span>Price per ticket</span><span>' + esc(inr(ev.price)) + '</span></div>' +
          '<div class="row total"><span>Total</span><span id="total">' + esc(inr(ev.price)) + '</span></div>' +
        '</div>' +
        '<p class="form-error" id="qtyError" role="alert"></p>' +
        '<button type="button" class="btn btn-primary btn-block" id="continueBtn">' +
          (state.user ? (ev.price > 0 ? 'Continue to demo checkout' : 'Continue to booking') : 'Log in to book') +
        '</button>';
    }

    app.innerHTML =
      '<div class="container page">' +
        '<a class="back-link" href="#/">&larr; All events</a>' +
        '<div class="detail-grid">' +
          '<div>' +
            '<div class="banner ' + catClass(ev.category) + '"><span class="big-icon" aria-hidden="true">' + iconFor(ev.category) + '</span>' +
              '<span class="ticket-cat">' + esc(ev.category) + '</span><h1>' + esc(ev.title) + '</h1></div>' +
            '<div class="facts">' +
              '<div class="fact"><small>Date</small><strong>' + esc(fmtDate(ev.date)) + '</strong></div>' +
              '<div class="fact"><small>Time</small><strong>' + esc(fmtTime(ev.time)) + '</strong></div>' +
              '<div class="fact"><small>Venue</small><strong>' + esc(ev.venue) + '</strong></div>' +
              '<div class="fact"><small>Seats</small><strong>' + esc(seats.text) + ' (of ' + ev.capacity + ')</strong></div>' +
            '</div>' +
            '<div class="panel"><h2>About this event</h2><p>' + esc(ev.description) + '</p></div>' +
          '</div>' +
          '<aside class="panel sticky" aria-label="Book tickets"><h2>Book tickets</h2>' + panel + '</aside>' +
        '</div>' +
      '</div>';

    if (!bookable) return;

    const qty = $('#qty');
    const total = $('#total');
    const err = $('#qtyError');

    function readQty() {
      let n = parseInt(qty.value, 10);
      if (!Number.isInteger(n) || n < 1) n = 1;
      if (n > maxQty) n = maxQty;
      return n;
    }
    function refresh() {
      const n = readQty();
      qty.value = n;
      total.textContent = inr(n * ev.price);
      $('#qtyDown').disabled = n <= 1;
      $('#qtyUp').disabled = n >= maxQty;
    }
    $('#qtyDown').addEventListener('click', function () { qty.value = readQty() - 1; refresh(); });
    $('#qtyUp').addEventListener('click', function () { qty.value = readQty() + 1; refresh(); });
    qty.addEventListener('input', function () {
      const raw = parseInt(qty.value, 10);
      err.textContent = raw > maxQty ? 'Only ' + maxQty + ' ticket' + (maxQty === 1 ? '' : 's') + ' can be booked.' : '';
      if (qty.value !== '') refresh();
    });
    qty.addEventListener('blur', function () { err.textContent = ''; refresh(); });
    refresh();

    $('#continueBtn').addEventListener('click', function () {
      const n = readQty();
      const target = '#/checkout/' + encodeURIComponent(ev.id) + '/' + n;
      if (!state.user) {
        state.next = target;
        toast('Please log in or sign up to book tickets.');
        location.hash = '#/login';
        return;
      }
      location.hash = target;
    });
  }

  /* ------------------------------------------------------------------ */
  /* Page: demo checkout                                                 */
  /* ------------------------------------------------------------------ */

  async function checkoutPage(token, id, qtyText) {
    if (!state.user) {
      state.next = location.hash;
      toast('Please log in to continue to checkout.');
      location.hash = '#/login';
      return;
    }
    let ev;
    try {
      ev = (await api('/events/' + encodeURIComponent(id))).event;
    } catch (e) {
      if (token !== routeToken) return;
      return errorPanel(e.status === 404 ? 'This event does not exist or was removed.' : e.message);
    }
    if (token !== routeToken) return;

    const qty = parseInt(qtyText, 10);
    if (ev.past || ev.soldOut || !(qty >= 1 && qty <= Math.min(10, ev.availableSeats))) {
      toast('That ticket quantity is no longer available. Please choose again.', 'error');
      location.hash = '#/event/' + encodeURIComponent(ev.id);
      return;
    }
    const amount = ev.price * qty;
    const free = amount === 0;

    const paymentFields = free ? '' :
      '<fieldset class="field"><legend>Choose a demo payment method</legend>' +
        '<div class="pay-methods">' +
          '<label><input type="radio" name="method" value="card" checked> Card</label>' +
          '<label><input type="radio" name="method" value="upi"> UPI</label>' +
        '</div>' +
      '</fieldset>' +
      '<div id="cardFields">' +
        '<div class="field"><label for="cardNumber">Card number (dummy)</label>' +
          '<input id="cardNumber" inputmode="numeric" autocomplete="off" placeholder="4242 4242 4242 4242" maxlength="23"></div>' +
        '<div class="field-row">' +
          '<div class="field"><label for="cardExpiry">Expiry (MM/YY)</label><input id="cardExpiry" autocomplete="off" placeholder="12/30" maxlength="5"></div>' +
          '<div class="field"><label for="cardCvv">CVV</label><input id="cardCvv" inputmode="numeric" autocomplete="off" placeholder="123" maxlength="4" type="password"></div>' +
        '</div>' +
      '</div>' +
      '<div id="upiFields" hidden>' +
        '<div class="field"><label for="upiId">UPI ID (dummy)</label>' +
          '<input id="upiId" autocomplete="off" placeholder="student@demo" maxlength="60">' +
          '<p class="hint">Any value in the form name@bank works. Nothing is sent to any bank.</p></div>' +
      '</div>';

    app.innerHTML =
      '<div class="container page"><div class="page-narrow" style="width:min(720px,100%)">' +
        '<a class="back-link" href="#/event/' + encodeURIComponent(ev.id) + '">&larr; Back to event</a>' +
        '<div class="panel">' +
          '<h1 style="font-size:1.8rem">' + (free ? 'Confirm booking' : 'Demo checkout') + '</h1>' +
          (free ? '' :
            '<div class="notice"><span class="demo-badge">DEMO</span> This is a <strong>simulated payment</strong>, not a real payment gateway. ' +
            'No real money will be charged. Please do not enter real card or UPI details. Anything you type here stays in your browser and is not saved or sent.</div>') +
          '<div class="totals" style="border-top:0;margin-top:0;padding-top:0">' +
            '<div class="row"><span>' + esc(ev.title) + '</span><span></span></div>' +
            '<div class="row"><span class="muted">' + esc(fmtDate(ev.date)) + ', ' + esc(fmtTime(ev.time)) + ' &middot; ' + esc(ev.venue) + '</span><span></span></div>' +
            '<div class="row"><span>' + qty + ' &times; ' + esc(inr(ev.price)) + '</span><span>' + esc(inr(amount)) + '</span></div>' +
            '<div class="row total"><span>Amount payable</span><span>' + esc(inr(amount)) + '</span></div>' +
          '</div>' +
          '<form id="payForm" novalidate style="margin-top:1.25rem">' +
            '<p class="form-error" id="payError" role="alert"></p>' +
            paymentFields +
            '<button class="btn btn-primary btn-block" type="submit" id="payBtn">' +
              (free ? 'Confirm free booking' : 'Pay ' + esc(inr(amount)) + ' (demo)') + '</button>' +
          '</form>' +
        '</div>' +
      '</div></div>';

    const form = $('#payForm');
    const errBox = $('#payError');
    const btn = $('#payBtn');

    if (!free) {
      const radios = form.querySelectorAll('input[name="method"]');
      const showMethod = function () {
        const m = form.querySelector('input[name="method"]:checked').value;
        $('#cardFields').hidden = m !== 'card';
        $('#upiFields').hidden = m !== 'upi';
      };
      radios.forEach(function (r) { r.addEventListener('change', showMethod); });
      $('#cardNumber').addEventListener('input', function (e) {
        const digits = e.target.value.replace(/\D/g, '').slice(0, 19);
        e.target.value = digits.replace(/(.{4})/g, '$1 ').trim();
      });
      $('#cardExpiry').addEventListener('input', function (e) {
        let v = e.target.value.replace(/[^\d]/g, '').slice(0, 4);
        if (v.length > 2) v = v.slice(0, 2) + '/' + v.slice(2);
        e.target.value = v;
      });
    }

    form.addEventListener('submit', async function (e) {
      e.preventDefault();
      errBox.textContent = '';
      let method = 'none';

      if (!free) {
        method = form.querySelector('input[name="method"]:checked').value;
        if (method === 'card') {
          const digits = $('#cardNumber').value.replace(/\D/g, '');
          if (digits.length < 12 || digits.length > 19) { errBox.textContent = 'Enter a dummy card number with 12 to 19 digits.'; return; }
          if (!/^(0[1-9]|1[0-2])\/\d{2}$/.test($('#cardExpiry').value)) { errBox.textContent = 'Enter the expiry date as MM/YY.'; return; }
          if (!/^\d{3,4}$/.test($('#cardCvv').value)) { errBox.textContent = 'Enter a 3 or 4 digit CVV.'; return; }
        } else if (!/^[\w.\-]{2,}@[A-Za-z]{2,}$/.test($('#upiId').value.trim())) {
          errBox.textContent = 'Enter a dummy UPI ID like student@demo.';
          return;
        }
      }

      btn.disabled = true;
      btn.textContent = free ? 'Booking…' : 'Processing demo payment…';
      try {
        // Only the event, quantity and chosen method go to the server - never card or UPI details.
        const data = await api('/bookings', { method: 'POST', body: { eventId: ev.id, quantity: qty, paymentMethod: method } });
        toast(data.message);
        location.hash = '#/confirmation/' + encodeURIComponent(data.booking.reference);
      } catch (err) {
        btn.disabled = false;
        btn.textContent = free ? 'Confirm free booking' : 'Pay ' + inr(amount) + ' (demo)';
        errBox.textContent = err.message;
        toast(err.message, 'error');
        if (err.status === 401) {
          state.user = null; renderNav(); state.next = location.hash; location.hash = '#/login';
        }
      }
    });
  }

  /* ------------------------------------------------------------------ */
  /* Page: booking confirmation                                          */
  /* ------------------------------------------------------------------ */

  async function confirmationPage(token, reference) {
    if (!state.user) { state.next = location.hash; location.hash = '#/login'; return; }
    let b;
    try {
      b = (await api('/bookings/' + encodeURIComponent(reference))).booking;
    } catch (e) {
      if (token !== routeToken) return;
      return errorPanel(e.message);
    }
    if (token !== routeToken) return;

    app.innerHTML =
      '<div class="container page"><div class="page-narrow" style="width:min(680px,100%)"><div class="panel">' +
        '<div class="confirm-head">' +
          '<div class="check" aria-hidden="true">&#10003;</div>' +
          '<h1 style="font-size:2rem">Booking confirmed</h1>' +
          '<p class="muted">Your booking reference</p>' +
          '<span class="reference">' + esc(b.reference) + '</span>' +
        '</div>' +
        '<dl class="details">' +
          '<dt>Event</dt><dd>' + esc(b.eventTitle) + '</dd>' +
          '<dt>Date and time</dt><dd>' + esc(fmtDate(b.eventDate)) + ', ' + esc(fmtTime(b.eventTime)) + '</dd>' +
          '<dt>Venue</dt><dd>' + esc(b.eventVenue) + '</dd>' +
          '<dt>Tickets</dt><dd>' + b.quantity + ' &times; ' + esc(inr(b.unitPrice)) + '</dd>' +
          '<dt>Amount</dt><dd>' + esc(inr(b.amount)) + '</dd>' +
          '<dt>Payment</dt><dd>' + esc(payLabel(b)) + '</dd>' +
          '<dt>Booked on</dt><dd>' + esc(fmtDateTime(b.createdAt)) + '</dd>' +
        '</dl>' +
        (b.paymentStatus === 'NOT_REQUIRED' ? '' :
          '<div class="notice" style="margin-top:1.25rem"><span class="demo-badge">DEMO</span> This payment was simulated. No real money was charged.</div>') +
        '<div class="actions">' +
          '<a class="btn btn-primary" href="#/bookings">View my bookings</a>' +
          '<a class="btn btn-ghost" href="#/">Browse more events</a>' +
        '</div>' +
      '</div></div></div>';
  }

  /* ------------------------------------------------------------------ */
  /* Page: my bookings                                                   */
  /* ------------------------------------------------------------------ */

  async function bookingsPage(token) {
    if (!state.user) { state.next = '#/bookings'; toast('Please log in to see your bookings.'); location.hash = '#/login'; return; }
    let bookings;
    try {
      bookings = (await api('/bookings/mine')).bookings;
    } catch (e) {
      if (token !== routeToken) return;
      return errorPanel(e.message);
    }
    if (token !== routeToken) return;

    let body;
    if (!bookings.length) {
      body = '<div class="panel empty"><h3>You have no bookings yet</h3><p>Find an event you like and your tickets will show up here.</p>' +
        '<a class="btn btn-primary" href="#/">Browse events</a></div>';
    } else {
      body = bookings.map(function (b) {
        return (
          '<div class="panel booking ' + catClass(b.eventCategory) + '">' +
            '<div class="strip" aria-hidden="true"></div>' +
            '<div>' +
              '<h3>' + esc(b.eventTitle) + '</h3>' +
              '<p class="ticket-line">' + esc(fmtDate(b.eventDate)) + ', ' + esc(fmtTime(b.eventTime)) + ' &middot; ' + esc(b.eventVenue) + '</p>' +
              '<p class="ticket-line">' + b.quantity + (b.quantity === 1 ? ' ticket' : ' tickets') + ' &middot; ' + esc(inr(b.amount)) + ' &middot; Reference <span class="ref">' + esc(b.reference) + '</span></p>' +
              '<p class="ticket-line"><span class="pill ' + (b.paymentStatus === 'NOT_REQUIRED' ? 'neutral' : '') + '">' + esc(payLabel(b)) + '</span></p>' +
            '</div>' +
            '<div class="booking-side"><a class="btn btn-ghost btn-sm" href="#/confirmation/' + encodeURIComponent(b.reference) + '">View details</a></div>' +
          '</div>'
        );
      }).join('');
    }
    app.innerHTML = '<div class="container page"><h1 style="font-size:2.2rem">My bookings</h1>' + body + '</div>';
  }

  /* ------------------------------------------------------------------ */
  /* Pages: login and register                                           */
  /* ------------------------------------------------------------------ */

  function afterAuth(message) {
    renderNav();
    toast(message);
    const dest = state.next || '#/';
    state.next = null;
    location.hash = dest;
  }

  function loginPage() {
    if (state.user) { location.hash = '#/'; return; }
    app.innerHTML =
      '<div class="container page"><div class="page-narrow"><div class="panel">' +
        '<h1 style="font-size:2rem">Log in</h1>' +
        '<form id="loginForm" novalidate>' +
          '<p class="form-error" id="formError" role="alert"></p>' +
          '<div class="field"><label for="email">Email</label><input id="email" type="email" autocomplete="email" maxlength="254"></div>' +
          '<div class="field"><label for="password">Password</label><input id="password" type="password" autocomplete="current-password" maxlength="64"></div>' +
          '<button class="btn btn-primary btn-block" type="submit" id="submitBtn">Log in</button>' +
        '</form>' +
        '<p style="margin-top:1rem">New here? <a href="#/register">Create an account</a></p>' +
      '</div></div></div>';

    $('#loginForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      const err = $('#formError'); const btn = $('#submitBtn');
      err.textContent = '';
      const email = $('#email').value.trim();
      const password = $('#password').value;
      if (!email || !password) { err.textContent = 'Please enter your email and password.'; return; }
      btn.disabled = true;
      try {
        const data = await api('/auth/login', { method: 'POST', body: { email: email, password: password } });
        state.user = data.user;
        afterAuth(data.message);
      } catch (ex) {
        err.textContent = ex.message;
        btn.disabled = false;
      }
    });
  }

  function registerPage() {
    if (state.user) { location.hash = '#/'; return; }
    app.innerHTML =
      '<div class="container page"><div class="page-narrow"><div class="panel">' +
        '<h1 style="font-size:2rem">Create your account</h1>' +
        '<form id="registerForm" novalidate>' +
          '<p class="form-error" id="formError" role="alert"></p>' +
          '<div class="field"><label for="name">Full name</label><input id="name" autocomplete="name" maxlength="60"></div>' +
          '<div class="field"><label for="email">Email</label><input id="email" type="email" autocomplete="email" maxlength="254"></div>' +
          '<div class="field"><label for="password">Password</label><input id="password" type="password" autocomplete="new-password" maxlength="64">' +
            '<p class="hint">At least 8 characters, with a letter and a number.</p></div>' +
          '<div class="field"><label for="confirm">Confirm password</label><input id="confirm" type="password" autocomplete="new-password" maxlength="64"></div>' +
          '<button class="btn btn-primary btn-block" type="submit" id="submitBtn">Sign up</button>' +
        '</form>' +
        '<p style="margin-top:1rem">Already have an account? <a href="#/login">Log in</a></p>' +
      '</div></div></div>';

    $('#registerForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      const err = $('#formError'); const btn = $('#submitBtn');
      err.textContent = '';
      const name = $('#name').value.trim();
      const email = $('#email').value.trim();
      const password = $('#password').value;

      if (!/^[A-Za-zÀ-ɏऀ-ॿ][A-Za-zÀ-ɏऀ-ॿ\s.'-]{1,59}$/.test(name)) {
        err.textContent = 'Enter your name using letters only (2 to 60 characters).'; return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { err.textContent = 'Enter a valid email address.'; return; }
      if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        err.textContent = 'Password must be at least 8 characters and include a letter and a number.'; return;
      }
      if (password !== $('#confirm').value) { err.textContent = 'The two passwords do not match.'; return; }

      btn.disabled = true;
      try {
        const data = await api('/auth/register', { method: 'POST', body: { name: name, email: email, password: password } });
        state.user = data.user;
        afterAuth(data.message);
      } catch (ex) {
        err.textContent = ex.message;
        btn.disabled = false;
      }
    });
  }

  /* ------------------------------------------------------------------ */
  /* Page: admin dashboard                                               */
  /* ------------------------------------------------------------------ */

  async function adminPage(token) {
    if (!state.user) { state.next = '#/admin'; toast('Please log in as an administrator.'); location.hash = '#/login'; return; }
    if (state.user.role !== 'admin') {
      app.innerHTML = '<div class="container page"><div class="panel empty"><h3>Administrators only</h3>' +
        '<p>Your account does not have access to the admin dashboard.</p><a class="btn btn-primary" href="#/">Back to events</a></div></div>';
      return;
    }

    const categoryOptions = state.categories.map(function (c) { return '<option>' + esc(c) + '</option>'; }).join('');

    app.innerHTML =
      '<div class="container page">' +
        '<h1 style="font-size:2.2rem">Admin dashboard</h1>' +
        '<div class="stats" id="adminStats"></div>' +
        '<div class="panel">' +
          '<div class="toolbar"><h2>Manage events</h2><button type="button" class="btn btn-primary" id="addEventBtn">+ Add event</button></div>' +
          '<div class="table-wrap" id="adminEvents"><p class="loading">Loading&hellip;</p></div>' +
        '</div>' +
        '<div class="panel"><h2>All bookings</h2><div class="table-wrap" id="adminBookings"></div></div>' +
      '</div>' +
      '<dialog id="eventDialog" aria-labelledby="dialogTitle">' +
        '<form id="eventForm" novalidate>' +
          '<h2 id="dialogTitle">Add event</h2>' +
          '<p class="form-error" id="eventError" role="alert"></p>' +
          '<div class="field"><label for="evTitle">Title</label><input id="evTitle" maxlength="100"></div>' +
          '<div class="field"><label for="evDesc">Description</label><textarea id="evDesc" maxlength="1000"></textarea></div>' +
          '<div class="field-row">' +
            '<div class="field"><label for="evCategory">Category</label><select id="evCategory">' + categoryOptions + '</select></div>' +
            '<div class="field"><label for="evVenue">Venue</label><input id="evVenue" maxlength="120"></div>' +
          '</div>' +
          '<div class="field-row">' +
            '<div class="field"><label for="evDate">Date</label><input id="evDate" type="date"></div>' +
            '<div class="field"><label for="evTime">Time</label><input id="evTime" type="time"></div>' +
          '</div>' +
          '<div class="field-row">' +
            '<div class="field"><label for="evPrice">Ticket price (₹)</label><input id="evPrice" type="number" min="0" max="100000" step="1" inputmode="numeric"></div>' +
            '<div class="field"><label for="evCapacity">Seat capacity</label><input id="evCapacity" type="number" min="1" max="100000" step="1" inputmode="numeric"></div>' +
          '</div>' +
          '<div class="dialog-actions">' +
            '<button type="button" class="btn btn-ghost" id="cancelEvent">Cancel</button>' +
            '<button type="submit" class="btn btn-primary" id="saveEvent">Save event</button>' +
          '</div>' +
        '</form>' +
      '</dialog>';

    let events = [];
    let editingId = null;
    const dialog = $('#eventDialog');

    async function loadAll() {
      try {
        const results = await Promise.all([api('/admin/stats'), api('/admin/events'), api('/admin/bookings')]);
        if (token !== routeToken || !$('#adminStats')) return;
        const s = results[0].stats;
        events = results[1].events;
        const bookings = results[2].bookings;

        $('#adminStats').innerHTML =
          stat(s.totalUsers, 'Registered users') + stat(s.totalEvents, 'Events') + stat(s.totalBookings, 'Bookings') +
          stat(s.ticketsSold, 'Tickets sold') + stat('₹' + s.demoRevenue.toLocaleString('en-IN'), 'Demo revenue (simulated)');

        $('#adminEvents').innerHTML = events.length
          ? '<table><thead><tr><th>Event</th><th>Date and time</th><th>Venue</th><th>Price</th><th>Seats booked</th><th>Actions</th></tr></thead><tbody>' +
            events.map(function (ev) {
              return '<tr><td><strong>' + esc(ev.title) + '</strong><br><span class="muted">' + esc(ev.category) + '</span>' +
                (ev.past ? ' <span class="pill warn">Past</span>' : '') + '</td>' +
                '<td>' + esc(fmtDate(ev.date)) + '<br>' + esc(fmtTime(ev.time)) + '</td>' +
                '<td>' + esc(ev.venue) + '</td><td>' + esc(inr(ev.price)) + '</td>' +
                '<td>' + ev.bookedSeats + ' / ' + ev.capacity + '</td>' +
                '<td><div class="row-actions">' +
                  '<button type="button" class="btn btn-ghost btn-sm" data-edit="' + esc(ev.id) + '" aria-label="Edit ' + esc(ev.title) + '">Edit</button>' +
                  '<button type="button" class="btn btn-danger btn-sm" data-delete="' + esc(ev.id) + '" aria-label="Delete ' + esc(ev.title) + '">Delete</button>' +
                '</div></td></tr>';
            }).join('') + '</tbody></table>'
          : '<div class="empty"><p>No events yet. Use "Add event" to create the first one.</p></div>';

        $('#adminBookings').innerHTML = bookings.length
          ? '<table><thead><tr><th>Reference</th><th>Customer</th><th>Event</th><th>Tickets</th><th>Amount</th><th>Payment</th></tr></thead><tbody>' +
            bookings.map(function (b) {
              return '<tr><td><span class="ref" style="font-family:Consolas,monospace;font-weight:700">' + esc(b.reference) + '</span></td>' +
                '<td>' + esc(b.userName) + '<br><span class="muted">' + esc(b.userEmail) + '</span></td>' +
                '<td>' + esc(b.eventTitle) + '</td><td>' + b.quantity + '</td><td>' + esc(inr(b.amount)) + '</td>' +
                '<td><span class="pill ' + (b.paymentStatus === 'NOT_REQUIRED' ? 'neutral' : '') + '">' +
                  (b.paymentStatus === 'NOT_REQUIRED' ? 'Free' : 'Demo paid') + '</span></td></tr>';
            }).join('') + '</tbody></table>'
          : '<div class="empty"><p>No bookings yet.</p></div>';
      } catch (e) {
        if (e.status === 401 || e.status === 403) { state.user = null; renderNav(); location.hash = '#/login'; return; }
        if ($('#adminEvents')) $('#adminEvents').innerHTML = '<div class="form-error" role="alert">' + esc(e.message) + '</div>';
      }
    }

    function stat(value, label) {
      return '<div class="stat"><strong>' + esc(value) + '</strong><span>' + esc(label) + '</span></div>';
    }

    function openForm(ev) {
      editingId = ev ? ev.id : null;
      $('#dialogTitle').textContent = ev ? 'Edit event' : 'Add event';
      $('#eventError').textContent = '';
      $('#evTitle').value = ev ? ev.title : '';
      $('#evDesc').value = ev ? ev.description : '';
      $('#evCategory').value = ev ? ev.category : state.categories[0];
      $('#evVenue').value = ev ? ev.venue : '';
      $('#evDate').value = ev ? ev.date : '';
      $('#evDate').min = ev ? '' : todayStr();
      $('#evTime').value = ev ? ev.time : '';
      $('#evPrice').value = ev ? ev.price : '';
      $('#evCapacity').value = ev ? ev.capacity : '';
      dialog.showModal();
      $('#evTitle').focus();
    }

    $('#addEventBtn').addEventListener('click', function () { openForm(null); });
    $('#cancelEvent').addEventListener('click', function () { dialog.close(); });

    $('#adminEvents').addEventListener('click', async function (e) {
      const editBtn = e.target.closest('[data-edit]');
      const delBtn = e.target.closest('[data-delete]');
      if (editBtn) {
        const ev = events.find(function (x) { return x.id === editBtn.dataset.edit; });
        if (ev) openForm(ev);
      } else if (delBtn) {
        const ev = events.find(function (x) { return x.id === delBtn.dataset.delete; });
        if (!ev) return;
        if (!window.confirm('Delete "' + ev.title + '"? This cannot be undone.')) return;
        try {
          const data = await api('/admin/events/' + encodeURIComponent(ev.id), { method: 'DELETE' });
          toast(data.message);
          loadAll();
        } catch (ex) {
          toast(ex.message, 'error');
        }
      }
    });

    $('#eventForm').addEventListener('submit', async function (e) {
      e.preventDefault();
      const err = $('#eventError'); const btn = $('#saveEvent');
      err.textContent = '';
      const body = {
        title: $('#evTitle').value.trim(),
        description: $('#evDesc').value.trim(),
        category: $('#evCategory').value,
        venue: $('#evVenue').value.trim(),
        date: $('#evDate').value,
        time: $('#evTime').value,
        price: $('#evPrice').value.trim(),
        capacity: $('#evCapacity').value.trim()
      };
      if (!body.title || !body.description || !body.venue || !body.date || !body.time || body.price === '' || body.capacity === '') {
        err.textContent = 'Please fill in every field.'; return;
      }
      btn.disabled = true;
      try {
        const data = editingId
          ? await api('/admin/events/' + encodeURIComponent(editingId), { method: 'PUT', body: body })
          : await api('/admin/events', { method: 'POST', body: body });
        dialog.close();
        toast(data.message);
        loadAll();
      } catch (ex) {
        err.textContent = ex.message;
      } finally {
        btn.disabled = false;
      }
    });

    await loadAll();
  }

  /* ------------------------------------------------------------------ */
  /* Router                                                              */
  /* ------------------------------------------------------------------ */

  const routes = [
    [/^#\/?$/, homePage],
    [/^#\/event\/([^/]+)$/, eventPage],
    [/^#\/checkout\/([^/]+)\/(\d+)$/, checkoutPage],
    [/^#\/confirmation\/([A-Za-z0-9-]+)$/, confirmationPage],
    [/^#\/bookings$/, bookingsPage],
    [/^#\/login$/, loginPage],
    [/^#\/register$/, registerPage],
    [/^#\/admin$/, adminPage]
  ];

  async function route() {
    const token = ++routeToken;
    const hash = location.hash || '#/';
    siteNav.classList.remove('open');
    navToggle.setAttribute('aria-expanded', 'false');
    renderNav();

    let handler = null;
    let params = [];
    for (let i = 0; i < routes.length; i++) {
      const m = hash.match(routes[i][0]);
      if (m) { handler = routes[i][1]; params = m.slice(1).map(decodeURIComponent); break; }
    }
    window.scrollTo(0, 0);
    if (!handler) {
      app.innerHTML = '<div class="container page"><div class="panel empty"><h3>Page not found</h3>' +
        '<p>We could not find that page.</p><a class="btn btn-primary" href="#/">Back to events</a></div></div>';
      return;
    }
    try {
      await handler.apply(null, [token].concat(params));
    } catch (e) {
      if (token === routeToken) errorPanel(e.message || 'Unexpected error.');
    }
  }

  async function init() {
    try {
      const results = await Promise.all([api('/auth/me'), api('/categories')]);
      state.user = results[0].user;
      if (results[1].categories && results[1].categories.length) state.categories = results[1].categories;
    } catch (e) {
      toast(e.message, 'error');
    }
    window.addEventListener('hashchange', route);
    route();
  }

  init();
})();
