# Event Management and Ticketing System

**Subject:** FSD Skill Development Lab
**Stack:** HTML, CSS, vanilla JavaScript (frontend) · Node.js + Express.js (backend) · JSON file (database)

Users can browse events, search and filter them, register, log in, book tickets and pay through a **demo checkout**. An administrator can add, edit and delete events and see dashboard statistics.

> **Important: the payment is a simulation.** The checkout page only *pretends* to take a payment so you can demonstrate the booking flow. It is not a payment gateway, it never contacts a bank, and no real money is ever charged. Do not type real card or UPI details.

---

## 1. Install or check Node.js (Windows 11)

1. Press the **Windows key**, type `PowerShell`, and press **Enter**.
2. Type this and press Enter:

   ```powershell
   node -v
   ```

3. If you see a version such as `v20.11.0` (version **18 or higher** is required), Node.js is already installed. Also check npm:

   ```powershell
   npm -v
   ```

4. If you see an error such as *"node is not recognized"*, install Node.js:
   - Go to <https://nodejs.org> and download the **LTS** installer.
   - Run it and keep clicking **Next** (leave "Add to PATH" ticked).
   - **Close and reopen** PowerShell / VS Code, then run `node -v` again.

## 2. Open the project in VS Code

1. Unzip `Event_Management_Ticketing_System.zip` (right-click → **Extract All…**). Put the folder somewhere simple, e.g. `C:\Projects`.
2. Open **VS Code**.
3. Click **File → Open Folder…**, choose the `Event_Management_Ticketing_System` folder, and click **Select Folder**. (If VS Code asks "Do you trust the authors?", click **Yes, I trust the authors**.)

You should see `server.js`, `package.json`, `public`, `data` and other files in the left Explorer panel.

## 3. Open the integrated terminal

In VS Code press **Ctrl + `** (the backtick key, above Tab), or use the menu **Terminal → New Terminal**. A terminal opens at the bottom, already inside the project folder.

## 4. Install the dependencies

Run this once (it needs internet and takes about a minute):

```powershell
npm install
```

This creates a `node_modules` folder. It installs **express**, **express-session** and **bcryptjs**.

> **If you see "running scripts is disabled on this system"** (a PowerShell security setting), run this once and then retry:
> ```powershell
> Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
> ```
> Or open a **Command Prompt** terminal instead (the **+ ▾** menu in the terminal panel → *Command Prompt*).

## 5. Create the demo administrator

```powershell
npm run setup-admin
```

This creates an admin account (and adds sample events if the database is new). The demo login is:

| Field    | Value               |
|----------|---------------------|
| Email    | `admin@example.com` |
| Password | `Admin@12345`       |

> ⚠️ **These are demo credentials for local use only. Never use them in a real or public deployment.**

To use your own admin email and password instead:

```powershell
node setup-admin.js myname@college.edu "MyStrongPass1"
```

Running the script again resets that admin's password.

## 6. Start the server

```powershell
npm start
```

You should see:

```
Event Management and Ticketing System running at http://localhost:3000
```

## 7. Open the website

Open your browser (Chrome / Edge) and go to **<http://localhost:3000>**.

- **Normal user:** click **Sign up**, create an account, then book an event.
- **Administrator:** click **Log in**, use the demo admin credentials above, then open **Admin dashboard** in the top menu.

## 8. Stop and restart the server

- **Stop:** click inside the terminal and press **Ctrl + C**.
- **Restart:** run `npm start` again. (The database file keeps all data. Logged-in sessions are forgotten on restart, so you simply log in again.)

## 9. Reset the demo database

Stop the server (Ctrl + C), then run:

```powershell
npm run reset
npm run setup-admin
npm start
```

`npm run reset` removes **all users and bookings** and restores the original sample events. Then `npm run setup-admin` recreates the admin.

## 10. Troubleshooting

| Problem | Fix |
|---|---|
| `'node' is not recognized` | Install Node.js (step 1), then close and reopen VS Code. |
| `Cannot find module 'express'` (or `bcryptjs`, `express-session`) | Dependencies are missing. Run `npm install` inside the project folder. |
| `Port 3000 is already in use` / `EADDRINUSE` | Another program (or an old copy of this server) uses port 3000. Either run on another port: `$env:PORT=3001; npm start` (PowerShell) and open <http://localhost:3001>, **or** find and stop the program: `netstat -ano \| findstr :3000` then `taskkill /PID <number> /F`. |
| `running scripts is disabled on this system` | Run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`, or use Command Prompt. |
| `data/db.json is corrupted` | Run `npm run reset`, then `npm run setup-admin`. |
| Page shows old content after you edit files | Press **Ctrl + F5** in the browser. For changes to `server.js`, stop (Ctrl + C) and run `npm start` again. |
| Login says "Invalid email or password" for the admin | Run `npm run setup-admin` again to reset the admin password. |
| `npm install` fails with network errors | Check your internet connection or college proxy, then retry. |

---

## Run the automatic tests (optional)

With the server running (`npm start`) and the admin created, open a **second** terminal in VS Code (click the **+** in the terminal panel) and run:

```powershell
npm test
```

It prints PASS / FAIL for about 75 checks (registration, login, search, booking, overbooking, admin rules, demo-payment wording). The test leaves some test users and a `[TEST]` event behind, so afterwards stop the server and run `npm run reset` then `npm run setup-admin` to get a clean demo database before taking screenshots.

