import plugin from "@opencode/plugin"
import ui from "@opencode/ui"

/**
 * Prompt Enhancer for OpenCode Desktop.
 *
 * Adds a composer pill and a composer-toolbar button. Both read the current
 * draft, ask the model to rewrite it into a precise prompt, and put the result
 * back into the composer so it stays editable before sending.
 *
 * The enhancement template is adapted from opencode_prompt_enhancer by
 * Thinakaran Manokaran (MIT):
 * https://github.com/thinakaranmanokaran/opencode_prompt_enhancer
 */

type Example = { input: string; output: string }

export type EnhancerOptions = {
  role?: string
  experience?: string | number
  specialties?: string[]
  tone?: string
  style?: "balanced" | "structured" | "minimal"
  language?: string
  maxWords?: number
  template?: string
  rules?: string[]
  examples?: Array<Example | string>
  extraInstructions?: string
}

const DEFAULT_RULES = [
  "Preserve the user's intent, language, and technical meaning.",
  "Do not invent files, APIs, requirements, values, or constraints that the draft does not state.",
  "Make the goal, context, constraints, and expected output explicit.",
  "If a necessary detail is ambiguous, state the smallest useful assumption inline; do not ask follow-up questions.",
  "Keep the result concise and ready to send.",
  "Return only the enhanced prompt, with no preamble or explanation.",
]

const STYLE_GUIDANCE: Record<NonNullable<EnhancerOptions["style"]>, string> = {
  balanced:
    "Make the request specific and useful without changing the user's intent or adding unsupported requirements. Focus on the goal, context, constraints, and expected output.",
  structured:
    "Organize the enhanced prompt with concise labeled sections where they fit: Goal, Context, Requirements, Constraints, and Expected output. Use only sections supported by the draft and configuration.",
  minimal:
    "Fix wording and ambiguity only. Preserve the original structure and completeness; do not introduce a new format.",
}

