/* ── Theme ── */
function applyTheme(theme) {
  const btn = document.getElementById('theme-btn');
  if (theme === 'light') {
    document.documentElement.setAttribute('data-theme', 'light');
    if (btn) btn.title = I18N.t('theme_to_dark') || 'Switch to dark mode';
  } else {
    document.documentElement.removeAttribute('data-theme');
    if (btn) btn.title = I18N.t('theme_to_light') || 'Switch to light mode';
  }
  if (btn) btn.setAttribute('aria-label', btn.title);
}

// Load stored theme, fallback to OS preference
chrome.storage.local.get('theme', ({ theme }) => {
  if (theme) {
    applyTheme(theme);
  } else {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(prefersDark ? 'dark' : 'light');
  }
});

document.getElementById('theme-btn').addEventListener('click', () => {
  const isLight = document.documentElement.getAttribute('data-theme') === 'light';
  const next = isLight ? 'dark' : 'light';
  applyTheme(next);
  chrome.storage.local.set({ theme: next });
});

/* ── i18n helper ── */
const t = (key) => I18N.t(key);

function applyI18n() {
  document.querySelectorAll('[data-i18n]').forEach(el => {
    el.textContent = t(el.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-title]').forEach(el => {
    el.title = t(el.dataset.i18nTitle);
    el.setAttribute('aria-label', el.title);
  });
  // Hint de estado vazio (contém link, não pode ser só textContent)
  const hint = document.getElementById('no-data-hint');
  if (hint) hint.innerHTML = t('no_data_hint').replace(
    'claude.ai',
    '<a id="open-claude" href="#">claude.ai</a>'
  );
}

/* ── Formatação de tempo ── */
function fmtReset(isoOrMs) {
  if (!isoOrMs) return '—';
  const ts = typeof isoOrMs === 'number'
    ? (isoOrMs > 1e12 ? isoOrMs : isoOrMs * 1000)
    : Date.parse(isoOrMs);
  if (!ts || isNaN(ts)) return String(isoOrMs);
  const diff = ts - Date.now();
  if (diff <= 0) return t('now');
  const totalMin = Math.floor(diff / 60_000);
  const d = Math.floor(totalMin / 1_440);
  const h = Math.floor((totalMin % 1_440) / 60);
  const m = totalMin % 60;
  const D = t('time_days'), H = t('time_hours'), M = t('time_mins');
  if (d > 0) return `${d}${D} ${h}${H} ${m}${M}`;
  if (h > 0) return `${h}${H} ${m}${M}`;
  return `${m}${M}`;
}

/* A window whose reset time has passed has no known usage until new data arrives. */
function resetTime(v) {
  if (!v) return NaN;
  return typeof v === 'number' ? (v > 1e12 ? v : v * 1000) : Date.parse(v);
}
const isExpired = (v) => resetTime(v) <= Date.now();

function updatedAgo(at) {
  if (!Number.isFinite(at)) return '';
  const seconds = Math.max(0, Math.floor((Date.now() - at) / 1000));
  const minutes = Math.floor(seconds / 60);
  let elapsed;
  if (seconds < 60) elapsed = seconds + t('time_secs');
  else if (minutes < 60) elapsed = minutes + t('time_mins');
  else elapsed = Math.floor(minutes / 60) + t('time_hours') + ' ' + (minutes % 60) + t('time_mins');
  return t('updated_ago').replace('{elapsed}', elapsed);
}

let lastTs = null;

function tickLastUpdate() {
  const updated = updatedAgo(lastTs);
  const label = document.getElementById('last-update');
  // Updating the elapsed time every second should not interrupt screen readers.
  label.setAttribute('aria-live', updated ? 'off' : 'polite');
  if (label.textContent !== updated) label.textContent = updated;
}

/* ── Barra de progresso ── */
function setBar(barEl, pct) {
  barEl.style.width = `${pct}%`;
  // Preserva todos os modificadores bar--* e reaplica warn/crit conforme o %
  const modifiers = Array.from(barEl.classList).filter(c => c.startsWith('bar--'));
  barEl.className = ['bar', ...modifiers,
    (pct >= 90 ? 'crit' : pct >= 70 ? 'warn' : '')].filter(Boolean).join(' ');
}

