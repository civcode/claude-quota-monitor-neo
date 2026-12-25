/**
 * Service worker
 *
 * - Polling via chrome.alarms a cada 10 min (sem aba aberta necessária)
 * - Restaura o badge ao reiniciar
 * - Atualiza o badge sempre que o storage mudar
 */

importScripts('i18n.js');

const ALARM = 'quota-poll';
const POLL_MINUTES = 10;

const origin = 'https://claude.ai';
let pendingRefresh;
let lastRefreshStarted = 0;
let lastRefreshSucceeded;
const PAGE_POLL_MS = 3 * 60 * 1000;
const PAGE_REFRESH_GAP_MS = 10000;

function request(path) {
  return fetch(origin + path, {
    credentials: 'include',
    headers: {Accept: 'application/json'},
    cache: 'no-store',
    signal: AbortSignal.timeout(8000)
  });
}

function httpError(status) {
  return {ok:false, error: status === 401 || status === 403 ? 'sign_in' : 'request', status};
}

async function discoverOrganization() {
  const response = await request('/api/organizations');
  if (!response.ok) return httpError(response.status);
  const orgs = await response.json();
  if (!Array.isArray(orgs)) return {ok:false,error:'response'};
  const org = orgs.find(o => o.capabilities?.includes('chat')) || orgs[0];
  return typeof org?.uuid === 'string' && org.uuid
    ? {ok:true,orgId:org.uuid}
    : {ok:false,error:'sign_in'};
}

/* ── Fetch direto do background (funciona com os cookies do usuário) ── */
/* "default_claude_ai" does not name a plan (it is seen on Pro accounts too), so
 * paid plans are read from capabilities; without one the account is Free. */
function planFrom(d) {
  const tier = d?.rate_limit_tier;
  const caps = d?.capabilities ?? [];
  if (tier?.includes('ultra')) return tier;
  if (caps.includes('claude_ultra')) return 'claude_ultra';
  if (tier?.includes('max')) return tier;
  if (caps.includes('claude_max')) return 'claude_max';
  if (caps.includes('claude_pro')) return 'pro';
  return tier === 'default_claude_ai' ? 'free' : tier ?? null;
}

async function fetchPlan(orgId) {
  try {
    const res = await request('/api/organizations/' + encodeURIComponent(orgId));
    if (!res.ok) return null;
    const d = await res.json();
    // rate_limit_tier ex: "default_claude_max_5x", "default_pro", "default_free"
    // capabilities ex: ["claude_max", "chat"]
    return planFrom(d);
  } catch { return null; }
}

/* Extrai categorias semanais por modelo do array `limits`, com fallback para
 * os campos legados seven_day_*. */
function extractWeeklyScoped(data) {
  if (Array.isArray(data.limits) && data.limits.length) {
    return data.limits
      .filter(l => l.kind === 'weekly_scoped' && l.scope?.model?.display_name)
      .map(l => ({
        name:    l.scope.model.display_name,
        percent: l.percent ?? 0,
        resetAt: l.resets_at ?? null
      }));
  }
  return [
    ['Sonnet', data.seven_day_sonnet],
    ['Opus',   data.seven_day_opus],
    ['Design', data.seven_day_omelette],
  ].filter(([, v]) => v).map(([name, v]) => ({
    name, percent: v.utilization ?? 0, resetAt: v.resets_at ?? null
  }));
}

/* Prepaid usage-credit balance in minor units (cents). Internal, undocumented
 * endpoint: any failure returns null and the popup hides the row. */
async function fetchBalance(orgId) {
  try {
    const res = await request('/api/organizations/' + encodeURIComponent(orgId) + '/prepaid/credits');
    if (!res.ok) return null;
    const d = await res.json();
    return Number.isFinite(d?.amount)
      ? {amount: d.amount, currency: d.currency || null} : null;
  } catch { return null; }
}

function hasPercent(value) {
  return value != null && Number.isFinite(Number(value));
}

function hasUsage(usage) {
  return hasPercent(usage?.percent) || hasPercent(usage?.weeklyPercent);
}

async function loadUsage() {
  try {
    const {claudeUsage} = await chrome.storage.local.get('claudeUsage');
    // Discover the active account before each shared refresh so a cached organization
    // cannot keep the popup on an old account after a sign-in or account switch.
    const org = await discoverOrganization();
    if (!org.ok) return org;
    const orgId = org.orgId;
    const res = await request('/api/organizations/' + encodeURIComponent(orgId) + '/usage');
    if (!res.ok) return httpError(res.status);
    const data = await res.json();
    const session = data?.five_hour;
    const weekly = data?.seven_day;
    const hasSession = hasPercent(session?.utilization);
    const hasWeekly = hasPercent(weekly?.utilization);
    if (!hasSession && !hasWeekly) {
      return {ok:false,error:'response'};
    }
    const extra = data.extra_usage ?? null;
    const weeklyScoped = extractWeeklyScoped(data);
    const plan = await fetchPlan(orgId);
    const balance = await fetchBalance(orgId);
    const previousPlan = orgId === claudeUsage?.orgId ? claudeUsage.plan : null;

    await chrome.storage.local.set({
      claudeUsage: {
        orgId,
        percent:              hasSession ? session.utilization : null,
        resetAt:              hasSession ? session.resets_at ?? null : null,
        weeklyPercent:        hasWeekly ? weekly.utilization : null,
        weeklyResetAt:        hasWeekly ? weekly.resets_at ?? null : null,
        weeklyScoped,
        extraUsageEnabled:    extra?.is_enabled  ?? false,
        extraUsageUsed:       extra?.used_credits ?? 0,
        extraUsageLimit:      extra?.monthly_limit ?? 0,
        extraUsageCurrency:   extra?.currency ?? null,
        balance,
        plan:                 plan ?? previousPlan ?? null,
        ts: Date.now()
      }
    });
    return {ok:true};
  } catch {
    return {ok:false,error:'request'};
  }
}

