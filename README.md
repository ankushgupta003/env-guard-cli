# @ankush.gupta/env-guard

Zero-dependency Node.js environment variable validator and CLI that checks `process.env` and `.env` files against `.env.example`.

## CLI Quickstart

```bash
npx @ankush.gupta/env-guard
```

### Flags

| Flag | Description |
| --- | --- |
| `--example <path>` | Path to `.env.example` schema file (default: `.env.example`) |
| `--env <path>` | Path to `.env` file to validate alongside `process.env` |
| `--strict` | Flag undocumented variables not present in `.env.example` |
| `-h, --help` | Show help message |

## Optional Keys (`# optional`)

Mark keys as optional in `.env.example` using an inline or immediately preceding `# optional` comment:

```dotenv
DATABASE_URL=postgres://localhost:5432/app
SENTRY_DSN= # optional
# optional
DEBUG=false
```

## Programmatic Usage

```ts
import { guardEnv } from '@ankush.gupta/env-guard';

guardEnv({
  strict: true,
  rules: { PORT: 'number', API_URL: 'url' },
});
```

## License

MIT
