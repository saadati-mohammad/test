# Browser end-to-end tests

Use Playwright for real user journeys, not just component implementation details.

When the dashboard is implemented, add tests here for:

1. Initial page load, navigation, empty/loading/error states, and responsive layouts.
2. Dashboard values and timestamps matching the API response.
3. Pause/resume/stop controls, including authorization and confirmation behavior.
4. Visible fail-safe state when the API is unavailable or market data is stale.
5. Accessibility basics: semantic roles, keyboard navigation, and focus visibility.
6. No accidental exposure of secrets, private configuration, or live-trading controls.

Run against local development with an explicit `BASE_URL`, then against the deployed staging URL. Production checks must be read-only and must never submit a trade or mutate account state. Capture screenshots, traces, console errors, failed requests, and browser versions as CI artifacts where appropriate.

Do not create a fake dashboard merely to make the smoke test pass. The root-level Playwright test currently verifies only that the pinned browser toolchain launches correctly.
