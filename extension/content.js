/**
 * Detect response-related interface changes and send refresh signals to the
 * service worker. Account and quota requests are made only by the worker.
 */
(() => {
  const POLL_MS = 3 * 60 * 1000;
  const SETTLE_MS = 2000;
  const RETRY_DELAYS = [3000, 8000, 20000, 60000];
  const ASSISTANT_SELECTOR = '[data-testid*="assistant"], [class*="assistant-message"], [class*="claude-message"], [class*="bot-message"]';
  const GENERATING_SELECTOR = '[data-testid="stop-button"], [data-testid="stop-generating-button"], button[aria-label="Stop response"], button[aria-label="Stop generating"]';

  let pollRetryTimer;
  let pollGeneration = 0;
  let responseTimer;
  let responseRetryTimer;
  let responseCount = 0;
  let generating = false;
  let responseGeneration = 0;

  async function poll(attempt = 0) {
    clearTimeout(pollRetryTimer);
    const generation = ++pollGeneration;
    try {
      const result = await chrome.runtime.sendMessage({type:'PAGE_POLL'});
      if (generation !== pollGeneration) return;
      if (result?.retryAfter > 0) {
        pollRetryTimer = setTimeout(() => poll(attempt), result.retryAfter + 50);
      } else if (!result?.ok && attempt < RETRY_DELAYS.length) {
        pollRetryTimer = setTimeout(() => poll(attempt + 1), RETRY_DELAYS[attempt]);
      }
    } catch {
      // The extension may have been reloaded while this tab was open.
    }
  }

  async function notifyResponse(generation) {
    try {
      const result = await chrome.runtime.sendMessage({type:'PAGE_RESPONSE'});
      if (generation === responseGeneration && !generating && result?.retryAfter > 0) {
        clearTimeout(responseRetryTimer);
        responseRetryTimer = setTimeout(() => notifyResponse(generation), result.retryAfter + 50);
      }
    } catch {
      // The extension may have been reloaded while this tab was open.
    }
  }

  function cancelResponseRefresh() {
    responseGeneration++;
    clearTimeout(responseTimer);
    clearTimeout(responseRetryTimer);
  }

  function scheduleResponseRefresh() {
    cancelResponseRefresh();
    const generation = responseGeneration;
    responseTimer = setTimeout(() => notifyResponse(generation), SETTLE_MS);
  }

  function inspectResponses(mutations) {
    const count = document.querySelectorAll(ASSISTANT_SELECTOR).length;
    const active = Boolean(document.querySelector(GENERATING_SELECTOR));
    const assistantChanged = mutations.some(mutation => {
      const element = mutation.target.nodeType === 1 ? mutation.target : mutation.target.parentElement;
      return Boolean(element?.closest?.(ASSISTANT_SELECTOR));
    });
    if (active) cancelResponseRefresh();
    else if (generating || count > responseCount || assistantChanged) scheduleResponseRefresh();
    responseCount = count;
    generating = active;
  }

  function startObserver() {
    if (!document.body) {
      setTimeout(startObserver, 100);
      return;
    }
    responseCount = document.querySelectorAll(ASSISTANT_SELECTOR).length;
    generating = Boolean(document.querySelector(GENERATING_SELECTOR));
    new MutationObserver(inspectResponses).observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['data-testid', 'aria-label']
    });
  }

  startObserver();
  poll();
  setInterval(poll, POLL_MS);
})();
