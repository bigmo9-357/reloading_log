# Security

Reload Log runs on your own computer. The server listens on `127.0.0.1` only, and it rejects requests with a wrong Host header or a foreign Origin. Your data stays in a local SQLite file; nothing is sent anywhere.

## Reporting a problem
Please report suspected security problems privately to **bigmo9@gmail.com**, not in a public issue. Include the version (shown in the sidebar footer), your operating system, and steps to reproduce. I aim to acknowledge reports within a week.

## Supported versions
Only the latest release receives fixes.

## Data and safety
Back up your data from **Data & Storage**. Daily automatic backups are kept in the data folder shown there. The app does not recommend or validate loads; see [LICENSING.md](LICENSING.md).