// Match the Codex progress bar accessibility attributes. A reset window has no known value.
function labelBar(bar, title, used, valueText) {
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-label', title);
  bar.setAttribute('aria-valuetext', used == null ? '—' : valueText ?? I18N.percentUsed(`${used}%`));
  if (used == null) bar.removeAttribute('aria-valuenow');
  else bar.setAttribute('aria-valuenow', String(used));
}

/* Cor base de cada categoria por modelo. Nomes conhecidos têm cor fixa; os
 * demais recebem uma cor estável derivada do nome. */
function scopedColor(name) {
  const key = (name || '').toLowerCase();
  const known = {
    fable:  '#2563eb',
    sonnet: '#0e7490',
    opus:   '#7c3aed',
    design: '#6366f1',
    haiku:  '#059669',
  };
  for (const k in known) if (key.includes(k)) return known[k];
  const palette = ['#6366f1', '#0e7490', '#7c3aed', '#b45309', '#059669', '#db2777'];
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
  return palette[Math.abs(h) % palette.length];
}

/* ── Formatação monetária ── */
function fmtCurrency(amountCents, currency) {
  try {
    return new Intl.NumberFormat(I18N.code.replace('_', '-'), {
      style: 'currency', currency, minimumFractionDigits: 2
    }).format(amountCents / 100);
  } catch {
    return `${currency} ${(amountCents / 100).toFixed(2)}`;
  }
}

