/**
 * Customer Ledger App (Express + SQLite) — MVP API
 * -------------------------------------------------
 * Features:
 *  - Customers: create, read, update, soft-delete
 *  - Transactions: add supplies (debit) & payments (credit)
 *  - Search by name/phone, running balances, customer ledger
 *  - Lightweight, single-file server using better-sqlite3
 *
 * Quick Start
 * -------------------------------------------------
 * 1) Create a new folder and save this file as `server.js`.
 * 2) Run:  npm init -y
 * 3) Run:  npm i express cors better-sqlite3
 * 4) Start: node server.js
 * 5) API base URL: http://localhost:8080
 *
 * Optional:
 *  - Set PORT via env var: PORT=4000 node server.js
 *  - DB file is created at ./data/ledger.db
 *
 * Notes:
 *  - This is an MVP with no authentication. Add JWT or API keys before going to production.
 *  - All dates are stored as ISO strings (UTC) unless supplied explicitly.
 */

const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const Database = require('better-sqlite3');

// ---------------------- Setup ----------------------
const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 8080;
const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'ledger.db');

if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new Database(DB_PATH);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// ---------------------- Schema ----------------------
db.exec(`
CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT,
  address TEXT,
  notes TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(name);
CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);

CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_id INTEGER NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('supply','payment')),
  amount REAL NOT NULL CHECK (amount >= 0),
  description TEXT,
  txn_date TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY(customer_id) REFERENCES customers(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_txn_customer ON transactions(customer_id);
CREATE INDEX IF NOT EXISTS idx_txn_date ON transactions(txn_date);
`);

// ---------------------- Helpers ----------------------
function nowISO() {
  return new Date().toISOString();
}

function toISOorNull(s) {
  if (!s) return null;
  const d = new Date(s);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

function computeBalanceById(customerId) {
  const row = db.prepare(
    `SELECT
       SUM(CASE WHEN type = 'supply' THEN amount ELSE 0 END) AS total_supply,
       SUM(CASE WHEN type = 'payment' THEN amount ELSE 0 END) AS total_payment
     FROM transactions WHERE customer_id = ?`
  ).get(customerId);

  const total_supply = row?.total_supply || 0;
  const total_payment = row?.total_payment || 0;
  return { total_supply, total_payment, balance_due: total_supply - total_payment };
}

function attachBalances(customers) {
  return customers.map(c => {
    const b = computeBalanceById(c.id);
    return { ...c, ...b };
  });
}

// ---------------------- Customers ----------------------
app.post('/customers', (req, res) => {
  try {
    const { name, phone = null, address = null, notes = null } = req.body || {};
    if (!name || String(name).trim().length === 0) {
      return res.status(400).json({ error: 'Name is required' });
    }
    const stmt = db.prepare(
      `INSERT INTO customers (name, phone, address, notes, created_at) VALUES (?,?,?,?,?)`
    );
    const result = stmt.run(String(name).trim(), phone, address, notes, nowISO());
    const created = db.prepare('SELECT * FROM customers WHERE id = ?').get(result.lastInsertRowid);
    res.status(201).json(created);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to create customer' });
  }
});

app.get('/customers', (req, res) => {
  try {
    const { search = '', limit = 50, offset = 0, includeInactive = 'false' } = req.query;
    const lim = Math.min(parseInt(limit, 10) || 50, 200);
    const off = parseInt(offset, 10) || 0;
    const activeFilter = includeInactive === 'true' ? '' : 'AND active = 1';

    const like = `%${String(search).toLowerCase()}%`;
    const rows = db.prepare(
      `SELECT * FROM customers
       WHERE (lower(name) LIKE @like OR lower(ifnull(phone,'') ) LIKE @like)
       ${activeFilter}
       ORDER BY updated_at DESC NULLS LAST, created_at DESC
       LIMIT @lim OFFSET @off`
    ).all({ like, lim, off });

    res.json(attachBalances(rows));
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to fetch customers' });
  }
});

app.get('/customers/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const row = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    if (!row) return res.status(404).json({ error: 'Not found' });
    res.json({ ...row, ...computeBalanceById(id) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to fetch customer' });
  }
});

app.put('/customers/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Not found' });

    const { name = existing.name, phone = existing.phone, address = existing.address, notes = existing.notes, active = existing.active } = req.body || {};

    db.prepare(
      `UPDATE customers SET name = ?, phone = ?, address = ?, notes = ?, active = ?, updated_at = ? WHERE id = ?`
    ).run(name, phone, address, notes, active ? 1 : 0, nowISO(), id);

    const updated = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    res.json(updated);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to update customer' });
  }
});

app.delete('/customers/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Not found' });
    // Soft delete: active = 0
    db.prepare(`UPDATE customers SET active = 0, updated_at = ? WHERE id = ?`).run(nowISO(), id);
    res.json({ success: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to delete customer' });
  }
});

