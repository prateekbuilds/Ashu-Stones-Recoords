
import React, { useMemo, useState, useRef, useEffect } from "react";
import "./App.css";

/* ====================== Firebase (Realtime DB) ====================== */
// You must have a firebase.js that does: 
//   import { initializeApp } from "firebase/app";
//   export const app = initializeApp({ /* your config */ });
import { app } from "./firebase";
import { getDatabase, ref, onValue, set } from "firebase/database";
const db = getDatabase(app);

/* ====================== Utils ====================== */
function formatINR(n) {
  const num = Number(n || 0);
  return num.toLocaleString("en-IN", { style: "currency", currency: "INR" });
}
function todayISO() {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}
function startOfWeekISO(d = new Date()) {
  const day = d.getDay(); // 0 Sun - 6 Sat
  const diff = d.getDate() - day + (day === 0 ? -6 : 1); // Monday start
  const monday = new Date(d);
  monday.setDate(diff);
  const mm = String(monday.getMonth() + 1).padStart(2, "0");
  const dd = String(monday.getDate()).padStart(2, "0");
  return `${monday.getFullYear()}-${mm}-${dd}`;
}
function startOfMonthISO(d = new Date()) {
  const first = new Date(d.getFullYear(), d.getMonth(), 1);
  const mm = String(first.getMonth() + 1).padStart(2, "0");
  const dd = String(first.getDate()).padStart(2, "0");
  return `${first.getFullYear()}-${mm}-${dd}`;
}
function inRange(dateStr, from, to) {
  if (!from && !to) return true;
  if (from && dateStr < from) return false;
  if (to && dateStr > to) return false;
  return true;
}
function initials(name) {
  const parts = String(name || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const first = parts[0] ? parts[0][0] : "";
  const second = parts[1] ? parts[1][0] : "";
  return (first + second).toUpperCase();
}

console.log("App Rendered");

/* ====================== App ====================== */
export default function App() {
  // Customers state (persisted)
  const [customers, setCustomers] = useState(() => {
    try {
      const saved = localStorage.getItem("customers");
      return saved ? JSON.parse(saved) : [];
    } catch (err) {
      return [];
    }
  });

  // --- Firebase sync: subscribe + write guards ---
  // Keep last server JSON to prevent write loops
  const lastServerJsonRef = useRef(null);

  // 1) Subscribe to /customers from Realtime DB
  useEffect(() => {
    const customersRef = ref(db, "customers");
    const off = onValue(customersRef, (snapshot) => {
      const data = snapshot.val();
      // Normalize to array
      const arr = Array.isArray(data) ? data : data || [];
      // Save to state and localStorage
      lastServerJsonRef.current = JSON.stringify(arr);
      setCustomers(arr);
      try {
        localStorage.setItem("customers", JSON.stringify(arr));
      } catch {}
    });
    return () => off();
  }, []);

  // 2) Whenever customers changes locally, persist to localStorage and Firebase,
  //    but only if content differs from last server payload.
  useEffect(() => {
    try {
      localStorage.setItem("customers", JSON.stringify(customers));
    } catch {}
    const json = JSON.stringify(customers);
    if (json === lastServerJsonRef.current) {
      // No-op: came from server or unchanged
      return;
    }
    // Write to server and update the guard
    set(ref(db, "customers"), customers)
      .then(() => {
        lastServerJsonRef.current = json;
      })
      .catch(() => {
        // ignore write errors for now
      });
  }, [customers]);

  // Select first customer by default (if any)
  const [selectedId, setSelectedId] = useState(() =>
    customers && customers.length > 0 ? customers[0].id : null
  );
  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedId) || null,
    [customers, selectedId]
  );

  // ---- Entry modal ----
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState({ customerId: null, entryIndex: null });
  const emptyMaterial = () => ({
    material: "",
    quantity: "",
    rate: "",
    gst: "",
    subtotal: 0,
    totalWithGst: 0,
  });
  const [entryForm, setEntryForm] = useState({
    name: "",
    date: todayISO(),
    materials: [emptyMaterial()],
    grandTotal: 0,
  });

  // ---- Payment modal ----
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  // include type and person
  const [paymentForm, setPaymentForm] = useState({
    date: todayISO(),
    amount: "",
    type: "cash",
    person: "",
  });

  // ---- Payment editing (NEW) ----
  const [editingPayment, setEditingPayment] = useState({ customerId: null, paymentIndex: null });

  // ---- Search (sidebar) ----
  const [search, setSearch] = useState("");
  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter((c) => c.name.toLowerCase().includes(q));
  }, [customers, search]);

  function customerBalance(cust) {
    const totalEntries = (cust?.entries || []).reduce(
      (s, e) => s + Number(e.grandTotal || 0),
      0
    );
    const totalPayments = (cust?.payments || []).reduce(
      (s, p) => s + Number(p.amount || 0),
      0
    );
    return totalEntries - totalPayments;
  }

  // ---- Totals helpers ----
  function sumEntries(entries) {
    return entries.reduce((s, e) => s + Number(e.grandTotal || 0), 0);
  }
  function sumPayments(payments) {
    return payments.reduce((s, p) => s + Number(p.amount || 0), 0);
  }

  // ---- Filters and date ranges ----
  const [filterPreset, setFilterPreset] = useState("month"); // all|week|month|custom
  const [dateFrom, setDateFrom] = useState(startOfMonthISO());
  const [dateTo, setDateTo] = useState(todayISO());
  useEffect(() => {
    if (filterPreset === "all") {
      setDateFrom("");
      setDateTo("");
    } else if (filterPreset === "week") {
      setDateFrom(startOfWeekISO());
      setDateTo(todayISO());
    } else if (filterPreset === "month") {
      setDateFrom(startOfMonthISO());
      setDateTo(todayISO());
    }
  }, [filterPreset]);

  const filteredEntries = useMemo(() => {
    if (!selectedCustomer) return [];
    return (selectedCustomer.entries || []).filter((e) => inRange(e.date, dateFrom, dateTo));
  }, [selectedCustomer, dateFrom, dateTo]);

  const filteredPayments = useMemo(() => {
    if (!selectedCustomer) return [];
    return (selectedCustomer.payments || []).filter((p) => inRange(p.date, dateFrom, dateTo));
  }, [selectedCustomer, dateFrom, dateTo]);

  const filteredTotals = useMemo(() => {
    const te = sumEntries(filteredEntries);
    const tp = sumPayments(filteredPayments);
    return {
      totalEntries: te,
      totalPayments: tp,
      balance: te - tp,
    };
  }, [filteredEntries, filteredPayments]);

  // ---- Global Totals across all customers ----
  const globalTotals = useMemo(() => {
    const totalEntries = customers.reduce(
      (sum, c) =>
        sum + (c.entries || []).reduce((s, e) => s + Number(e.grandTotal || 0), 0),
      0
    );
    const totalPayments = customers.reduce(
      (sum, c) =>
        sum + (c.payments || []).reduce((s, p) => s + Number(p.amount || 0), 0),
      0
    );
    return {
      outstanding: totalEntries - totalPayments,
      received: totalPayments,
    };
  }, [customers]);

  // ---- ENTRY LOGIC ----
  const prefilledNameRef = useRef("");

  function openNewEntryModal(prefillName = "") {
    setEditing({ customerId: null, entryIndex: null });
    const initialName = prefillName || selectedCustomer?.name || "";
    prefilledNameRef.current = (initialName || "").trim();
    setEntryForm({
      name: initialName,
      date: todayISO(),
      materials: [emptyMaterial()],
      grandTotal: 0,
    });
    setShowModal(true);
  }
  function closeModal() {
    setShowModal(false);
    setEditing({ customerId: null, entryIndex: null });
  }
  function handleFormChange(e, matIndex = null) {
    const { name, value } = e.target;
    if (matIndex !== null) {
      setEntryForm((prev) => {
        const materials = prev.materials.map((m, i) => (i === matIndex ? { ...m, [name]: value } : m));
        const m = materials[matIndex];
        const qty = Number(m.quantity) || 0;
        const rate = Number(m.rate) || 0;
        const gst = Number(m.gst) || 0;
        const subtotal = qty * rate;
        const totalWithGst = subtotal + (subtotal * gst) / 100;
        materials[matIndex] = { ...m, subtotal, totalWithGst };
        const grand = materials.reduce((s, x) => s + Number(x.totalWithGst || 0), 0);
        return { ...prev, materials, grandTotal: grand };
      });
    } else {
      setEntryForm((prev) => ({ ...prev, [name]: value }));
    }
  }
  function addMaterialRow() {
    setEntryForm((prev) => ({
      ...prev,
      materials: [...prev.materials, emptyMaterial()],
    }));
  }
  function removeMaterialRow(i) {
    setEntryForm((prev) => {
      const materials = prev.materials.filter((_, idx) => idx !== i);
      const grand = materials.reduce((s, x) => s + Number(x.totalWithGst || 0), 0);
      return { ...prev, materials, grandTotal: grand };
    });
  }

  // ---- Toast (Undo) ----
  const [toast, setToast] = useState({
    show: false,
    msg: "",
    undo: null,
    timer: null,
  });
  function showToast(msg, undoFn, duration = 12000) {
    if (toast.timer) clearTimeout(toast.timer);
    const timer = setTimeout(() => setToast({ show: false, msg: "", undo: null, timer: null }), duration);
    setToast({ show: true, msg, undo: undoFn, timer });
  }
  function hideToast() {
    if (toast.timer) clearTimeout(toast.timer);
    setToast({ show: false, msg: "", undo: null, timer: null });
  }
  useEffect(() => {
    return () => {
      if (toast.timer) clearTimeout(toast.timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function saveEntry() {
    const nameClean = (entryForm.name || "").trim();
    if (!nameClean) {
      alert("Please enter name");
      return;
    }
    if (!entryForm.date) {
      alert("Please pick date");
      return;
    }
    const validMaterials = entryForm.materials.filter((m) => (m.material || "").trim() !== "");
    if (validMaterials.length === 0) {
      alert("Add at least one material");
      return;
    }
    const materials = validMaterials.map((m) => {
      const qty = Number(m.quantity) || 0;
      const rate = Number(m.rate) || 0;
      const gst = Number(m.gst) || 0;
      const subtotal = qty * rate;
      const totalWithGst = subtotal + (subtotal * gst) / 100;
      return { ...m, quantity: qty, rate, gst, subtotal, totalWithGst };
    });
    const grandTotal = materials.reduce((s, x) => s + Number(x.totalWithGst || 0), 0);
    const newEntry = {
      id: `e_${Date.now()}`,
      date: entryForm.date,
      materials,
      grandTotal,
    };

    const prevSnapshot = JSON.parse(JSON.stringify(customers));
    setCustomers((prev) => {
      // find by name (case-insensitive)
      const idx = prev.findIndex((c) => c.name.trim().toLowerCase() === nameClean.toLowerCase());

      // If editing an existing entry
      if (editing.customerId !== null && editing.entryIndex !== null) {
        const copy = prev.map((c) => ({ ...c, entries: [...(c.entries || [])] }));
        const custIdx = copy.findIndex((c) => c.id === editing.customerId);
        if (custIdx === -1) return prev;
        copy[custIdx].entries[editing.entryIndex] = newEntry;
        copy[custIdx].entries.sort((a, b) => (a.date < b.date ? 1 : -1));
        return copy;
      }

      // If customer exists
      if (idx !== -1) {
        const copy = prev.map((c) => ({ ...c, entries: [...(c.entries || [])] }));
        copy[idx].entries = [...copy[idx].entries, newEntry].sort((a, b) => (a.date < b.date ? 1 : -1));
        setSelectedId(copy[idx].id);
        return copy;
      } else {
        // Create new customer
        const maxId = Math.max(0, ...prev.map((c) => Number(c.id) || 0));
        const newCust = {
          id: maxId + 1,
          name: nameClean,
          entries: [newEntry],
          payments: [],
        };
        setSelectedId(newCust.id);
        return [...prev, newCust];
      }
    });

    showToast("Entry saved. Undo?", () => setCustomers(prevSnapshot));
    setEntryForm({ name: "", date: todayISO(), materials: [emptyMaterial()], grandTotal: 0 });
    setEditing({ customerId: null, entryIndex: null });
    setShowModal(false);
  }

  function deleteEntry(customerId, entryIndex) {
    const prevSnapshot = JSON.parse(JSON.stringify(customers));
    setCustomers((prev) => {
      const copy = prev.map((c) => ({ ...c, entries: [...(c.entries || [])] }));
      const custIdx = copy.findIndex((c) => c.id === customerId);
      if (custIdx === -1) return prev;
      copy[custIdx].entries.splice(entryIndex, 1);
      return copy;
    });
    showToast("Entry deleted. Undo?", () => setCustomers(prevSnapshot));
  }

  // ---- Delete Customer ----
  function deleteCustomer(customerId) {
    const prevSnapshot = JSON.parse(JSON.stringify(customers));
    setCustomers((prev) => {
      const copy = prev.filter((c) => c.id !== customerId);
      if (selectedId === customerId) {
        const nextSelected = copy?.[0]?.id ?? null;
        setSelectedId(nextSelected);
      }
      return copy;
    });
    showToast("Customer deleted. Undo?", () => setCustomers(prevSnapshot));
  }

  // ---- Payment logic ----
  function openPaymentModal(prefill) {
    if (prefill) {
      // editing existing payment
      setEditingPayment({ customerId: selectedCustomer?.id ?? null, paymentIndex: prefill.index });
      setPaymentForm({
        date: prefill.payment.date,
        amount: String(prefill.payment.amount),
        type: prefill.payment.type,
        person: prefill.payment.person || "",
      });
    } else {
      // new payment
      setEditingPayment({ customerId: null, paymentIndex: null });
      setPaymentForm({ date: todayISO(), amount: "", type: "cash", person: "" });
    }
    setShowPaymentModal(true);
  }
  function closePaymentModal() {
    setShowPaymentModal(false);
    setEditingPayment({ customerId: null, paymentIndex: null });
  }
  function savePayment() {
    if (!selectedCustomer) return;
    if (!paymentForm.amount || Number(paymentForm.amount) <= 0) {
      alert("Enter valid amount");
      return;
    }
    if (paymentForm.type === "phonepe" && !paymentForm.person.trim()) {
      alert("Please enter the person name for PhonePe payment");
      return;
    }
    const newPayment = {
      id: `p_${Date.now()}`,
      date: paymentForm.date,
      amount: Number(paymentForm.amount),
      type: paymentForm.type,
      person: paymentForm.type === "phonepe" ? paymentForm.person.trim() : "",
    };
    const prevSnapshot = JSON.parse(JSON.stringify(customers));
    setCustomers((prev) => {
      const copy = prev.map((c) => ({ ...c, payments: [...(c.payments || [])] }));

      // If editing existing payment
      if (editingPayment.customerId !== null && editingPayment.paymentIndex !== null) {
        const custIdx = copy.findIndex((c) => c.id === editingPayment.customerId);
        if (custIdx === -1) return prev;
        const original = copy[custIdx].payments[editingPayment.paymentIndex];
        copy[custIdx].payments[editingPayment.paymentIndex] = { ...newPayment, id: original?.id || newPayment.id };
        copy[custIdx].payments.sort((a, b) => (a.date < b.date ? 1 : -1));
        return copy;
      }

      // Add new payment
      const custIdx = copy.findIndex((c) => c.id === selectedCustomer.id);
      if (custIdx === -1) return prev;
      copy[custIdx].payments.push(newPayment);
      copy[custIdx].payments.sort((a, b) => (a.date < b.date ? 1 : -1));
      return copy;
    });
    showToast(editingPayment.paymentIndex !== null ? "Payment updated. Undo?" : "Payment added. Undo?", () => setCustomers(prevSnapshot));
    setShowPaymentModal(false);
    setEditingPayment({ customerId: null, paymentIndex: null });
  }

  // Delete payment (NEW)
  function deletePayment(customerId, paymentIndex) {
    const prevSnapshot = JSON.parse(JSON.stringify(customers));
    setCustomers((prev) => {
      const copy = prev.map((c) => ({ ...c, payments: [...(c.payments || [])] }));
      const custIdx = copy.findIndex((c) => c.id === customerId);
      if (custIdx === -1) return prev;
      copy[custIdx].payments.splice(paymentIndex, 1);
      return copy;
    });
    showToast("Payment deleted. Undo?", () => setCustomers(prevSnapshot));
  }

  // ---- Print invoice per entry ----
  function printEntry(entry) {
    const customerName = selectedCustomer?.name || "";
    const html = `<!doctype html>
<html> <head> <meta charset="utf-8" /> <title>Invoice - ${customerName} - ${entry.date}</title> <style> body { font-family: Arial, sans-serif; padding: 24px; } h1 { margin: 0 0 6px; } .muted { color: #555; margin-bottom: 16px; } table { width: 100%; border-collapse: collapse; margin-top: 12px; } th, td { border: 1px solid #ddd; padding: 8px; text-align: left; } th { background: #f7f7f7; } .right { text-align: right; } </style> </head> <body> <h1>Invoice</h1> <div class="muted">${customerName} - ${entry.date}</div> <table> <thead> <tr><th>Material</th><th>Qty</th><th>Rate</th><th>GST%</th><th class="right">Amount</th></tr> </thead> <tbody> ${entry.materials
      .map(
        (m) => ` <tr> <td>${m.material}</td> <td>${m.quantity}</td> <td>${formatINR(m.rate)}</td> <td>${m.gst}%</td> <td class="right">${formatINR(m.totalWithGst)}</td> </tr>`
      )
      .join("")} <tr> <td colspan="4" class="right"><strong>Grand Total</strong></td> <td class="right"><strong>${formatINR(entry.grandTotal)}</strong></td> </tr> </tbody> </table> <script>window.print();</script> </body> </html>`;
    const win = window.open("", "_blank");
    if (!win) return;
    win.document.open();
    win.document.write(html);
    win.document.close();
  }

  // ===== NAME AUTOCOMPLETE =====
  const [nameSuggestionsOpen, setNameSuggestionsOpen] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState(-1);
  const nameInputRef = useRef(null);
  const suggestions = useMemo(() => {
    const q = (entryForm.name || "").trim().toLowerCase();
    if (!q) return [];
    return customers
      .map((c) => c.name)
      .filter((nm) => nm.toLowerCase().startsWith(q))
      .slice(0, 8);
  }, [customers, entryForm.name]);
  function isExactCustomerName(val) {
    const q = (val || "").trim().toLowerCase();
    return customers.some((c) => c.name.toLowerCase() === q);
  }
  useEffect(() => {
    const val = (entryForm.name || "").trim();
    const hasTyped = val !== prefilledNameRef.current.trim();
    const showable = hasTyped && val.length >= 1 && suggestions.length > 0 && !isExactCustomerName(val);
    setNameSuggestionsOpen(showable);
    setActiveSuggestion(-1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryForm.name, suggestions.length]);
  function selectSuggestion(name) {
    setEntryForm((prev) => ({ ...prev, name }));
    prefilledNameRef.current = name;
    const cust = customers.find((c) => c.name.toLowerCase() === name.toLowerCase());
    if (cust) setSelectedId(cust.id);
    setNameSuggestionsOpen(false);
  }
  function onNameKeyDown(e) {
    if (!nameSuggestionsOpen || suggestions.length === 0) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveSuggestion((i) => (i + 1) % suggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveSuggestion((i) => (i - 1 + suggestions.length) % suggestions.length);
    } else if (e.key === "Enter") {
      if (activeSuggestion >= 0 && activeSuggestion < suggestions.length) {
        e.preventDefault();
        selectSuggestion(suggestions[activeSuggestion]);
      }
    } else if (e.key === "Escape") {
      setNameSuggestionsOpen(false);
      setActiveSuggestion(-1);
    }
  }

  // ---- Top Dues button & modal ----
  const [showTopDues, setShowTopDues] = useState(false);
  const topDues = useMemo(() => {
    const withBalances = customers.map((c) => ({ id: c.id, name: c.name, balance: customerBalance(c) }));
    return withBalances.sort((a, b) => b.balance - a.balance).slice(0, 5);
  }, [customers]);

  function initialsLocal(name) {
    return initials(name);
  }

  /* ====================== UI ====================== */
  return (
    <div className="layout">
      {/* Sidebar */}
      <aside className="sidebar">
        <div className="sidebar-header">
          <h2>Customers</h2>
          <input className="search" placeholder="Search name…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="customer-list">
          {filteredCustomers.map((c) => (
            <button
              key={c.id}
              className={`customer-item ${c.id === selectedId ? "active" : ""}`}
              onClick={() => setSelectedId(c.id)}
              title={c.name}
            >
              {/* Customer avatars/initials */}
              <span className="avatar">{initialsLocal(c.name)}</span>
              <span className="customer-name">{c.name}</span>
              <span className="customer-balance">{formatINR(customerBalance(c))}</span>

              {/* Inline delete icon on the right */}
              <span
                className="icon-btn small x"
                onClick={(e) => {
                  e.stopPropagation();
                  if (window.confirm(`Delete customer "${c.name}" and all their data?`)) {
                    deleteCustomer(c.id);
                  }
                }}
                title="Delete customer"
                aria-label="Delete customer"
              >
                ✕
              </span>
            </button>
          ))}
          {filteredCustomers.length === 0 && <div className="empty">No customers found</div>}
        </div>
      </aside>

      {/* Main */}
      <main className="main">
        <div className="main-header">
          <div>
            <h1>Material and Payment Record</h1>
            {selectedCustomer && (
              <div className="sub">
                <span className="pill">{selectedCustomer.name}</span>
                <span className="pill total">Balance: {formatINR(customerBalance(selectedCustomer))}</span>
              </div>
            )}
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="btn primary" onClick={() => openNewEntryModal(selectedCustomer?.name || "")}>
              + New Entry
            </button>
            {selectedCustomer && (
              <>
                <button className="btn" onClick={() => openPaymentModal()}>
                  + Add Payment
                </button>
                <button
                  className="btn danger"
                  onClick={() => {
                    if (window.confirm(`Delete customer "${selectedCustomer.name}" and all their entries/payments?`)) {
                      deleteCustomer(selectedCustomer.id);
                    }
                  }}
                >
                  Delete Customer
                </button>
              </>
            )}
            <button className="btn" onClick={() => setShowTopDues(true)}>
              Top Dues
            </button>
          </div>
        </div>

        {/* Global Outstanding & Received */}
        <div className="global-summary">
          <div className="summary-box outstanding">
            <div className="summary-label">Outstanding Amount</div>
            <div className="summary-value">{formatINR(globalTotals.outstanding)}</div>
          </div>
          <div className="summary-box received">
            <div className="summary-label">Received Total</div>
            <div className="summary-value">{formatINR(globalTotals.received)}</div>
          </div>
        </div>

        {/* Filters */}
        <div className="filters-row">
          <div className="filters">
            <label>Range</label>
            <div className="segmented">
              <button className={filterPreset === "all" ? "active" : ""} onClick={() => setFilterPreset("all")}>All</button>
              <button className={filterPreset === "week" ? "active" : ""} onClick={() => setFilterPreset("week")}>This Week</button>
              <button className={filterPreset === "month" ? "active" : ""} onClick={() => setFilterPreset("month")}>This Month</button>
              <button className={filterPreset === "custom" ? "active" : ""} onClick={() => setFilterPreset("custom")}>Custom</button>
            </div>
            {filterPreset === "custom" && (
              <div className="range">
                <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
                <span>to</span>
                <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
              </div>
            )}
          </div>
        </div>

        {/* Summary + Lists */}
        {selectedCustomer && (
          <div className="card entries-card" style={{ padding: 0 }}>
            <div className="summary-card">
              <div className="summary-row">
                <div className="summary-item">
                  <div className="summary-label">Total Entries</div>
                  <div className="summary-value">{formatINR(filteredTotals.totalEntries)}</div>
                </div>
                <div className="summary-item">
                  <div className="summary-label">Total Payments</div>
                  <div className="summary-value">{formatINR(filteredTotals.totalPayments)}</div>
                </div>
                <div className="summary-item">
                  <div className="summary-label">Balance</div>
                  <div className="summary-value balance" data-positive={filteredTotals.balance > 0 ? "true" : "false"}>
                    {formatINR(filteredTotals.balance)}
                  </div>
                </div>
              </div>
            </div>

            {/* Entries table */}
            {filteredEntries.length > 0 && (
              <>
                <h3>Entries</h3>
                <table className="entries-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Materials</th>
                      <th>Grand Total</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredEntries.map((entry, idx) => (
                      <tr key={entry.id || idx}>
                        <td>{entry.date}</td>
                        <td className="material-cell">
                          <ul style={{ margin: 0, paddingLeft: 16 }}>
                            {entry.materials.map((m, j) => (
                              <li key={j}>
                                {m.material} — {m.quantity} × {m.rate} (GST {m.gst}%) = {formatINR(m.totalWithGst)}
                              </li>
                            ))}
                          </ul>
                        </td>
                        <td>{formatINR(entry.grandTotal)}</td>
                        <td>
                          <button
                            className="btn"
                            onClick={() => {
                              setEditing({ customerId: selectedCustomer.id, entryIndex: idx });
                              setEntryForm({ name: selectedCustomer.name, date: entry.date, materials: entry.materials.map((mm) => ({ ...mm })), grandTotal: entry.grandTotal });
                              prefilledNameRef.current = selectedCustomer.name;
                              setShowModal(true);
                            }}
                          >
                            Edit
                          </button>{" "}
                          <button className="btn" onClick={() => deleteEntry(selectedCustomer.id, idx)}>Delete</button>{" "}
                          <button className="btn" onClick={() => printEntry(entry)}>Print</button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}

            {/* Payments table */}
            <h3>Payments</h3>
            <table className="entries-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Amount</th>
                  <th>Type</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredPayments.map((p) => {
                  const fullIdx = (selectedCustomer.payments || []).findIndex((x) => x.id === p.id);
                  return (
                    <tr key={p.id}>
                      <td>{p.date}</td>
                      <td>{formatINR(p.amount)}</td>
                      <td>{p.type === "phonepe" ? `PhonePe${p.person ? ` — ${p.person}` : ""}` : "Cash"}</td>
                      <td>
                        <button className="btn" onClick={() => openPaymentModal({ payment: p, index: fullIdx })}>Edit</button>{" "}
                        <button className="btn" onClick={() => deletePayment(selectedCustomer.id, fullIdx)}>Delete</button>
                      </td>
                    </tr>
                  );
                })}
                {filteredPayments.length === 0 && (
                  <tr>
                    <td colSpan="4" style={{ color: "#6b7280" }}>
                      No payments in selected range
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </main>

      {/* Entry Modal */}
      {showModal && (
        <div className="modal-backdrop" onClick={closeModal}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{editing.entryIndex !== null ? "Edit Entry" : "New Entry"}</h3>
              <button className="icon-btn" onClick={closeModal}>✕</button>
            </div>
            <div className="form">
              <div className="field">
                <label>Name</label>
                <div style={{ position: "relative" }}>
                  <input
                    ref={nameInputRef}
                    type="text"
                    name="name"
                    autoComplete="off"
                    value={entryForm.name}
                    onChange={handleFormChange}
                    onKeyDown={onNameKeyDown}
                    onBlur={() => setTimeout(() => setNameSuggestionsOpen(false), 120)}
                    onFocus={() => {
                      const val = (entryForm.name || "").trim();
                      const hasTyped = val !== prefilledNameRef.current.trim();
                      const showable = hasTyped && val.length >= 1 && suggestions.length > 0 && !isExactCustomerName(val);
                      setNameSuggestionsOpen(showable);
                    }}
                  />
                  {nameSuggestionsOpen && suggestions.length > 0 && (
                    <div className="autocomplete-panel">
                      {suggestions.map((s, idx) => (
                        <div key={s} className={`autocomplete-item ${idx === activeSuggestion ? "active" : ""}`} onMouseDown={(e) => e.preventDefault()} onClick={() => selectSuggestion(s)}>{s}</div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
              <div className="field">
                <label>Date</label>
                <input type="date" name="date" value={entryForm.date} onChange={handleFormChange} />
              </div>
              <h4>Materials</h4>
              {entryForm.materials.map((m, i) => (
                <div key={i} className="grid-3" style={{ alignItems: "center", gap: 8 }}>
                  <input name="material" placeholder="Material" value={m.material} onChange={(e) => handleFormChange(e, i)} />
                  <input name="quantity" type="number" placeholder="Qty" value={m.quantity} onChange={(e) => handleFormChange(e, i)} />
                  <input name="rate" type="number" placeholder="Rate" value={m.rate} onChange={(e) => handleFormChange(e, i)} />
                  <select name="gst" value={m.gst} onChange={(e) => handleFormChange(e, i)} style={{ width: 120 }}>
                    <option value="">GST</option>
                    <option value="5">5%</option>
                    <option value="18">18%</option>
                  </select>
                  <input value={m.totalWithGst ? Number(m.totalWithGst).toFixed(2) : ""} readOnly />
                  <button className="btn" onClick={() => removeMaterialRow(i)}>Remove</button>
                </div>
              ))}
              <div style={{ marginTop: 8 }}>
                <button className="btn" onClick={addMaterialRow}>+ Add Material</button>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end", gap: 12, marginTop: 8 }}>
                <div style={{ alignSelf: "center", fontWeight: 700 }}>Grand Total: {formatINR(entryForm.grandTotal)}</div>
              </div>
            </div>
            <div className="modal-actions">
              <button className="btn" onClick={closeModal}>Cancel</button>
              <button className="btn primary" onClick={saveEntry}>Save</button>
            </div>
          </div>
        </div>
      )}

      {/* Payment Modal */}
      {showPaymentModal && (
        <div className="modal-backdrop" onClick={closePaymentModal}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>{editingPayment.paymentIndex !== null ? "Edit Payment" : "Add Payment"}</h3>
              <button className="icon-btn" onClick={closePaymentModal}>✕</button>
            </div>
            <div className="form">
              <div className="field">
                <label>Date</label>
                <input type="date" value={paymentForm.date} onChange={(e) => setPaymentForm({ ...paymentForm, date: e.target.value })} />
              </div>
              <div className="field">
                <label>Amount</label>
                <input type="number" value={paymentForm.amount} onChange={(e) => setPaymentForm({ ...paymentForm, amount: e.target.value })} />
              </div>

              {/* Payment Type */}
              <div className="field">
                <label>Payment Type</label>
                <select value={paymentForm.type} onChange={(e) => setPaymentForm({ ...paymentForm, type: e.target.value })}>
                  <option value="cash">Cash</option>
                  <option value="phonepe">PhonePe</option>
                </select>
              </div>

              {/* Conditional Person field */}
              {paymentForm.type === "phonepe" && (
                <div className="field">
                  <label>Person (PhonePe)</label>
                  <input type="text" placeholder="Enter person name" value={paymentForm.person} onChange={(e) => setPaymentForm({ ...paymentForm, person: e.target.value })} />
                </div>
              )}
            </div>
            <div className="modal-actions">
              <button className="btn" onClick={closePaymentModal}>Cancel</button>
              <button className="btn primary" onClick={savePayment}>Save</button>
            </div>
          </div>
        </div>
      )}

      {/* Top Dues modal */}
      {showTopDues && (
        <div className="modal-backdrop" onClick={() => setShowTopDues(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h3>Top Dues</h3>
              <button className="icon-btn" onClick={() => setShowTopDues(false)}>✕</button>
            </div>
            <div className="form" style={{ paddingTop: 8 }}>
              <div className="top-list">
                {topDues.map((c) => (
                  <div key={c.id} className="top-item">
                    <span className="avatar sm">{initialsLocal(c.name)}</span>
                    <span className="top-name">{c.name}</span>
                    <span className="top-amt">{formatINR(c.balance)}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="modal-actions">
              <button className="btn" onClick={() => setShowTopDues(false)}>Close</button>
            </div>
          </div>
        </div>
      )}

      {/* Toast for Undo */}
      {toast.show && (
        <div className="toast">
          <span>{toast.msg}</span>
          {toast.undo && (
            <button className="btn link" onClick={() => { toast.undo(); hideToast(); }}>Undo</button>
          )}
          <button className="icon-btn x" onClick={hideToast}>✕</button>
        </div>
      )}
    </div>
  );
}

