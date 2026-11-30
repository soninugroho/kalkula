# AutoLog specification

Vehicle logbook spec, revision 2 (adds Fuel Management & Efficiency Intelligence).

AutoLog is a **separate project** from Kalkula. Everything that belongs to it lives in this
`autolog/` folder; nothing in Kalkula's `src/`, `package.json` or build depends on it, and
nothing here depends on Kalkula. The folder is self-contained so it can later be moved to its
own repository as is (`git subtree split --prefix=autolog`).

```
autolog/
  README.md            this file
  CLAUDE.md            working rules for contributors and coding agents
  docs/                specification (below)
  apps/web/            PWA                                (planned)
  packages/            fuel-engine, ocr-parsers            (planned)
  supabase/            migrations, edge functions          (planned)
  package.json         own dependencies and scripts        (planned; never share Kalkula's)
```

All paths in the docs (`apps/…`, `packages/…`, `supabase/…`) are relative to `autolog/`.

| Document | Contents |
|---|---|
| [PROJECT_PLAN.md](docs/PROJECT_PLAN.md) | Scope, priorities, decisions, phased roadmap, risks |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | Components, write path, engine, OCR pipeline, navigation, security, cost |
| [DATABASE_SCHEMA.md](docs/DATABASE_SCHEMA.md) | Postgres/Supabase tables, constraints, indexes, RLS, triggers |
| [BUSINESS_RULES.md](docs/BUSINESS_RULES.md) | Every calculation/validation rule with worked examples |
| [IMPLEMENTATION_CHECKLIST.md](docs/IMPLEMENTATION_CHECKLIST.md) | Ordered tasks and the acceptance test matrix |
| [CLAUDE.md](CLAUDE.md) | Invariants and working rules for contributors and coding agents |