function titleCase(value: string): string {
  return value
    .split(/[\s_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ")
}

function experienceLabel(value: string | number): string {
  const trimmed = String(value).trim()
  return /^\d+(?:\.\d+)?$/.test(trimmed) ? `${trimmed} years` : trimmed
}

function persona(options: EnhancerOptions): string {
  const role = options.role?.trim() || "experienced software engineer"
  const experience =
    options.experience !== undefined && String(options.experience).trim()
      ? ` with ${experienceLabel(options.experience)} of experience`
      : ""
  let text = `You are ${titleCase(role)}${experience}.`
  if (options.specialties?.length) {
    text += ` Specialize in ${options.specialties.join(", ")}.`
  }
  if (options.tone) text += ` Use a ${options.tone} tone.`
  if (options.language && options.language.toLowerCase() !== "auto") {
    text += ` Write the enhanced prompt in ${options.language}.`
  }
  return text
}

function formatRules(options: EnhancerOptions): string {
  const rules = options.rules?.length ? options.rules : DEFAULT_RULES
  return rules.map((rule) => `- ${rule}`).join("\n")
}

function formatExamples(options: EnhancerOptions): string {
  if (!options.examples?.length) return "No examples provided."
  return options.examples
    .map((example, index) => {
      const input = typeof example === "string" ? example : example.input
      const output = typeof example === "string" ? example : example.output
      return `Example ${index + 1}\nInput:\n${input}\nEnhanced output:\n${output}`
    })
    .join("\n\n")
}

function placeholderValues(options: EnhancerOptions, draft: string): Record<string, string> {
  return {
    role: options.role ?? "experienced software engineer",
    experience: options.experience !== undefined ? experienceLabel(options.experience) : "",
    specialties: options.specialties?.join(", ") ?? "",
    tone: options.tone ?? "",
    style: options.style ?? "balanced",
    language: options.language ?? "auto",
    maxWords: options.maxWords ? String(options.maxWords) : "",
    rules: formatRules(options),
    examples: formatExamples(options),
    extraInstructions: options.extraInstructions ?? "",
    draft,
  }
}

function defaultTemplate(options: EnhancerOptions): string {
  const extra = options.extraInstructions
    ? `\n\nAdditional instructions:\n${options.extraInstructions}`
    : ""
  const maxWords = options.maxWords ? `\nAim for at most ${options.maxWords} words.` : ""
  return [
    persona(options),
    "",
    "Rewrite the user's draft below into a stronger prompt for an AI coding agent.",
    "",
    "Guidance:",
    STYLE_GUIDANCE[options.style ?? "balanced"],
    "",
    "Rules:",
    formatRules(options),
    "",
    "Examples:",
    formatExamples(options),
    extra,
    maxWords,
    "",
    "User draft:",
    "{{draft}}",
  ].join("\n")
}

export function buildEnhancementPrompt(options: EnhancerOptions, draft: string): string {
  const template = options.template ?? defaultTemplate(options)
  const values = placeholderValues(options, draft)
  let rendered = template.replace(/{{\s*([A-Za-z][A-Za-z0-9_]*)\s*}}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(values, key) ? values[key]! : match,
  )
  if (!/{{\s*draft\s*}}/.test(template)) {
    rendered = `${rendered.trim()}\n\nUser draft:\n${draft}`
  }
  return rendered.trim()
}

const LEADING_PREAMBLE =
  /^(?:sure[,\s]+)?here(?:'s| is)(?: an?| the)? (?:enhanced|improved|rewritten)? ?prompt\s*[:\n]\s*/i

export function cleanEnhancedPrompt(value: string): string {
  let text = value.trim()
  if (!text) return ""

  const fenced = text.match(/^```[^\n]*\n?([\s\S]*?)\n?```$/)
  if (fenced?.[1] !== undefined) {
    text = fenced[1].trim()
  } else {
    text = text.replace(LEADING_PREAMBLE, "").trim()
  }

  const quotePairs: Array<[string, string]> = [
    ['"', '"'],
    ["'", "'"],
    ["“", "”"],
    ["‘", "’"],
  ]
  if (text.length >= 2) {
    for (const [open, close] of quotePairs) {
      if (text.startsWith(open) && text.endsWith(close)) {
        text = text.slice(open.length, -close.length).trim()
        break
      }
    }
  }

  return text.trim()
}

type PendingWrite = {
  tabId: string
  draft: string
  enhanced: string
  returnTo: string | null
}

export default plugin.defineWindow((ctx) => {
  const Composer = ctx.GetService("Composer")
  const Server = ctx.GetService("Server")
  const System = ctx.GetService("System")
  const Tabs = ctx.GetService("Tabs")
  const Toast = ctx.GetService("Toast")
  const changed = ctx.CreateSignal()
  const options = (ctx.options ?? {}) as EnhancerOptions

  let busy = false
  let pendingWrite: PendingWrite | null = null

  function activeTabId(): string | null {
    return Tabs.List().find((tab) => tab.active)?.id ?? null
  }

  async function enhance(): Promise<void> {
    if (busy) return
    if (!Composer.Active()) {
      Toast.Info("No composer", "Open a session or a draft first.")
      return
    }

    const draft = Composer.Text()
    if (!draft.trim()) {
      Toast.Info("Nothing to enhance", "Write a draft in the composer first.")
      return
    }

    // Remember which composer started the request. The model call is async and
    // the user may switch tabs or keep typing meanwhile; the result must never
    // overwrite a different composer's text.
    const tabId = activeTabId()

    busy = true
    changed.Fire()
    try {
      const model = Composer.Model()
      const response = await Server.RequestAsync("POST", "/api/experimental/generate/text", {
        prompt: buildEnhancementPrompt(options, draft),
        model: model ? { providerID: model.providerId, id: model.modelId } : undefined,
      })
      const text = response.json?.data?.text
      if (!response.ok || typeof text !== "string") {
        throw new Error(response.error ?? response.text ?? `Request failed with status ${response.status}`)
      }

      const enhanced = cleanEnhancedPrompt(text)
      if (!enhanced) throw new Error("The model returned an empty prompt.")

      const currentTab = activeTabId()
      const sameTab = currentTab === tabId
      const sameDraft = Composer.Text() === draft

      if (sameTab && sameDraft && Composer.Active()) {
        Composer.SetText(enhanced)
        Composer.Focus()
      } else if (tabId !== null && !sameTab && Tabs.List().some((tab) => tab.id === tabId)) {
        // The user moved to another tab. The API only exposes the active
        // composer, so briefly focus the original tab, write there, and come
        // back. The listener below performs the write when the tab is active.
        pendingWrite = { tabId, draft, enhanced, returnTo: currentTab }
        Tabs.Focus(tabId)
        Toast.Show({
          title: "Enhanced prompt written back",
          description: "The draft was updated in the tab where you started; you stayed here.",
        })
      } else {
        System.CopyText(enhanced)
        Toast.Show({
          title: "Enhanced prompt copied",
          description:
            "The composer changed while enhancing, so the result went to the clipboard instead of overwriting your text.",
          actions: [
            {
              label: "Insert here",
              run: () => {
                if (!Composer.Active()) return
                Composer.SetText(enhanced)
                Composer.Focus()
              },
            },
          ],
        })
      }
    } catch (error) {
      Toast.Error("Enhance failed", error instanceof Error ? error.message : String(error))
    } finally {
      busy = false
      changed.Fire()
    }
  }

  // Completes a deferred write-back once the original tab is active again.
  Tabs.Changed.Connect(() => {
    const pending = pendingWrite
    if (!pending) return
    if (!Tabs.List().some((tab) => tab.id === pending.tabId)) {
      pendingWrite = null
      return
    }
    if (activeTabId() !== pending.tabId) return

    pendingWrite = null
    if (Composer.Active() && Composer.Text() === pending.draft) {
      Composer.SetText(pending.enhanced)
    }
    if (pending.returnTo) Tabs.Focus(pending.returnTo)
  })

  ctx.AddComposerPill({
    id: "enhance",
    order: 10,
    show: () => ({
      label: busy ? "Enhancing…" : "Enhance ✨",
      title: "Rewrite the draft into a precise prompt",
    }),
    run: () => {
      void enhance()
    },
  })

  ctx.AddSlot({
    id: "enhance-button",
    at: "composer.toolbar",
    render: (view) => {
      const active = Composer.Active()
      return view.Memo("enhance-button", `${changed.Version()}:${busy}:${active}`, () =>
        ui.button({
          text: busy ? "Enhancing…" : "Enhance",
          size: "small",
          disabled: busy || !active,
          onPress: view.Handler(() => {
            void enhance()
          }),
        }),
      )
    },
  })
})
