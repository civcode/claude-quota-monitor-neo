/* UI language: follows Chrome unless one is picked in the popup.
 * chrome.i18n cannot be overridden, so messages are read from _locales here. */
globalThis.I18N = (() => {
  const NAMES = {ar:'العربية', bn:'বাংলা', de:'Deutsch', en:'English', es:'Español', fr:'Français',
    hi:'हिन्दी', id:'Bahasa Indonesia', pt_BR:'Português (Brasil)', ru:'Русский', zh_TW:'繁體中文'};
  let messages = {};
  let choice = '';
  let code = 'en';
  const read = async l => (await fetch(chrome.runtime.getURL(`_locales/${l}/messages.json`))).json();
  function supportedLocale(locale) {
    if (typeof locale !== 'string') return '';
    const base = locale.split(/[-_]/, 1)[0].toLowerCase();
    if (base === 'pt') return 'pt_BR';
    if (base === 'zh' || base === 'cmn') return 'zh_TW';
    return Object.hasOwn(NAMES, base) ? base : '';
  }
  async function load() {
    const {language} = await chrome.storage.local.get('language');
    choice = Object.hasOwn(NAMES, language) ? language : '';
    if (language && !choice) await chrome.storage.local.remove('language');
    code = choice || supportedLocale(chrome.i18n.getUILanguage()) || 'en';
    messages = {...await read('en'), ...await read(code)};
  }
  const t = key => messages[key]?.message || key;
  const valueUsed = value => t('value_used').replace('{value}', value);
  const percentUsed = percent => t('percent_used').replace('{percent}', percent);
  function bindSelect(select) {
    select.replaceChildren(new Option(t('language_auto'), ''), ...Object.entries(NAMES).map(([v, n]) => new Option(n, v)));
    select.setAttribute('aria-label', t('language_label'));
    select.value = choice;
    select.onchange = async () => {
      await chrome.storage.local.set({language: select.value});
      location.reload();
    };
    document.documentElement.lang = code.replace('_', '-');
    document.documentElement.dir = code === 'ar' ? 'rtl' : 'ltr';
  }
  return {load, t, valueUsed, percentUsed, bindSelect, get code() { return code; }};
})();
