# Prompt Enhancer for OpenCode Desktop

Rewrite a rough draft into a precise prompt without leaving the composer. The
plugin adds a **pill above the composer** and a **button in the composer
toolbar**. Both take the current draft, ask the model to enhance it, and put the
result back into the composer so you can edit it before sending.

This is the desktop (Rune) counterpart of
[opencode_prompt_enhancer](https://github.com/thinakaranmanokaran/opencode_prompt_enhancer),
which is TUI-only.

## Requirements

- OpenCode Desktop with GUI plugin support (contract `1.22` or later).
- A configured provider and model. The composer's selected model is used.

## Install

Add this folder (or a checkout of it) to `plugins` in
`~/.config/opencode/opencode.json`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    "/path/to/opencode-prompt-enhancer-desktop"
  ]
}
```

OpenCode Desktop asks once to enable the plugin and lists the `server-write`
capability it requests. That capability is needed because enhancing sends a
`POST` request to the local OpenCode server.

## Usage

1. Type a draft in the composer.
2. Click **Enhance** (pill above the composer, or the toolbar button).
3. The draft is replaced with the enhanced prompt. Edit it, then send.

Nothing is submitted to the session; the enhancement is a stateless model call.
If you switch tabs while the enhancement runs, the result is written back to
the tab where you started: the plugin briefly focuses it, updates the draft,
and returns you to where you were. If that tab is gone or its draft changed
meanwhile, the result goes to the clipboard instead, with an **Insert here**
action in the toast.

## Options

Options go on the plugin entry:

```jsonc
{
  "plugins": [
    {
      "package": "/path/to/opencode-prompt-enhancer-desktop",
      "options": {
        "role": "Senior TypeScript engineer",
        "specialties": ["React", "Node.js"],
        "tone": "direct",
        "style": "structured",
        "maxWords": 200
      }
    }
  ]
}
```

| Option | Type | Purpose |
| --- | --- | --- |
| `role` | string | Persona role used in the enhancement prompt. |
| `experience` | string \| number | Experience label, e.g. `10 years`. |
| `specialties` | string[] | Skills or technologies to emphasize. |
| `tone` | string | Writing tone. |
| `style` | `balanced` \| `structured` \| `minimal` | Enhancement style. |
| `language` | string | Output language; `auto` keeps the draft language. |
| `maxWords` | number | Optional maximum length of the result. |
| `template` | string | Custom template with `{{placeholders}}`. |
| `rules` | string[] | Replaces the default rules. |
| `examples` | array | Few-shot examples, `{ "input", "output" }` or strings. |
| `extraInstructions` | string | Appended to the enhancement prompt. |

Custom templates support `{{role}}`, `{{experience}}`, `{{specialties}}`,
`{{tone}}`, `{{style}}`, `{{language}}`, `{{maxWords}}`, `{{rules}}`,
`{{examples}}`, `{{extraInstructions}}`, and `{{draft}}`.

## Development

```sh
opencode-desktop --plugin-dir . --plugin-hot
```

- `--plugin-index` prints every plugin, where it runs from, its state, and what
  it contributed.
- `npm install` then `npx tsc --noEmit` type-checks against `@opencode/plugin`.
- The GUI plugin API is experimental; `plugin.toml` targets contract `1.22`.

## License

MIT. The enhancement template is adapted from
[opencode_prompt_enhancer](https://github.com/thinakaranmanokaran/opencode_prompt_enhancer)
by Thinakaran Manokaran (MIT).
