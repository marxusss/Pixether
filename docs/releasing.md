# Release

Update the version in `package.json` and `package-lock.json` together. Use an annotated `v` tag with release notes. Before publishing:

```sh
npm ci
npm run format:check
npm run typecheck
npm run build
npm run test:unit
npm audit --omit=dev
```

Pushing the annotated tag triggers the release workflow, which packages the website, matching source archive and SHA-256 checksums. The website archive includes its source and links directly to it. Default CI dry-runs the same packaging script without publishing a release. Run [GPU smoke checks](../smoke/README.md) on a WebGPU-capable machine. Deploy `dist/` to HTTPS static hosting. Verify the site serves the matching bundle and license notices.

Publish or provide the exact corresponding source with each release. A public GitHub tag and its source archive work when accessible to recipients. If the repository remains private, provide matching source separately. Preserve `LICENSE.txt`, `NOTICE.txt` and `THIRD_PARTY_LICENSES/` in the deployment. See [NOTICE.md](../NOTICE.md).

The free Open-Meteo API is for noncommercial use; follow its terms before monetizing.
