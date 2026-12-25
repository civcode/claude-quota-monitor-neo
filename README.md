# Claude Quota Monitor Neo

Monitor Claude session and weekly usage limits and reset countdowns from your browser toolbar.

An independent, open-source browser extension. Not an official Claude extension or endorsed by its provider.

## Install from source

1. Open `chrome://extensions`.
2. Enable Developer mode.
3. Choose Load unpacked and select the `extension/` directory.
4. Sign in at https://claude.ai in the same Chrome profile.
5. Pin the extension and open its popup. Compare the displayed limits with the provider's [usage dashboard](https://claude.ai/settings/usage).

## Project structure

- `extension/` — Manifest V3 extension source (version 1.0.0).
- `docs/` — website and privacy policy for GitHub Pages.
- `store/` — browser-store submission text and 128 × 128 icon.
- `PUBLISHING.md` — release checklist.

## Privacy and support

- [Privacy policy](https://civcode.github.io/claude-quota-monitor-neo/privacy-policy.html)
- [Report an issue](https://github.com/civcode/claude-quota-monitor-neo/issues)

The extension reads the provider's authenticated quota service. It has no developer-operated backend, analytics or advertising. Its compatibility depends on the provider continuing to expose the required endpoints.

## License

Open source under the MIT license. See [LICENSE](LICENSE). Original copyright notices are retained.