// ---------------------- Transactions ----------------------
app.post('/transactions', (req, res) => {
  try {
    const { customer_id, type, amount, description = null, txn_date = null } = req.body || {};
    if (!customer_id) return res.status(400).json({ error: 'customer_id is required' });
    if (!['supply','payment'].includes(type)) return res.status(400).json({ error: "type must be 'supply' or 'payment'" });
    const amt = Number(amount);
    if (!isFinite(amt) || amt < 0) return res.status(400).json({ error: 'amount must be a non-negative number' });

    const dateIso = toISOorNull(txn_date) || nowISO();

    const ins = db.prepare(
      `INSERT INTO transactions (customer_id, type, amount, description, txn_date, created_at)
       VALUES (?,?,?,?,?,?)`
    );
    const result = ins.run(customer_id, type, amt, description, dateIso, nowISO());
    const created = db.prepare('SELECT * FROM transactions WHERE id = ?').get(result.lastInsertRowid);

    // Touch customer updated_at
    db.prepare('UPDATE customers SET updated_at = ? WHERE id = ?').run(nowISO(), customer_id);

    res.status(201).json(created);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to create transaction' });
  }
});

app.get('/customers/:id/transactions', (req, res) => {
  try {
    const id = Number(req.params.id);
    const { limit = 200, offset = 0 } = req.query;
    const lim = Math.min(parseInt(limit, 10) || 200, 500);
    const off = parseInt(offset, 10) || 0;

    const rows = db.prepare(
      `SELECT * FROM transactions WHERE customer_id = ?
       ORDER BY datetime(txn_date) DESC, id DESC LIMIT ? OFFSET ?`
    ).all(id, lim, off);

    // Running balance calculation (descending -> compute then reverse)
    const allAsc = [...rows].sort((a,b) => new Date(a.txn_date) - new Date(b.txn_date) || a.id - b.id);
    let running = 0;
    const withRunning = allAsc.map(r => {
      const delta = r.type === 'supply' ? r.amount : -r.amount;
      running += delta;
      return { ...r, running_balance: running };
    });

    // Return in the same order as requested (DESC)
    const mapById = new Map(withRunning.map(r => [r.id, r]));
    const finalRows = rows.map(r => mapById.get(r.id));

    res.json(finalRows);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to fetch transactions' });
  }
});

app.delete('/transactions/:id', (req, res) => {
  try {
    const id = Number(req.params.id);
    const txn = db.prepare('SELECT * FROM transactions WHERE id = ?').get(id);
    if (!txn) return res.status(404).json({ error: 'Not found' });

    db.prepare('DELETE FROM transactions WHERE id = ?').run(id);
    // Touch customer updated_at
    db.prepare('UPDATE customers SET updated_at = ? WHERE id = ?').run(nowISO(), txn.customer_id);

    res.json({ success: true });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to delete transaction' });
  }
});

// ---------------------- Balances & Summary ----------------------
app.get('/customers/:id/balance', (req, res) => {
  try {
    const id = Number(req.params.id);
    const bal = computeBalanceById(id);
    res.json(bal);
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to compute balance' });
  }
});

app.get('/summary', (req, res) => {
  try {
    const totalCustomers = db.prepare(`SELECT COUNT(*) AS c FROM customers WHERE active = 1`).get().c;
    const totals = db.prepare(`
      SELECT
        SUM(CASE WHEN type='supply' THEN amount ELSE 0 END) AS total_supply,
        SUM(CASE WHEN type='payment' THEN amount ELSE 0 END) AS total_payment
      FROM transactions
    `).get();
    const total_supply = totals?.total_supply || 0;
    const total_payment = totals?.total_payment || 0;
    const receivable = total_supply - total_payment;

    res.json({ totalCustomers, total_supply, total_payment, receivable });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to get summary' });
  }
});

// ---------------------- Sample Seed (Optional) ----------------------
app.post('/dev/seed', (req, res) => {
  try {
    const insertCust = db.prepare(`INSERT INTO customers (name, phone, address, notes, created_at) VALUES (?,?,?,?,?)`);
    const insertTxn = db.prepare(`INSERT INTO transactions (customer_id, type, amount, description, txn_date, created_at) VALUES (?,?,?,?,?,?)`);

    const iso = nowISO();
    const c1 = insertCust.run('Ramesh Traders', '9876543210', 'Ajmer', 'Kota stone regular', iso).lastInsertRowid;
    const c2 = insertCust.run('Seema Constructions', '9123456780', 'Kishangarh', 'Premium slabs', iso).lastInsertRowid;

    insertTxn.run(c1, 'supply', 25000, 'Flooring pieces 16x16', iso, iso);
    insertTxn.run(c1, 'payment', 10000, 'UPI', iso, iso);
    insertTxn.run(c2, 'supply', 42000, 'Slabs 4x2 premium', iso, iso);

    res.json({ ok: true, customers: [c1, c2] });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Failed to seed data' });
  }
});

// ---------------------- Health ----------------------
app.get('/health', (req, res) => res.json({ ok: true }));

// ---------------------- Start ----------------------
app.listen(PORT, () => {
  console.log(`Customer Ledger API running on http://localhost:${PORT}`);
});
