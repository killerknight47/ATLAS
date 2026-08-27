# Contributing to ATLAS Constellation Engine

Thanks for considering a contribution. This is an AGPL-3.0 project, so by contributing you agree that your contributions are licensed under AGPL-3.0.

## How to contribute

1. **Fork** the repository and create a feature branch.
2. Make focused, well-tested changes.
3. Run the checks: `npm run lint`, `npm run build`, `npm test`.
4. Open a pull request describing the change and its motivation.

## Code conventions

- Auth on every `/api/*` except `/api/health`. Keep it that way.
- Extend `runMoePipeline` (`src/moe/runPipeline.ts`) rather than duplicating the execute pipeline.
- Route all BYOK keys through the single resolver (`resolveRequestApiKeys`) — never per-route key mapping.
- Any consumer of `executeWithFailover` must handle the `degraded` flag; the canned placeholder must never reach a user as an answer.
- Keep the expert registry exactly as declared; compose new capabilities by wiring existing experts or add a new expert deliberately.
- Prefer uid-scoped ownership checks over trusting body ids.

## Security notes

- Review `src/api/middleware/` and `firestore.rules` before changing anything auth-related.
- Do not commit `.env`, real Firebase configs, or any credential. Use the `.example` templates.

## License

By contributing you agree that your contributions are released under the AGPL-3.0 license (see [`LICENSE`](LICENSE)).