function fetchUsage() {
  if (!pendingRefresh) {
    lastRefreshStarted = Date.now();
    pendingRefresh = loadUsage().then(result => {
      lastRefreshSucceeded = result.ok;
      return result;
    }).finally(() => { pendingRefresh = undefined; });
  }
  return pendingRefresh;
}

/* ── Alarme periódico ── */
chrome.alarms.create(ALARM, { periodInMinutes: POLL_MINUTES });
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name !== ALARM) return;
  // Clear a badge whose window has reset, even if the fetch below fails.
  chrome.storage.local.get('claudeUsage', ({ claudeUsage }) => updateBadge(claudeUsage));
  fetchUsage();
});

/* ── Restaura badge e dispara fetch ao iniciar ── */
function restoreAndRefresh() {
  chrome.storage.local.get('claudeUsage', ({ claudeUsage }) => {
    updateBadge(claudeUsage);
    fetchUsage(); // atualiza logo ao abrir o navegador
  });
}

chrome.runtime.onStartup.addListener(restoreAndRefresh);
chrome.runtime.onInstalled.addListener(() => {
  restoreAndRefresh();
  chrome.storage.local.remove('claudeUsageRaw'); // limpa resíduo de debug
});

/* ── Badge ── */
function buildTitle(u) {
  if (!hasUsage(u)) return 'Claude Quota Monitor Neo';
  const strip = (s) => s.replace(/\s*[（(][^）)]*[）)]/g, '').trim();
  const s = strip(I18N.t('session_label') || 'Session');
  const w = strip(I18N.t('weekly_label') || 'Weekly');
  const parts = [];
  if (hasPercent(u.percent)) parts.push(`${s}: ${u.percent}%`);
  if (hasPercent(u.weeklyPercent)) parts.push(`${w}: ${u.weeklyPercent}%`);
  // Categorias por modelo (Fable, Sonnet, Opus, etc.)
  (u.weeklyScoped || []).forEach(cat => {
    if (cat?.name != null) parts.push(`${cat.name}: ${cat.percent ?? 0}%`);
  });
  return parts.join(' · ');
}

async function updateBadge(u) {
  await I18N.load();
  const hasSession = hasPercent(u?.percent);
  const pct = hasSession ? u.percent : u?.weeklyPercent;
  const v = hasSession ? u.resetAt : u?.weeklyResetAt;
  const reset = typeof v === 'number' ? (v > 1e12 ? v : v * 1000) : Date.parse(v);
  if (!hasPercent(pct) || reset <= Date.now()) {
    chrome.action.setBadgeText({ text: '' });
    chrome.action.setTitle({ title: 'Claude Quota Monitor Neo' });
    return;
  }
  chrome.action.setBadgeText({ text: `${pct}%` });
  chrome.action.setBadgeBackgroundColor({
    color: pct >= 90 ? '#e53e3e' : pct >= 70 ? '#dd6b20' : '#2f855a'
  });
  chrome.action.setTitle({ title: buildTitle(u) });
}

chrome.storage.onChanged.addListener((changes) => {
  if (changes.claudeUsage) updateBadge(changes.claudeUsage.newValue);
  if (changes.language) chrome.storage.local.get('claudeUsage', ({ claudeUsage }) => updateBadge(claudeUsage));
});

// Page signals, the popup, startup and the alarm all share one in-flight request.
function isClaudePage(url) {
  try {
    return new URL(url).origin === origin;
  } catch {
    return false;
  }
}

function hasFreshUsage(usage, now) {
  if (!Number.isFinite(usage?.ts) || !hasUsage(usage) || now - usage.ts >= PAGE_POLL_MS) return false;
  const resets = [usage.resetAt, usage.weeklyResetAt, ...(usage.weeklyScoped || []).map(cat => cat.resetAt)];
  return !resets.some(value => {
    const reset = typeof value === 'number' ? (value > 1e12 ? value : value * 1000) : Date.parse(value);
    return reset > usage.ts && reset <= now;
  });
}

async function refreshFromPage(type) {
  if (pendingRefresh) return pendingRefresh;
  if (type === 'PAGE_POLL') {
    const {claudeUsage} = await chrome.storage.local.get('claudeUsage');
    if (pendingRefresh) return pendingRefresh;
    if (lastRefreshSucceeded !== false && hasFreshUsage(claudeUsage, Date.now())) return {ok:true};
  }
  if (pendingRefresh) return pendingRefresh;
  const elapsed = Date.now() - lastRefreshStarted;
  if (elapsed < PAGE_REFRESH_GAP_MS) return {retryAfter: PAGE_REFRESH_GAP_MS - elapsed};
  return fetchUsage();
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return;
  let result;
  if (msg?.type === 'FETCH_NOW') {
    result = fetchUsage();
  } else if ((msg?.type === 'PAGE_POLL' || msg?.type === 'PAGE_RESPONSE') && isClaudePage(sender.url)) {
    result = refreshFromPage(msg.type);
  } else {
    return;
  }
  result.then(sendResponse, () => sendResponse({ok:false,error:'request'}));
  return true;
});
