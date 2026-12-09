// Accounted4Tax Practice Manager — Clients

const CLIENT_TYPES = [
  { value: 'sole_trader', label: 'Sole trader' },
  { value: 'ltd', label: 'Limited company' },
  { value: 'landlord', label: 'Landlord' },
  { value: 'individual', label: 'Individual / Director' }
];

const CLIENT_STATUSES = [
  { value: 'onboarding', label: 'Onboarding' },
  { value: 'active', label: 'Active' },
  { value: 'archived', label: 'Archived' }
];

function clientTypeLabel(v) {
  return (CLIENT_TYPES.find(t => t.value === v) || {}).label || v || '—';
}

function statusPill(status) {
  const cls = { active: 'pill-green', onboarding: 'pill-amber', archived: 'pill-grey' }[status] || 'pill-grey';
  const label = (CLIENT_STATUSES.find(s => s.value === status) || {}).label || status || '—';
  return `<span class="pill ${cls}">${label}</span>`;
}

const ClientsPage = {
  allClients: [],
  filterText: '',
  filterType: '',
  filterStatus: '',

  async render() {
    const el = App.content();
    el.innerHTML = `<div class="page-loading">Loading clients…</div>`;

    const [{ data, error }, portalRes] = await Promise.all([
      sb.from('clients').select('*').order('full_name', { ascending: true }),
      sb.rpc('portal_activity'),
    ]);
    this.portalNew = {};
    (portalRes.data || []).forEach(r => { this.portalNew[r.client_id] = r.new_messages + r.new_uploads + r.approved + r.changes; });
    if (error) {
      el.innerHTML = `<div class="page-error">Could not load clients: ${error.message}</div>`;
      return;
    }
    this.allClients = (data || []).sort((a, b) => pmClientName(a).localeCompare(pmClientName(b), 'en', { sensitivity: 'base' }));
    try { this.dirs = await CompanyPeople.directorships(); } catch (_) { this.dirs = {}; }
    this.renderList();
  },

  renderList() {
    const el = App.content();
    el.innerHTML = `
      <div class="page-toolbar">
        <input type="search" id="client-search" class="input" placeholder="Search clients by name or email…" value="${this.filterText}" />
        <select id="filter-type" class="input input-select">
          <option value="">All types</option>
          ${CLIENT_TYPES.map(t => `<option value="${t.value}" ${this.filterType === t.value ? 'selected' : ''}>${t.label}</option>`).join('')}
        </select>
        <select id="filter-status" class="input input-select">
          <option value="">All statuses</option>
          ${CLIENT_STATUSES.map(s => `<option value="${s.value}" ${this.filterStatus === s.value ? 'selected' : ''}>${s.label}</option>`).join('')}
        </select>
        <button id="add-client-btn" class="btn btn-primary">+ Add client</button>
      </div>
      <div id="clients-table-wrap"></div>
    `;

    document.getElementById('client-search').addEventListener('input', (e) => {
      this.filterText = e.target.value;
      this.renderTable();
    });
    document.getElementById('filter-type').addEventListener('change', (e) => {
      this.filterType = e.target.value;
      this.renderTable();
    });
    document.getElementById('filter-status').addEventListener('change', (e) => {
      this.filterStatus = e.target.value;
      this.renderTable();
    });
    document.getElementById('add-client-btn').addEventListener('click', () => Router.go('/clients/new'));

    this.renderTable();
  },

  filteredClients() {
    const q = this.filterText.trim().toLowerCase();
    return this.allClients.filter(c => {
      if (this.filterType && c.client_type !== this.filterType) return false;
      if (this.filterStatus && c.status !== this.filterStatus) return false;
      if (q && !(`${c.full_name} ${c.company_name || ''} ${c.email || ''}`.toLowerCase().includes(q))) return false;
      return true;
    });
  },

  renderTable() {
    const wrap = document.getElementById('clients-table-wrap');
    const rows = this.filteredClients();

    if (rows.length === 0) {
      wrap.innerHTML = `<p class="empty-state">No clients match your filters.</p>`;
      return;
    }

    wrap.innerHTML = `
      <table class="data-table">
        <thead>
          <tr>
            <th>Client</th>
            <th>Type</th>
            <th>Status</th>
            <th>Email</th>
            <th>Phone</th>
            <th>Client since</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map(c => `
            <tr class="clickable-row" data-id="${c.id}">
              <td>
                <div class="cell-with-avatar">
                  <span class="avatar">${Esc(Fmt.initials(pmClientName(c)))}</span>
                  <span>${Esc(pmClientName(c))}${c.client_type === 'ltd' && c.company_name && c.full_name ? `<span class="muted-line" style="display:block;font-size:11.5px;">${Esc(c.full_name)}</span>` : ''}</span>
                  ${this.portalNew && this.portalNew[c.id] ? `<span class="pill pill-amber" title="New in the client portal" style="margin-left:6px;">${this.portalNew[c.id]} new</span>` : ''}
                </div>
              </td>
              <td>${CompanyPeople.typeLabel(c, (this.dirs || {})[c.id])}</td>
              <td>${statusPill(c.status)}</td>
              <td class="muted-line">${Esc(c.email || '—')}</td>
              <td class="muted-line">${Esc(c.phone || '—')}</td>
              <td class="muted-line">${Fmt.date(c.client_since)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;

    wrap.querySelectorAll('.clickable-row').forEach(row => {
      row.addEventListener('click', () => Router.go(`/clients/${row.dataset.id}`));
    });
  },

  async renderDetail(params) {
    const el = App.content();
    el.innerHTML = `<div class="page-loading">Loading client…</div>`;

    const { data: client, error } = await sb.from('clients').select('*').eq('id', params.id).single();
    if (error) {
      el.innerHTML = `<div class="page-error">Could not load client: ${Esc(error.message)}</div>`;
      return;
    }
    const id = params.id;
    const TABS = [['onboarding', 'Onboarding'], ['work', 'Work'], ['contact', 'Client contact'], ['records', 'Records'], ['notes', 'Notes']];
    let current = 'onboarding';
    try { const t = localStorage.getItem('pm-client-tab'); if (TABS.some(x => x[0] === t)) current = t; } catch (_) {}

    el.innerHTML = `
      <div class="page-back"><a href="#/clients">&larr; Back to clients</a></div>
      <div class="pm-client-head">
        <div class="pm-client-name">
          <h2>${Esc(pmClientName(client))}</h2>
          <div class="muted-line" style="font-size:13px;margin-top:2px;"><span id="client-type-line">${clientTypeLabel(client.client_type)}</span> &middot; ${statusPill(client.status)}</div>
        </div>
        <nav class="pm-tabs" role="tablist" aria-label="Client sections">
          ${TABS.map(([k, label]) => `<button type="button" role="tab" class="pm-tab" data-tab="${k}" aria-selected="${k === current}">${label}<span class="pm-tab-badge" id="badge-${k}" hidden></span></button>`).join('')}
        </nav>
        <div class="pm-head-actions">
          <a class="btn btn-secondary" id="btn-drive" target="_blank" rel="noopener" hidden>Drive folder ↗</a>
          <button type="button" class="btn btn-secondary" id="btn-portal-view" title="Open the client portal as this client sees it (read-only)">View portal ↗</button>
          <button type="button" class="btn btn-secondary" id="btn-portal-access">Portal access</button>
          <button type="button" class="btn btn-danger-outline" id="btn-portal-remove">Remove access</button>
          <button type="button" class="btn btn-primary" id="edit-client-btn">Edit client</button>
        </div>
      </div>

      <section class="pm-tab-panel" data-panel="onboarding" hidden>
        <div class="cdd-banner" id="ob-cdd-banner" hidden></div>
        <div class="pm-card" id="ob-progress"></div>
        <div class="pm-card" id="ob-people" hidden></div>
        <div class="pm-card" id="ob-details"></div>
        <div class="pm-card"><div class="pm-card-head"><h3>Identity checks</h3></div><div id="panel-aml"></div></div>
        <div class="pm-card" id="ob-cdd"></div>
        <div class="pm-card" id="ob-loe"></div>
        <div class="pm-card" id="ob-hmrc"></div>
      </section>

      <section class="pm-tab-panel" data-panel="work" hidden>
        <div class="pm-card"><div class="pm-card-head"><h3>Registrations</h3></div>
          <div id="panel-registrations"></div>
          <div id="wrap-cis" style="margin-top:12px;"><h4 style="font-size:13px;margin:0 0 6px;">Online registrations (CIS / UTR)</h4><div id="panel-cis"></div></div>
          <div id="wrap-online" style="margin-top:12px;display:none;"><h4 style="font-size:13px;margin:0 0 6px;">Online answers (from the website)</h4><div id="panel-online"></div></div></div>
        <div class="pm-card"><div class="pm-card-head"><h3>Services</h3></div><div id="panel-services"></div></div>
        <div class="pm-grid-2">
          <div class="pm-card"><div class="pm-card-head"><h3>Deadlines</h3></div><div id="panel-deadlines"></div></div>
          <div class="pm-card"><div class="pm-card-head"><h3>Tasks</h3></div><div id="panel-tasks"></div></div>
        </div>
        <div class="pm-card"><div class="pm-card-head"><h3>Self Assessment checklist</h3></div><div id="panel-checklist"></div></div>
      </section>

      <section class="pm-tab-panel" data-panel="contact" hidden>
        <div class="pm-contact">
          <div class="pm-card pm-contact-main" id="panel-portal"></div>
          <aside class="pm-card pm-contact-side" id="panel-messages" aria-label="Messages"></aside>
        </div>
      </section>

      <section class="pm-tab-panel" data-panel="records" hidden>
        <div class="pm-card" id="panel-approvals"></div>
        <div class="pm-card" id="panel-timeline"></div>
        <div class="pm-card" id="panel-detail-changes"></div>
      </section>

      <section class="pm-tab-panel" data-panel="notes" hidden>
        <div class="pm-card"><div class="pm-card-head"><h3>Notes</h3></div><div id="panel-notes"></div></div>
      </section>
    `;

    const $ = (x) => document.getElementById(x);
    const loaded = {};
    CompanyPeople.headerLinks(client, $('client-type-line')).catch(() => {});
    const setBadge = (k, text, warn) => { const b = $('badge-' + k); if (!b) return; b.hidden = !text; b.textContent = text || ''; b.classList.toggle('is-warn', !!warn); };

    const refreshHeader = async () => {
      const steps = await ClientOnboarding.load(id, client);
      const done = steps.filter(s => s.state === 'done').length;
      setBadge('onboarding', `${done}/${steps.length}`, done < steps.length);
      if (loaded.onboarding) $('ob-progress').innerHTML = ClientOnboarding.html(steps);
      $('btn-portal-access').textContent = ClientOnboarding.portalActive ? 'Resend portal invite' : 'Portal access';
      $('btn-portal-remove').disabled = !ClientOnboarding.portalActive;
      const [tasks, act] = await Promise.all([
        sb.from('tasks').select('id', { count: 'exact', head: true }).eq('client_id', id).neq('status', 'completed'),
        sb.rpc('portal_activity'),
      ]);
      setBadge('work', tasks.count ? String(tasks.count) : '', false);
      const a = (act.data || []).find(r => r.client_id === id);
      const n = a ? a.new_messages + a.new_uploads + a.approved + a.changes : 0;
      setBadge('contact', n ? `${n} new` : '', true);
    };

    const loadTab = (k) => {
      if (loaded[k]) return; loaded[k] = true;
      if (k === 'onboarding') {
        $('ob-progress').innerHTML = ClientOnboarding.steps ? ClientOnboarding.html(ClientOnboarding.steps) : '<p class="muted-line">Loading…</p>';
        ClientDetailsCard.render($('ob-details'), client);
        CompanyPeople.render(client, $('ob-people'));
        ClientAmlPanel.render(id, $('panel-aml'));
        Cdd.render(client, $('ob-cdd'), $('ob-cdd-banner'));
        ClientLoePanel.render(id, $('ob-loe'));
        ClientHmrcPanel.render(id, $('ob-hmrc'), refreshHeader);
      } else if (k === 'work') {
        ClientRegistrationsPanel.render(id, $('panel-registrations'));
        ClientCisPanel.render(id, $('wrap-cis'), $('panel-cis'));
        ClientOnlinePanel.render(id, $('wrap-online'), $('panel-online'));
        ClientServicesPanel.render(id, $('panel-services'), {});
        ClientDeadlinesPanel.render(id, $('panel-deadlines'), {});
        ClientTasksPanel.render(id, $('panel-tasks'), {});
        ClientChecklistPanel.render(id, $('panel-checklist'), client);
      } else if (k === 'contact') {
        const p = Object.create(ClientPortalPanel); p.onChange = refreshHeader;
        p.render(id, $('panel-portal'), client, { sections: ['docs', 'requests', 'messages'], messagesEl: $('panel-messages') }).then(refreshHeader);
      } else if (k === 'records') {
        const p = Object.create(ClientPortalPanel); p.onChange = refreshHeader;
        p.render(id, $('panel-approvals'), client, { sections: ['approvals'] }).then(refreshHeader);
        ClientTimelinePanel.render(id, $('panel-timeline'));
        ClientDetailChangesPanel.render(id, $('panel-detail-changes'));
      } else if (k === 'notes') {
        ClientNotesPanel.render(id, $('panel-notes'), {});
      }
    };

    const show = (k) => {
      current = k;
      try { localStorage.setItem('pm-client-tab', k); } catch (_) {}
      el.querySelectorAll('.pm-tab').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === k ? 'true' : 'false'));
      el.querySelectorAll('.pm-tab-panel').forEach(s => { s.hidden = s.dataset.panel !== k; });
      loadTab(k);
    };
    el.querySelectorAll('.pm-tab').forEach(b => b.addEventListener('click', () => show(b.dataset.tab)));

    $('edit-client-btn').addEventListener('click', () => Router.go(`/clients/${id}/edit`));
    $('btn-portal-access').addEventListener('click', (e) => ClientPortalPanel.inviteFrom(e.target, id, client, () => { loaded.contact = false; if (current === 'contact') loadTab('contact'); refreshHeader(); }));
    sb.from('drive_clients').select('folder_link').eq('client_id', id).maybeSingle().then(({ data }) => { const b = $('btn-drive'); if (b && data && data.folder_link && /^https:\/\//.test(data.folder_link)) { b.href = data.folder_link; b.hidden = false; } });
    $('btn-portal-view').addEventListener('click', async () => {
      // Open the window straight away (pop-up blockers), then point it at the portal preview for this client.
      const win = window.open('about:blank', '_blank');
      const { data } = await sb.from('qs_settings').select('value').eq('key', 'portal_base_url').maybeSingle();
      let base = String((data && data.value) || 'https://portal.accounted4tax.co.uk/').replace(/^"|"$/g, '');
      if (!/^https:\/\//.test(base)) base = 'https://portal.accounted4tax.co.uk/';
      const url = base.split('#')[0].split('?')[0] + '?preview=' + encodeURIComponent(id);
      if (win) { win.opener = null; win.location.href = url; } else window.open(url, '_blank', 'noopener');
    });
    $('btn-portal-remove').addEventListener('click', (e) => ClientPortalPanel.revokeFrom(e.target, id, () => { refreshHeader(); }));

    show(current);
    refreshHeader();
  },

  async renderEditForm(params) {
    const el = App.content();
    const isNew = params.id === 'new';

    let client = {
      full_name: '', client_type: 'sole_trader', status: 'onboarding', email: '', phone: '',
      address: '', date_of_birth: '', ni_number: '', utr: '', company_name: '', crn: '',
      ct_utr: '', paye_ref: '', accounts_office_ref: '', vat_number: '', date_of_incorporation: '',
      year_end_date: '', confirmation_statement_date: '', client_since: '', industry: '',
      trading_name: '', referral_source: '', notes_general: '', portal_invited: false,
      portal_active: false, portal_email: ''
    };

    if (!isNew) {
      el.innerHTML = `<div class="page-loading">Loading client…</div>`;
      const { data, error } = await sb.from('clients').select('*').eq('id', params.id).single();
      if (error) {
        el.innerHTML = `<div class="page-error">Could not load client: ${error.message}</div>`;
        return;
      }
      client = data;
    }

    el.innerHTML = `
      <div class="page-back">
        <a href="#${isNew ? '/clients' : `/clients/${params.id}`}">&larr; ${isNew ? 'Back to clients' : 'Back to client'}</a>
      </div>
      <form id="client-form" class="detail-form">
        <div class="detail-form-header">
          <h2>${isNew ? 'New client' : `Edit ${Esc(pmClientName(client))}`}</h2>
          <div class="detail-form-actions">
            ${!isNew ? `<button type="button" id="delete-client-btn" class="btn btn-danger-outline">Delete</button>` : ''}
            <button type="submit" class="btn btn-primary">${isNew ? 'Create client' : 'Save changes'}</button>
          </div>
        </div>

        <div class="form-section">
          <h3>Overview</h3>
          <div class="form-grid">
            ${this.field('full_name', 'Full name', client.full_name, 'text', true)}
            ${this.selectField('client_type', 'Client type', client.client_type, CLIENT_TYPES)}
            ${this.selectField('status', 'Status', client.status, CLIENT_STATUSES)}
            ${this.field('email', 'Email', client.email, 'email', true)}
            ${this.field('phone', 'Phone', client.phone, 'text')}
            ${this.field('address', 'Address', client.address, 'text')}
            ${this.field('industry', 'Industry', client.industry, 'text')}
            ${this.field('referral_source', 'Referral source', client.referral_source, 'text')}
            ${this.field('client_since', 'Client since', client.client_since, 'date')}
          </div>
        </div>

        <div class="form-section">
          <h3>Individual details</h3>
          <div class="form-grid">
            ${this.field('date_of_birth', 'Date of birth', client.date_of_birth, 'date')}
            ${this.field('ni_number', 'NI number', client.ni_number, 'text')}
            ${this.field('utr', 'UTR (Self Assessment)', client.utr, 'text')}
            ${this.field('self_employed_since', 'Self-employed since', client.self_employed_since, 'date')}
            ${this.field('self_employed_stopped', 'Self-employment stopped', client.self_employed_stopped, 'date')}
            ${this.field('landlord_since', 'Landlord since', client.landlord_since, 'date')}
            ${this.field('landlord_stopped', 'Landlord stopped', client.landlord_stopped, 'date')}
          </div>
        </div>

        <div class="form-section">
          <h3>Company details</h3>
          <div class="form-grid">
            ${this.field('company_name', 'Company name', client.company_name, 'text')}
            ${this.field('trading_name', 'Trading name', client.trading_name, 'text')}
            ${this.field('crn', 'Company registration number', client.crn, 'text')}
            ${this.field('ct_utr', 'CT UTR', client.ct_utr, 'text')}
            ${this.field('paye_ref', 'PAYE reference', client.paye_ref, 'text')}
            ${this.field('accounts_office_ref', 'Accounts office reference', client.accounts_office_ref, 'text')}
            ${this.field('vat_number', 'VAT number', client.vat_number, 'text')}
            ${this.field('date_of_incorporation', 'Date of incorporation', client.date_of_incorporation, 'date')}
            ${this.field('year_end_date', 'Year end date', client.year_end_date, 'date')}
            ${this.field('confirmation_statement_date', 'Confirmation statement date', client.confirmation_statement_date, 'date')}
          </div>
        </div>

        <div class="form-section">
          <h3>Client portal</h3>
          <div class="form-grid">
            ${this.field('portal_email', 'Portal email', client.portal_email, 'email')}
            ${this.checkboxField('portal_invited', 'Portal invite sent', client.portal_invited)}
            ${this.checkboxField('portal_active', 'Portal active', client.portal_active)}
          </div>
        </div>

        <div class="form-section">
          <h3>Notes</h3>
          <textarea name="notes_general" class="input textarea" rows="4">${Esc(client.notes_general || '')}</textarea>
        </div>
      </form>
    `;

    document.getElementById('client-form').addEventListener('submit', (e) => this.handleSave(e, isNew, params.id));
    if (!isNew) {
      document.getElementById('delete-client-btn').addEventListener('click', () => this.handleDelete(params.id, client.full_name));
    }
  },

  field(name, label, value, type = 'text', required = false) {
    return `
      <label class="form-field">
        <span>${label}${required ? ' *' : ''}</span>
        <input type="${type}" name="${name}" class="input" value="${Esc(value ?? '')}" ${required ? 'required' : ''} />
      </label>
    `;
  },

  selectField(name, label, value, options) {
    return `
      <label class="form-field">
        <span>${label}</span>
        <select name="${name}" class="input input-select">
          ${options.map(o => `<option value="${o.value}" ${value === o.value ? 'selected' : ''}>${o.label}</option>`).join('')}
        </select>
      </label>
    `;
  },

  checkboxField(name, label, value) {
    return `
      <label class="form-field form-field-checkbox">
        <input type="checkbox" name="${name}" ${value ? 'checked' : ''} />
        <span>${label}</span>
      </label>
    `;
  },

  async handleSave(e, isNew, id) {
    e.preventDefault();
    const form = e.target;
    const btn = form.querySelector('button[type="submit"]');
    btn.disabled = true;
    btn.textContent = 'Saving…';

    const formData = new FormData(form);
    const payload = {};
    for (const [key, value] of formData.entries()) {
      payload[key] = value === '' ? null : value;
    }
    payload.portal_invited = form.querySelector('[name="portal_invited"]').checked;
    payload.portal_active = form.querySelector('[name="portal_active"]').checked;

    try {
      if (isNew) {
        const { data, error } = await sb.from('clients').insert(payload).select().single();
        if (error) throw error;
        Router.go(`/clients/${data.id}`);
      } else {
        const { error } = await sb.from('clients').update(payload).eq('id', id);
        if (error) throw error;
        Router.go(`/clients/${id}`);
      }
    } catch (err) {
      alert(`Could not save client: ${err.message}`);
      btn.disabled = false;
      btn.textContent = isNew ? 'Create client' : 'Save changes';
    }
  },

  async handleDelete(id, name) {
    if (!confirm(`Delete ${name}? This cannot be undone.`)) return;
    const { error } = await sb.from('clients').delete().eq('id', id);
    if (error) {
      alert(`Could not delete client: ${error.message}`);
      return;
    }
    Router.go('/clients');
  }
};
