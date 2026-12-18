(() => {
  const $ = (selector) => document.querySelector(selector);
  const state = { token: localStorage.getItem("crm-token"), user: null, leads: [] };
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
      $("#team-nav").hidden = false;
      $("#team").hidden = false;
      const team = await api("/api/users");
      $("#team-rows").innerHTML = team.users.map((user) => `
        <tr>
          <td><div class="lead-person"><span class="lead-initial">${escapeHtml(user.fullName[0].toUpperCase())}</span><strong>${escapeHtml(user.fullName)}</strong></div></td>
          <td>${escapeHtml(user.email)}</td>
          <td><span class="role-pill">${escapeHtml(user.role)}</span></td>
          <td><span class="online-status">Active</span></td>
        </tr>
      `).join("");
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
