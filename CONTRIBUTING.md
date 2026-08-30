# Contributing

Thanks for helping make agent instruction behavior easier to understand.

1. Open an issue for behavior changes or new agent profiles.
2. Add a focused fixture and a failing test.
3. Run `npm ci`, `npm test`, and `npm run pack:check`.
4. Keep detection deterministic and offline. New heuristics must explain their
   limitations in the rule documentation.
5. Do not add telemetry, remote assets, or repository-content uploads.

Pull requests should describe the user-visible behavior, include test evidence,
and avoid unrelated formatting changes.
