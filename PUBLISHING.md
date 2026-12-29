# Publishing checklist

## Before uploading

- Check the privacy policy against the final source and complete the Chrome Web Store privacy disclosures.
- Confirm you have the right to publish the extension name and icon; MIT source licensing does not automatically grant trademark rights. Do not represent it as an official provider product.
- Keep the source and all original MIT copyright notices in this public repository.
- GitHub repository Settings → Pages → Deploy from a branch → main → /docs. Check that the website and privacy-policy URL load without authentication.
- Test using a signed-in test account on https://claude.ai. Compare quota direction, reset times, plan, credit values where relevant, cached popup rendering, signed-out feedback and manual refresh against provider data.
- Capture at least one real extension screenshot (1280 × 800 or 640 × 400). Hide personal account information. Use store/icon-128.png as the store icon.
- Review store/listing.md; update any inaccurate statements before submission.

## Create the store package

ZIP the contents of `extension/` (not the enclosing directory). The manifest.json must be at the ZIP root. Include every source file, icon, locale and license in extension/. Do not include docs/, store/, Git metadata or secrets.

On a system with zip installed:

```sh
cd extension
zip -r ../claude-quota-monitor-neo.zip . -x '*.DS_Store'
```

Upload that ZIP to the Chrome Web Store developer dashboard. Complete listing, distribution, privacy and review instructions. Use the actual Pages privacy URL. Keep the listing unlisted for initial testing if desired; choose public visibility when ready. Increment the manifest version for every subsequent uploaded release.

No GitHub Actions workflow is included. Store submission and publication are manual.