/* ── Formatação do nome do plano ── */
function formatPlan(raw) {
  if (!raw) return '—';
  const map = {
    // rate_limit_tier values (fonte primária da API)
    'default_claude_max_5x':  'Max (5×)',
    'default_claude_max_20x': 'Max (20×)',
    'default_claude_max':     'Max',
    'default_claude_ultra':   'Ultra',
    'default_ultra':          'Ultra',
    'default_pro':            'Pro',
    'default_free':           'Free',
    'default_claude_ai':      'Free', // value cached by older versions
    'default_team':           'Team',
    'default_enterprise':     'Enterprise',
    // capabilities[] values (fallback)
    'claude_max':             'Max',
    'claude_ultra':           'Ultra',
    // valores legados / outros campos
    'free':                   'Free',
    'pro':                    'Pro',
    'max':                    'Max',
    'ultra':                  'Ultra',
    'max_5x':                 'Max (5×)',
    'max_20x':                'Max (20×)',
    'team':                   'Team',
    'enterprise':             'Enterprise',
  };
  const key = raw.toString().toLowerCase().replace(/[\s-]+/g, '_');
  return map[key] ?? raw.toString().split(/[\s_-]/).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

/* ── Categorias semanais por modelo (dinâmicas) ── */
function renderScopedCategories(scoped) {
  const container = document.getElementById('weekly-scoped-container');
  container.textContent = ''; // limpa antes de reconstruir
  scoped.forEach(cat => {
    const expired = isExpired(cat.resetAt);
    const pct = expired ? 0 : Math.min(100, Math.max(0, cat.percent ?? 0));

    const wrap = document.createElement('div');
    wrap.className = 'weekly-category';

    const divider = document.createElement('div');
    divider.className = 'weekly-cat-divider';

    const label = document.createElement('div');
    label.className = 'weekly-cat-label';
    label.textContent = cat.name;

    const barWrap = document.createElement('div');
    barWrap.className = 'bar-wrapper bar-wrapper--sm';
    const bar = document.createElement('div');
    bar.className = 'bar bar--sm bar--scoped';
    bar.style.setProperty('--bar-base', scopedColor(cat.name));
    barWrap.appendChild(bar);

    const meta = document.createElement('div');
    meta.className = 'bar-meta';
    const pctSpan = document.createElement('span');
    pctSpan.className = 'weekly-scoped-pct';
    pctSpan.textContent = expired ? '—' : I18N.percentUsed(`${pct}%`);
    const resetSpan = document.createElement('span');
    resetSpan.className = 'muted weekly-scoped-reset';
    resetSpan.textContent = expired ? t('awaiting_reset')
      : cat.resetAt ? `${t('resets_in')} ${fmtReset(cat.resetAt)}` : '';
    meta.append(pctSpan, resetSpan);

    wrap.append(divider, label, barWrap, meta);
    container.appendChild(wrap);
    setBar(bar, pct); // aplica largura + warn/crit
    labelBar(bar, cat.name, expired || cat.percent == null || !Number.isFinite(pct) ? null : pct);
  });
}

/* ── Renderização ── */
function hasPercent(value) {
  return value != null && Number.isFinite(Number(value));
}

function hasUsage(usage) {
  return hasPercent(usage?.percent) || hasPercent(usage?.weeklyPercent);
}

let current = null;

function render(u) {
  current = u;
  const hasData = hasUsage(u);
  document.getElementById('data-section').classList.toggle('hidden', !hasData);
  document.getElementById('empty-section').classList.toggle('hidden', hasData);
  if (!hasData) {
    lastTs = null;
    tickLastUpdate();
    return;
  }

  document.getElementById('plan').textContent = formatPlan(u.plan);

  const hasSession = hasPercent(u.percent);
  document.getElementById('session-row').classList.toggle('hidden', !hasSession);
  if (hasSession) {
    const expired = isExpired(u.resetAt);
    const pct = expired ? 0 : Math.min(100, Math.max(0, u.percent));
    const bar = document.getElementById('bar');
    setBar(bar, pct);
    labelBar(bar, t('session_label'), expired ? null : pct);
    document.getElementById('pct-text').textContent = expired ? '—' : `${pct}%`;
    document.querySelector('.reset-chip .muted').hidden = expired;
    document.getElementById('reset-text').textContent = expired ? t('awaiting_reset') : fmtReset(u.resetAt);
  }

  const weeklyRow = document.getElementById('weekly-row');
  if (hasPercent(u.weeklyPercent)) {
    weeklyRow.classList.remove('hidden');

    // Todos os modelos
    const weekExpired = isExpired(u.weeklyResetAt);
    const wp = weekExpired ? 0 : Math.min(100, Math.max(0, u.weeklyPercent));
    const barW = document.getElementById('bar-weekly');
    barW.classList.add('bar--sm');
    setBar(barW, wp);
    labelBar(barW, t('weekly_label') + ' · ' + t('weekly_all_models'), weekExpired || !Number.isFinite(wp) ? null : wp);
    document.getElementById('weekly-pct-text').textContent = weekExpired ? '—' : I18N.percentUsed(`${wp}%`);
    document.getElementById('weekly-reset-text').textContent = weekExpired ? t('awaiting_reset')
      : `${t('resets_in')} ${fmtReset(u.weeklyResetAt)}`;

    // Categorias por modelo (dinâmicas)
    renderScopedCategories(u.weeklyScoped || []);
  } else {
    weeklyRow.classList.add('hidden');
  }

  // Créditos de uso
  const extraRow = document.getElementById('extra-usage-row');
  if (u.extraUsageEnabled && u.extraUsageLimit > 0) {
    extraRow.classList.remove('hidden');
    const ep = u.extraUsageLimit > 0
      ? Math.min(100, Math.round((u.extraUsageUsed / u.extraUsageLimit) * 100))
      : 0;
    const barE = document.getElementById('bar-extra-usage');
    barE.classList.add('bar--sm', 'bar--extra');
    setBar(barE, ep);
    const cur = u.extraUsageCurrency || 'USD';
    const amountText = I18N.valueUsed(fmtCurrency(u.extraUsageUsed, cur));
    labelBar(barE, t('extra_usage_label'), Number.isFinite(ep) ? ep : null, amountText + ' · ' + t('extra_usage_limit') + ' ' + fmtCurrency(u.extraUsageLimit, cur));
    document.getElementById('extra-usage-amount-text').textContent = amountText;
    document.getElementById('extra-usage-limit-text').textContent =
      `${t('extra_usage_limit')} ${fmtCurrency(u.extraUsageLimit, cur)}`;
  } else {
    extraRow.classList.add('hidden');
  }

  // Prepaid credit balance
  document.getElementById('balance-row').classList.toggle('hidden', !u.balance);
  if (u.balance) {
    document.getElementById('balance-text').textContent =
      u.balance.currency
      ? fmtCurrency(u.balance.amount, u.balance.currency)
      : (u.balance.amount / 100).toLocaleString(I18N.code.replace('_', '-'));
  }

  lastTs = u.ts ?? null;
  tickLastUpdate();
}

let refreshing = false;

/* ── Init ── */
I18N.load().then(() => chrome.storage.local.get('claudeUsage', ({ claudeUsage }) => {
  applyI18n();
  I18N.bindSelect(document.getElementById('language'));
  applyTheme(document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark');
  render(claudeUsage ?? null);
  setInterval(tickLastUpdate, 1000);

  if (!hasUsage(claudeUsage) || needsRefresh(claudeUsage)) {
    refreshUsage();
  }
}));

/* True when a window has reset since the data was fetched. */
function needsRefresh(u) {
  return [u?.resetAt, u?.weeklyResetAt, ...(u?.weeklyScoped || []).map(c => c.resetAt)]
    .some(v => isExpired(v) && resetTime(v) > u.ts);
}

setInterval(() => {
  if (!current || refreshing) return;
  render(current);
  if (needsRefresh(current)) refreshUsage();
}, 30000);

chrome.storage.onChanged.addListener((changes) => {
  if (changes.claudeUsage) {
    render(changes.claudeUsage.newValue ?? null);
    if (hasUsage(changes.claudeUsage.newValue)) showFeedback('');
  }
});

/* ── Botões ── */
document.getElementById('refresh-btn').addEventListener('click', () => {
  chrome.tabs.create({ url: 'https://claude.ai/settings/usage' });
});

document.addEventListener('click', (e) => {
  if (e.target.id === 'open-claude') {
    e.preventDefault();
    chrome.tabs.create({ url: 'https://claude.ai' });
  }
});

/* ── Créditos de uso: recolhível ── */
(function initExtraUsageToggle() {
  chrome.storage.local.get('extraUsageCollapsed', ({ extraUsageCollapsed }) => {
    if (extraUsageCollapsed) {
      document.getElementById('extra-usage-row').classList.add('collapsed');
    }
  });
})();

document.getElementById('extra-usage-toggle').addEventListener('click', () => {
  const row = document.getElementById('extra-usage-row');
  const collapsed = row.classList.toggle('collapsed');
  chrome.storage.local.set({ extraUsageCollapsed: collapsed });
});

function showFeedback(message) {
  const feedback = document.getElementById('refresh-feedback');
  feedback.textContent = message;
  feedback.classList.toggle('hidden', !message);
}

async function refreshUsage() {
  if (refreshing) return;
  refreshing = true;
  const initialTs = lastTs;
  const syncBtn = document.getElementById('sync-btn');
  const retryBtn = document.getElementById('retry-btn');
  syncBtn.disabled = retryBtn.disabled = true;
  syncBtn.classList.add('spinning');
  if (document.getElementById('data-section').classList.contains('hidden')) {
    showFeedback(t('refresh_checking'));
  }
  let result;
  try {
    result = await chrome.runtime.sendMessage({type:'FETCH_NOW'});
  } catch {
    result = {ok:false,error:'request'};
  }
  if (result?.ok || (lastTs != null && lastTs !== initialTs)) {
    showFeedback('');
  } else {
    const key = result?.error === 'sign_in' ? 'refresh_sign_in' :
      result?.error === 'response' ? 'refresh_response_error' : 'refresh_request_error';
    const status = Number.isInteger(result?.status) ? ' (HTTP ' + result.status + ')' : '';
    showFeedback(t(key) + status);
  }
  syncBtn.classList.remove('spinning');
  syncBtn.disabled = retryBtn.disabled = false;
  refreshing = false;
}

document.getElementById('sync-btn').addEventListener('click', refreshUsage);
document.getElementById('retry-btn').addEventListener('click', refreshUsage);
