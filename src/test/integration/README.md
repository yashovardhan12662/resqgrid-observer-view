# Integration tests

`bun run test:integration` runs the platform against the live backend. It needs two signed-in accounts:

- `RESQ_MANAGER_TOKEN`: access token of an account with the emergency manager role. Sign-up grants no role, so give a test account this role directly in the database first.
- `RESQ_MEMBER_TOKEN` and `RESQ_MEMBER_ID`: access token and user id of a second account with **no role**.
  The suite grants and changes this account's role itself.

The suite changes the simulated scenario (orders, stock, vehicles, agent runs) and resets it when it finishes.
A disaster it registers is named "Integration test drill" and is not removed by the reset.
Without the three variables every test is skipped.
