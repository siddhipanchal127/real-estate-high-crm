(() => {
  const $ = (selector) => document.querySelector(selector);
  const state = {
    token: localStorage.getItem("crm-token"),
    user: null,
    leads: [],
    customerCursors: [null],
    customerPage: 0,
    customerRequest: 0,
    customerSearchTimer: null,
    bookingCursors: [null],
    bookingPage: 0,
    bookingRequest: 0,
    bookingSearchTimer: null,
  };
  const theme = localStorage.getItem("crm-theme") || "light";
  document.documentElement.dataset.theme = theme;
  $("#theme-toggle").addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem("crm-theme", next);
  });

  async function api(url, options = {}) {
    const response = await fetch(url, {
      ...options,
      headers: {
        "Content-Type": "application/json",
        ...(state.token ? { Authorization: `Bearer ${state.token}` } : {}),
        ...options.headers,
      },
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(payload.error || "Something went wrong");
      error.payload = payload;
      throw error;
    }
    return payload;
  }

  function showToast(message) {
    const toast = $("#toast");
    toast.textContent = message;
    toast.classList.add("visible");
    window.setTimeout(() => toast.classList.remove("visible"), 2600);
  }

  function pretty(value) {
    return value.replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
  }

  function setDashboardDate() {
    const now = new Date();
    const weekday = now.toLocaleDateString("en-US", { weekday: "long" });
    const date = now.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    $("#dashboard-date").textContent = `${weekday.toUpperCase()} · ${date.toUpperCase()}, YOUR WAY`;
  }
  setDashboardDate();
  window.setInterval(setDashboardDate, 60 * 1000);

  function renderLeads(leads) {
    const filteredStage = $("#stage-filter").value;
    const visible = filteredStage ? leads.filter((lead) => lead.stage === filteredStage) : leads;
    $("#lead-count").textContent = String(leads.length);
    $("#empty-state").hidden = visible.length > 0;
    $("#lead-rows").innerHTML = visible.map((lead) => `
      <tr class="lead-row" data-lead-id="${lead.id}" tabindex="0" aria-label="Open ${escapeHtml(lead.fullName)}">
        <td><div class="lead-person"><span class="lead-initial">${lead.fullName.slice(0, 1).toUpperCase()}</span><span><strong>${escapeHtml(lead.fullName)}</strong><small>${escapeHtml(lead.email || lead.phone || "No contact details")}</small></span></div></td>
        <td>${pretty(lead.propertyType)}<small class="muted">${lead.preferredArea ? ` · ${escapeHtml(lead.preferredArea)}` : ""}</small></td>
        <td>${pretty(lead.source)}</td>
        <td><span class="stage-pill" data-stage="${lead.stage}">${pretty(lead.stage)}</span></td>
        <td>${new Date(`${lead.createdAt.replace(" ", "T")}Z`).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</td>
      </tr>
    `).join("");
    const open = leads.filter((lead) => !["won", "lost"].includes(lead.stage)).length;
    const viewings = leads.filter((lead) => lead.stage === "viewing_scheduled").length;
    const won = leads.filter((lead) => lead.stage === "won").length;
    $("#metrics").innerHTML = [
      ["All leads", leads.length],
      ["In progress", open],
      ["Viewings", viewings],
      ["Closed won", won],
    ].map(([label, count]) => `<div class="metric"><span>${label}</span><strong>${count}</strong></div>`).join("");
  }

  function setCustomerState(stateName, message) {
    const states = ["customer-loading", "customer-error", "customer-empty", "customer-no-results"];
    for (const name of states) $(`#${name}`).hidden = name !== stateName;
    $("#customer-table-wrap").hidden = stateName !== null;
    $("#customer-pagination").hidden = stateName === "customer-loading" || stateName === "customer-error";
    if (message) $("#customer-error-message").textContent = message;
  }

  function renderCustomers(customers, pagination) {
    $("#customer-count").textContent = `${customers.length} ${customers.length === 1 ? "customer" : "customers"} on this page`;
    $("#customer-rows").innerHTML = customers.map((customer) => {
      const initial = customer.fullName.trim().slice(0, 1).toUpperCase();
      const registeredAt = new Date(customer.createdAt);
      const dateLabel = Number.isNaN(registeredAt.getTime())
        ? "Date unavailable"
        : registeredAt.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
      return `
        <tr>
          <td><div class="lead-person"><span class="lead-initial">${escapeHtml(initial)}</span><strong>${escapeHtml(customer.fullName)}</strong></div></td>
          <td><a class="customer-email" href="mailto:${escapeHtml(customer.email)}">${escapeHtml(customer.email)}</a></td>
          <td>${customer.phone ? escapeHtml(customer.phone) : '<span class="muted">Not provided</span>'}</td>
          <td><time datetime="${escapeHtml(customer.createdAt)}">${escapeHtml(dateLabel)}</time></td>
        </tr>
      `;
    }).join("");
    $("#customer-page-label").textContent = `Page ${state.customerPage + 1}`;
    $("#customer-previous").disabled = state.customerPage === 0;
    $("#customer-next").disabled = !pagination.hasMore;
    setCustomerState(customers.length
      ? null
      : ($("#customer-search").value.trim() ? "customer-no-results" : "customer-empty"));
  }

  async function loadCustomers() {
    const requestId = ++state.customerRequest;
    setCustomerState("customer-loading");
    $("#customer-count").textContent = "Updating directory…";
    const params = new URLSearchParams({ limit: "25" });
    const search = $("#customer-search").value.trim();
    const cursor = state.customerCursors[state.customerPage];
    if (search) params.set("search", search);
    if (cursor) params.set("cursor", cursor);

    try {
      const result = await api(`/api/admin/customers?${params}`);
      if (requestId !== state.customerRequest) return;
      renderCustomers(result.customers, result.pagination);
      state.customerCursors[state.customerPage + 1] = result.pagination.nextCursor;
      state.customerCursors.length = state.customerPage + 2;
    } catch (error) {
      if (requestId !== state.customerRequest) return;
      $("#customer-count").textContent = "Directory unavailable";
      setCustomerState("customer-error", error.message);
    }
  }

  function setBookingState(stateName, message) {
    const states = ["booking-loading", "booking-error", "booking-empty", "booking-no-results"];
    for (const name of states) $(`#${name}`).hidden = name !== stateName;
    $("#booking-table-wrap").hidden = stateName !== null;
    $("#booking-pagination").hidden = stateName === "booking-loading" || stateName === "booking-error";
    if (message) $("#booking-error-message").textContent = message;
  }

  function formatBookingDate(value) {
    const [year, month, day] = value.split("-").map(Number);
    const date = new Date(year, month - 1, day);
    return Number.isNaN(date.getTime())
      ? "Date unavailable"
      : date.toLocaleDateString(undefined, { dateStyle: "medium" });
  }

  function formatBookingAmount(amountMinor, currency) {
    try {
      const formatter = new Intl.NumberFormat(undefined, { style: "currency", currency });
      const fractionDigits = formatter.resolvedOptions().maximumFractionDigits;
      const minor = BigInt(amountMinor);
      if (minor < 0n) throw new RangeError("Booking amount cannot be negative");
      const scale = 10n ** BigInt(fractionDigits);
      const wholeAmount = minor / scale;
      const parts = formatter.formatToParts(wholeAmount);
      if (fractionDigits > 0) {
        const fraction = new Intl.NumberFormat(undefined, {
          useGrouping: false,
          minimumIntegerDigits: fractionDigits,
          maximumFractionDigits: 0,
        }).format(Number(minor % scale));
        const decimal = new Intl.NumberFormat(undefined)
          .formatToParts(1.1)
          .find((part) => part.type === "decimal")?.value || ".";
        let insertionIndex = 0;
        parts.forEach((part, index) => {
          if (part.type === "integer" || part.type === "group") insertionIndex = index + 1;
        });
        parts.splice(insertionIndex, 0,
          { type: "decimal", value: decimal },
          { type: "fraction", value: fraction });
      }
      return parts.map((part) => part.value).join("");
    } catch {
      return `${amountMinor} ${currency}`;
    }
  }

  function renderBookings(bookings, pagination) {
    $("#booking-count").textContent = `${bookings.length} ${bookings.length === 1 ? "booking" : "bookings"} on this page`;
    $("#booking-rows").innerHTML = bookings.map((booking) => {
      const status = String(booking.status);
      const bookingId = escapeHtml(booking.id);
      const customerName = escapeHtml(booking.customerName);
      const actions = status === "pending"
        ? `<div class="booking-action-group">
             <button class="booking-action booking-action-approve" type="button" data-booking-decision="approve" data-booking-id="${bookingId}" aria-label="Approve booking for ${customerName}">Approve</button>
             <button class="booking-action booking-action-reject" type="button" data-booking-decision="reject" data-booking-id="${bookingId}" aria-label="Reject booking for ${customerName}">Reject</button>
           </div>`
        : '<span class="muted">—</span>';
      return `
        <tr>
          <td><div class="booking-customer"><strong>${customerName}</strong><a href="mailto:${escapeHtml(booking.customerEmail)}">${escapeHtml(booking.customerEmail)}</a></div></td>
          <td><div class="booking-property"><strong>${escapeHtml(booking.propertyName)}</strong><span>${escapeHtml(booking.propertyAddress)}</span></div></td>
          <td><time datetime="${escapeHtml(booking.bookingDate)}">${escapeHtml(formatBookingDate(booking.bookingDate))}</time></td>
          <td class="booking-amount">${escapeHtml(formatBookingAmount(booking.amountMinor, booking.currency))}</td>
          <td><span class="booking-status" data-status="${escapeHtml(status)}">${escapeHtml(pretty(status))}</span></td>
          <td>${actions}</td>
        </tr>
      `;
    }).join("");
    $("#booking-page-label").textContent = `Page ${state.bookingPage + 1}`;
    $("#booking-previous").disabled = state.bookingPage === 0;
    $("#booking-next").disabled = !pagination.hasMore;
    const hasFilters = $("#booking-search").value.trim() || $("#booking-status-filter").value;
    setBookingState(bookings.length
      ? null
      : (hasFilters || state.bookingPage > 0 ? "booking-no-results" : "booking-empty"));
  }

  async function loadBookings() {
    const requestId = ++state.bookingRequest;
    setBookingState("booking-loading");
    $("#booking-count").textContent = "Updating booking directory…";
    const params = new URLSearchParams({ limit: "25" });
    const search = $("#booking-search").value.trim();
    const status = $("#booking-status-filter").value;
    const cursor = state.bookingCursors[state.bookingPage];
    if (search) params.set("search", search);
    if (status) params.set("status", status);
    if (cursor) params.set("cursor", cursor);

    try {
      const result = await api(`/api/admin/bookings?${params}`);
      if (requestId !== state.bookingRequest) return;
      renderBookings(result.bookings, result.pagination);
      state.bookingCursors[state.bookingPage + 1] = result.pagination.nextCursor;
      state.bookingCursors.length = state.bookingPage + 2;
    } catch (error) {
      if (requestId !== state.bookingRequest) return;
      $("#booking-count").textContent = "Directory unavailable";
      setBookingState("booking-error", error.message);
    }
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[char]);
  }

  async function loadDashboard() {
    const [me, result] = await Promise.all([api("/api/auth/me"), api("/api/leads")]);
    state.user = me;
    state.leads = result.leads;
    $("#login-view").hidden = true;
    $("#dashboard-view").hidden = false;
    $("#user-chip").hidden = false;
    $("#user-chip").textContent = `${me.fullName} · ${me.role}`;
    $("#account-button").hidden = false;
    $("#account-email").value = me.email;
    const initials = me.fullName.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
    $("#avatar").textContent = initials;
    $("#signout").hidden = false;
    if (me.role === "admin" || me.role === "manager") {
      $("#customers-nav").hidden = false;
      $("#team-nav").hidden = false;
      $("#team").hidden = false;
      $("#customers").hidden = false;
      const team = await api("/api/users");
      $("#team-rows").innerHTML = team.users.map((user) => `
        <tr>
          <td><div class="lead-person"><span class="lead-initial">${escapeHtml(user.fullName[0].toUpperCase())}</span><strong>${escapeHtml(user.fullName)}</strong></div></td>
          <td>${escapeHtml(user.email)}</td>
          <td><span class="role-pill">${escapeHtml(user.role)}</span></td>
          <td><span class="online-status">Active</span></td>
        </tr>
      `).join("");
      $("#bookings-nav").hidden = false;
      $("#bookings").hidden = false;
      await Promise.all([loadCustomers(), loadBookings()]);
    }
    renderLeads(state.leads);
  }

  $("#login-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    $("#login-error").textContent = "";
    const form = new FormData(event.currentTarget);
    try {
      const result = await api("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: form.get("email"), password: form.get("password") }),
      });
      state.token = result.token;
      localStorage.setItem("crm-token", state.token);
      await loadDashboard();
    } catch (error) {
      $("#login-error").textContent = error.message;
    }
  });

  $("#signout").addEventListener("click", () => {
    localStorage.removeItem("crm-token");
    state.token = null;
    window.location.reload();
  });

  $("#stage-filter").addEventListener("change", () => renderLeads(state.leads));
  $("#customer-search").addEventListener("input", () => {
    window.clearTimeout(state.customerSearchTimer);
    state.customerSearchTimer = window.setTimeout(() => {
      state.customerCursors = [null];
      state.customerPage = 0;
      loadCustomers();
    }, 250);
  });
  $("#customer-retry").addEventListener("click", () => loadCustomers());
  $("#customer-previous").addEventListener("click", () => {
    if (state.customerPage === 0) return;
    state.customerPage -= 1;
    loadCustomers();
  });
  $("#customer-next").addEventListener("click", () => {
    if (!state.customerCursors[state.customerPage + 1]) return;
    state.customerPage += 1;
    loadCustomers();
  });
  $("#booking-search").addEventListener("input", () => {
    window.clearTimeout(state.bookingSearchTimer);
    state.bookingSearchTimer = window.setTimeout(() => {
      state.bookingCursors = [null];
      state.bookingPage = 0;
      loadBookings();
    }, 250);
  });
  $("#booking-status-filter").addEventListener("change", () => {
    state.bookingCursors = [null];
    state.bookingPage = 0;
    loadBookings();
  });
  $("#booking-retry").addEventListener("click", () => loadBookings());
  $("#booking-previous").addEventListener("click", () => {
    if (state.bookingPage === 0) return;
    state.bookingPage -= 1;
    loadBookings();
  });
  $("#booking-next").addEventListener("click", () => {
    if (!state.bookingCursors[state.bookingPage + 1]) return;
    state.bookingPage += 1;
    loadBookings();
  });
  $("#booking-rows").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-booking-decision]");
    if (!button || button.disabled) return;
    const bookingId = button.dataset.bookingId;
    const decision = button.dataset.bookingDecision;
    if (!bookingId || (decision !== "approve" && decision !== "reject")) return;
    const rowButtons = Array.from(button.closest("tr").querySelectorAll("button"));
    const labels = rowButtons.map((actionButton) => actionButton.textContent);
    rowButtons.forEach((actionButton) => { actionButton.disabled = true; });
    button.textContent = decision === "approve" ? "Approving…" : "Rejecting…";
    $("#booking-action-error").hidden = true;
    try {
      await api(`/api/admin/bookings/${encodeURIComponent(bookingId)}/decision`, {
        method: "PATCH",
        body: JSON.stringify({ decision }),
      });
      showToast(`Booking ${decision === "approve" ? "approved" : "rejected"}.`);
      state.bookingCursors = [null];
      state.bookingPage = 0;
      await loadBookings();
    } catch (error) {
      $("#booking-action-error").textContent = error.message;
      $("#booking-action-error").hidden = false;
      rowButtons.forEach((actionButton, index) => {
        actionButton.disabled = false;
        actionButton.textContent = labels[index];
      });
    }
  });
  document.querySelectorAll(".sidebar nav .nav-link[href^='#']").forEach((link) => {
    link.addEventListener("click", () => {
      document.querySelectorAll(".sidebar nav .nav-link").forEach((item) => item.classList.remove("active"));
      link.classList.add("active");
      $(".breadcrumbs strong").textContent = link.getAttribute("aria-label") || link.textContent.trim();
    });
  });
  $("#lead-rows").addEventListener("click", (event) => {
    const row = event.target.closest("[data-lead-id]");
    if (row) openLead(row.dataset.leadId);
  });
  $("#lead-rows").addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const row = event.target.closest("[data-lead-id]");
    if (row) {
      event.preventDefault();
      openLead(row.dataset.leadId);
    }
  });

  async function openLead(leadId) {
    $("#stage-form-error").textContent = "";
    try {
      const [leadResult, historyResult] = await Promise.all([
        api(`/api/leads/${leadId}`),
        api(`/api/leads/${leadId}/history`),
      ]);
      const lead = leadResult.lead;
      $("#lead-detail-name").textContent = lead.fullName;
      $("#lead-detail-meta").textContent = `${pretty(lead.source)} · Added ${new Date(`${lead.createdAt.replace(" ", "T")}Z`).toLocaleDateString()}`;
      $("#lead-detail-email").textContent = lead.email || "Not provided";
      $("#lead-detail-phone").textContent = lead.phone || "Not provided";
      $("#lead-detail-property").textContent = pretty(lead.propertyType);
      $("#lead-detail-area").textContent = lead.preferredArea || "Not specified";
      $("#stage-lead-id").value = lead.id;
      $("#stage-select").value = lead.stage;
      $("#stage-note").value = "";
      $("#lead-history").innerHTML = historyResult.history.length
        ? historyResult.history.slice().reverse().map((item) => `
          <div class="history-item">
            <strong>${pretty(item.toStage)}</strong>
            ${item.note ? ` — ${escapeHtml(item.note)}` : ""}
            <br>${escapeHtml(item.changedBy)} · ${new Date(`${item.changedAt.replace(" ", "T")}Z`).toLocaleString()}
          </div>
        `).join("")
        : '<div class="history-item">No activity recorded.</div>';
      $("#lead-detail-dialog").showModal();
    } catch (error) {
      showToast(error.message);
    }
  }

  $("#stage-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const leadId = $("#stage-lead-id").value;
    $("#stage-form-error").textContent = "";
    try {
      await api(`/api/leads/${leadId}/stage`, {
        method: "PATCH",
        body: JSON.stringify({
          stage: $("#stage-select").value,
          note: $("#stage-note").value,
        }),
      });
      $("#lead-detail-dialog").close();
      await loadDashboard();
      showToast("Pipeline updated.");
    } catch (error) {
      $("#stage-form-error").textContent = error.message;
    }
  });
  $("#new-lead-button").addEventListener("click", () => $("#lead-dialog").showModal());
  $("#account-button").addEventListener("click", () => {
    $("#account-form").reset();
    $("#account-email").value = state.user.email;
    $("#account-form-error").textContent = "";
    $("#account-dialog").showModal();
  });
  $("#account-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const credentials = Object.fromEntries(form.entries());
    if (!credentials.newPassword) delete credentials.newPassword;
    $("#account-form-error").textContent = "";
    try {
      const result = await api("/api/auth/credentials", {
        method: "PATCH",
        body: JSON.stringify(credentials),
      });
      $("#account-dialog").close();
      event.currentTarget.reset();
      await loadDashboard();
      showToast(`Sign-in updated for ${result.email}.`);
    } catch (error) {
      $("#account-form-error").textContent = error.message;
    }
  });
  $("#lead-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const lead = Object.fromEntries(form.entries());
    for (const key of ["email", "phone", "preferredArea"]) {
      if (!lead[key]) delete lead[key];
    }
    $("#lead-form-error").textContent = "";
    try {
      await api("/api/leads", { method: "POST", body: JSON.stringify(lead) });
      $("#lead-dialog").close();
      event.currentTarget.reset();
      await loadDashboard();
      showToast("Lead added to your desk.");
    } catch (error) {
      const duplicate = error.payload?.duplicateOf;
      $("#lead-form-error").textContent = duplicate
        ? `Possible duplicate: matched by ${pretty(duplicate.matchReason)}.`
        : error.message;
    }
  });

  if (state.token) {
    loadDashboard().catch(() => {
      localStorage.removeItem("crm-token");
      state.token = null;
    });
  }
})();