## Project structure

```
Event_Management_Ticketing_System/
├── server.js        Express server: all REST API routes, validation, sessions
├── db.js            Reads/writes data/db.json and creates the sample events
├── setup-admin.js   Creates the demo administrator (npm run setup-admin)
├── test-api.js      Automatic smoke test for the running server (npm test)
├── package.json     Dependencies and npm scripts
├── README.md        This file
├── .gitignore       Keeps node_modules out of Git
├── data/
│   └── db.json      The "database" (users, events, bookings)
└── public/          Frontend, served by Express
    ├── index.html   Page shell (header, footer)
    ├── styles.css   All styling (responsive)
    └── app.js       All frontend logic (pages, forms, API calls)
```

## Features

- Responsive, colourful UI with ticket-style event cards, hero section, navigation bar
- Search events by keyword and filter by category
- Register / log in / log out, duplicate-email prevention, bcrypt-hashed passwords, Express sessions
- Event details page, ticket quantity selector with a live total
- Server-side validation of quantity and seat availability (no overbooking)
- Unique booking reference (e.g. `EVT-7K2M9QXA`), booking confirmation page and **My bookings** history
- **Demo** checkout (Card or UPI), clearly labelled as simulated
- Admin dashboard: users, events, bookings, tickets sold; add / edit / delete events; all bookings table
- Events with confirmed bookings cannot be deleted; capacity cannot be reduced below the seats already sold
- Normal users get `403 Forbidden` on admin endpoints; guests get `401`

## REST API

| Method | Endpoint | Who | Purpose |
|---|---|---|---|
| POST | `/api/auth/register` | anyone | Create an account (role is always `user`) |
| POST | `/api/auth/login` | anyone | Log in |
| POST | `/api/auth/logout` | anyone | Log out |
| GET | `/api/auth/me` | anyone | Current user or `null` |
| GET | `/api/categories` | anyone | Category list |
| GET | `/api/events?search=&category=` | anyone | Upcoming events (search + filter) |
| GET | `/api/events/:id` | anyone | One event |
| POST | `/api/bookings` | logged in | Book tickets + record the demo payment |
| GET | `/api/bookings/mine` | logged in | My booking history |
| GET | `/api/bookings/:reference` | owner / admin | One booking (confirmation) |
| GET | `/api/admin/stats` | admin | Dashboard numbers |
| GET | `/api/admin/events` | admin | All events (including past) |
| POST | `/api/admin/events` | admin | Add event |
| PUT | `/api/admin/events/:id` | admin | Edit event |
| DELETE | `/api/admin/events/:id` | admin | Delete event (blocked if it has bookings) |
| GET | `/api/admin/bookings` | admin | All bookings with customer names |

## How it works (viva-friendly)

**Frontend.** `index.html` is a single page. `app.js` reads the part of the address after `#` (for example `#/event/abc`) and draws the matching page into `<main>`. It talks to the backend with `fetch()` and shows results or error messages. Every piece of text that came from the server or a user goes through an `esc()` function first, so something like `<script>` is shown as plain text and never runs.

**Backend.** `server.js` uses Express. Each URL (route) runs a function that checks the input, reads or changes the data, and replies with JSON and a proper status code (`200` OK, `201` created, `400` bad input, `401` not logged in, `403` not allowed, `404` not found, `409` conflict such as sold out).

**Database.** `data/db.json` holds three lists: `users`, `events`, `bookings`. `db.js` loads the file, and saves it by writing a temporary file and renaming it, so the file is never half-written. Sample events are added automatically on first run, with dates relative to today so they are always in the future.

**Login.** On registration the password is hashed with **bcrypt** (a slow, salted hash); only the hash is stored and it is never sent to the browser. After login the server keeps the user's id in an **Express session** and gives the browser a cookie (`httpOnly`, so page scripts cannot read it). Admin routes check the user's `role`.

**Booking.** The browser sends the event id, quantity and payment method. The server (not the browser) checks that the quantity is 1–10, the event has not started and enough seats remain. Available seats are calculated as *capacity − seats in confirmed bookings*, so booking reduces availability automatically. Loading, checking and saving happen in one uninterrupted step, so two people cannot take the last seat. A unique reference is generated and the booking is saved with a copy of the event details.

**Demo payment.** The checkout page shows the amount, lets you pick Card or UPI, and then calls the booking API. The card or UPI text you type is **checked in your browser only and never sent anywhere**. The server stores `paymentMode: "DEMO"` and `paymentStatus: "DEMO_SUCCESS"`, and every screen says the payment was simulated.

## Optional: real payments (not included)

A real gateway such as Razorpay is deliberately **not** included. Adding it safely would need: a Razorpay account and API keys kept in environment variables (never in source code), the server creating an *order* through Razorpay's API, the browser opening Razorpay Checkout, and the server **verifying the payment signature** (HMAC-SHA256 with your secret key) before marking a booking as paid. Never trust a "payment succeeded" message sent from the browser alone.

## Security notes and limitations

This is a learning project. For real use you would also want: a real database, a persistent session store, HTTPS (and `secure` cookies), rate-limiting on login, CSRF tokens, and email verification. Sessions are kept in memory, so they reset when the server restarts.
