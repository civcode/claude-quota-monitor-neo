"""Rebuild both store PNGs from the current popup and its English translations.

From store/screenshot on Linux or macOS, set up the renderer once:

    python3 -m venv .venv
    .venv/bin/python -m pip install -r requirements.txt
    .venv/bin/python -m playwright install chromium

Run this whenever the popup changes:

    .venv/bin/python render.py
"""
import json
import mimetypes
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright

HERE = Path(__file__).resolve().parent
EXTENSION = HERE.parents[1] / 'extension'
ORIGIN = 'http://popup.test'
NOW = 1_800_000_000_000  # Freeze the sample clock so every render has the same labels.
MINUTE = 60_000
HOUR = 60 * MINUTE
DAY = 24 * HOUR
USAGE = {
    'percent': 16,
    'resetAt': NOW + 2 * HOUR,
    'weeklyPercent': 40,
    'weeklyResetAt': NOW + 4 * DAY + 21 * HOUR + 10 * MINUTE,
    'plan': 'pro',
    'balance': {'amount': 0, 'currency': None},
    'ts': NOW - 32_000,
}

# Only mock the browser APIs and clock. The extension renders all visible text.
STUB = f"""
Date.now = () => {NOW};
const sample = {{claudeUsage: {json.dumps(USAGE)}, theme: 'light'}};
Object.assign(window.chrome ??= {{}}, {{
  storage: {{
    local: {{
      async get(key, callback) {{
        const result = {{[key]: sample[key]}};
        if (callback) callback(result);
        return result;
      }}
    }},
    onChanged: {{addListener() {{}}}}
  }},
  i18n: {{getUILanguage: () => 'en-US'}},
  runtime: {{getURL: path => new URL(path, location.origin).href}}
}});
"""


def serve(route):
    url = urlsplit(route.request.url)
    path = (EXTENSION / url.path.lstrip('/')).resolve()
    if url.netloc != 'popup.test' or EXTENSION not in path.parents or not path.is_file():
        route.abort()
        return
    route.fulfill(body=path.read_bytes(), content_type=mimetypes.guess_type(path.name)[0])


def capture_popup(browser):
    popup = browser.new_page(viewport={'width': 290, 'height': 600}, device_scale_factor=2,
                             locale='en-US', color_scheme='light')
    popup.route('**/*', serve)
    popup.add_init_script(STUB)
    popup.goto(ORIGIN + '/popup.html')

    # Wait for the real locale and cached usage, even on a slow machine.
    messages = json.loads((EXTENSION / '_locales/en/messages.json').read_text(encoding='utf-8'))
    elapsed = str((NOW - USAGE['ts']) // 1000) + messages['time_secs']['message']
    updated = messages['updated_ago']['message'].replace('{elapsed}', elapsed)
    expect(popup.locator('#last-update')).to_have_text(updated)
    balance = popup.locator('#balance-row [data-i18n="balance_label"]')
    expect(balance).to_be_visible()
    expect(balance).to_have_text(messages['balance_label']['message'])
    for selector, key in [('#bar', 'percent'), ('#bar-weekly', 'weeklyPercent')]:
        bar = popup.locator(selector)
        expect(bar).to_have_attribute('aria-valuenow', str(USAGE[key]))
        expect(bar).to_be_visible()
    popup.evaluate('document.fonts.ready')
    return popup.locator('.container').screenshot(animations='disabled')


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch()
        popup_png = capture_popup(browser)

        # Compose from this run's capture, never a previously checked-in popup.png.
        page = browser.new_page(viewport={'width': 1280, 'height': 800})
        page.route(ORIGIN + '/popup.png',
                   lambda route: route.fulfill(body=popup_png, content_type='image/png'))
        page.route(ORIGIN + '/screenshot.html',
                   lambda route: route.fulfill(path=HERE / 'screenshot.html', content_type='text/html'))
        page.goto(ORIGIN + '/screenshot.html')
        image = page.locator('img')
        image.evaluate('img => img.decode()')
        expect(image).to_be_in_viewport(ratio=1)
        screenshot = page.screenshot()
        browser.close()

    (HERE / 'popup.png').write_bytes(popup_png)
    (HERE.parent / 'screenshot-1280x800.png').write_bytes(screenshot)


if __name__ == '__main__':
    main()
