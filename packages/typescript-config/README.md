# @workspace/typescript-config

Presets laid over the repository's `tsconfig.base.json`. Extend both, the base first:

```json
{ "extends": ["../../tsconfig.base.json", "@workspace/typescript-config/library.json"] }
```

- `library.json`: published source. Declarations are emitted from annotations alone, and no ambient types are in scope.
- `app.json`: apps, tests and tooling. Nothing is published, so exports need no annotations; `@n-uf/*` packages resolve
  to their source.

The presets do not extend the base themselves: Vite resolves that path from the symlink in `node_modules`, where there is
no base.
