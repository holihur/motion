import { useEffect, useMemo, useRef, useState } from "react"
import { ArrowLeftRight, Copy, Loader2, Wrench } from "lucide-react"
import { toast } from "sonner"
import { tr } from "@/lib/i18n"
import { cn } from "@/lib/utils"
import type { Block, ToolData, ToolKind } from "@/lib/types"
import {
  base64Decode,
  base64Encode,
  decryptToolText,
  encryptToolText,
  formatRadix,
  formatTime,
  parseRadixInput,
  parseTimeInput,
  urlDecode,
  urlEncode,
} from "@/lib/tools"

const KINDS: { id: ToolKind; label: string }[] = [
  { id: "time", label: "Time" },
  { id: "base64", label: "Base64" },
  { id: "url", label: "URL" },
  { id: "cipher", label: "Cipher" },
  { id: "radix", label: "Number base" },
]

const RADIX_ROWS = [
  { base: 2, label: "Binary" },
  { base: 8, label: "Octal" },
  { base: 10, label: "Decimal" },
  { base: 16, label: "Hexadecimal" },
  { base: 36, label: "Base 36" },
]

export function ToolBlock({
  block,
  readOnly,
  autoFocus,
  onUpdate,
}: {
  block: Block
  readOnly: boolean
  autoFocus?: boolean
  onUpdate: (patch: Partial<Block>) => void
}) {
  const tool: ToolData = block.tool ?? { kind: "time" }
  const kind = tool.kind
  const input = tool.input ?? ""
  const direction = tool.direction === "decode" ? "decode" : "encode"
  const cipherDirection = tool.cipherDirection === "decrypt" ? "decrypt" : "encrypt"
  const urlSafe = Boolean(tool.urlSafe)
  const fromBase = tool.fromBase && tool.fromBase >= 2 && tool.fromBase <= 36 ? tool.fromBase : 10

  const [cipherInput, setCipherInput] = useState("")
  const [passphrase, setPassphrase] = useState("")
  const [cipherResult, setCipherResult] = useState("")
  const [cipherBusy, setCipherBusy] = useState(false)
  const [cipherError, setCipherError] = useState("")
  const primaryRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null)
  const cipherRunRef = useRef(0)
  // Each tool remembers its own draft for this session, so switching tabs no
  // longer carries a Base64 string into the timestamp field.
  const inputMemory = useRef<Partial<Record<ToolKind, string>>>({ [kind]: input })

  useEffect(() => {
    if (autoFocus) primaryRef.current?.focus()
  }, [autoFocus])

  function updateTool(patch: Partial<ToolData>) {
    onUpdate({ tool: { ...tool, ...patch } })
  }

  function selectKind(next: ToolKind) {
    if (next === kind || readOnly) return
    inputMemory.current[kind] = input
    setCipherError("")
    updateTool({ kind: next, input: inputMemory.current[next] ?? "" })
  }

  function swapDirection() {
    if (readOnly || !converted.value) return
    updateTool({
      direction: direction === "encode" ? "decode" : "encode",
      input: converted.value,
    })
  }

  function copy(value: string) {
    if (!value) return
    void navigator.clipboard.writeText(value).then(
      () => toast.success(tr("Copied")),
      () => toast.error(tr("Could not copy")),
    )
  }

  const time = useMemo(() => (kind === "time" && input.trim() ? parseTimeInput(input) : null), [kind, input])
  const timeParts = useMemo(() => (time ? formatTime(time) : null), [time])

  const converted = useMemo(() => {
    if (input.trim() === "") return { value: "" }
    try {
      if (kind === "base64") {
        return { value: direction === "encode" ? base64Encode(input, urlSafe) : base64Decode(input) }
      }
      if (kind === "url") {
        return { value: direction === "encode" ? urlEncode(input) : urlDecode(input) }
      }
    } catch (error) {
      return { value: "", error: error instanceof Error ? error.message : "Something went wrong." }
    }
    return { value: "" }
  }, [kind, input, direction, urlSafe])

  const radixInput = input.replace(/[\s_]/g, "")
  const radixTooLong = kind === "radix" && radixInput.length > 256
  const radixValue = useMemo(
    () => (kind === "radix" && radixInput ? parseRadixInput(input, fromBase) : null),
    [kind, input, fromBase, radixInput],
  )

  async function runCipher() {
    const runId = ++cipherRunRef.current
    setCipherError("")
    setCipherResult("")
    if (!passphrase) {
      setCipherError(tr("Enter a passphrase first."))
      return
    }
    if (!cipherInput.trim()) {
      setCipherError(tr("Enter some text first."))
      return
    }
    setCipherBusy(true)
    try {
      const result = cipherDirection === "encrypt"
        ? await encryptToolText(cipherInput, passphrase)
        : await decryptToolText(cipherInput, passphrase)
      if (cipherRunRef.current === runId) setCipherResult(result)
    } catch (error) {
      if (cipherRunRef.current === runId) {
        setCipherError(tr(error instanceof Error ? error.message : "Something went wrong."))
      }
    } finally {
      if (cipherRunRef.current === runId) setCipherBusy(false)
    }
  }

  // Run the cipher once the user pauses, so it behaves like the live tools.
  useEffect(() => {
    if (kind !== "cipher" || !passphrase || !cipherInput.trim()) return
    const timer = window.setTimeout(() => void runCipher(), 900)
    return () => window.clearTimeout(timer)
    // runCipher is intentionally omitted: the inputs below are its only state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, cipherInput, passphrase, cipherDirection])

  function onCipherKeyDown(event: React.KeyboardEvent<HTMLElement>) {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      void runCipher()
    }
  }

  return (
    <div
      id={`block-input-${block.id}`}
      data-block-input
      tabIndex={0}
      className="my-2 overflow-hidden bg-card transition-shadow hover:shadow-xs"
    >
      <div className="flex items-center gap-1.5 border-b border-border/60 px-2.5 py-1.5 text-[10px]">
        <Wrench className="size-3.5 text-brand" />
        <span className="font-semibold tracking-wider">{tr("Toolbox")}</span>
        <span className="ml-auto hidden text-[10px] text-muted-foreground sm:inline">
          {tr(KINDS.find((item) => item.id === kind)?.label ?? "Toolbox")}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1 border-b border-border/60 px-2 py-1.5">
        {KINDS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={kind === item.id}
            disabled={readOnly && kind !== item.id}
            onClick={() => selectKind(item.id)}
            className={cn(
              "rounded px-2 py-1 text-[11px] font-medium transition",
              kind === item.id
                ? "bg-brand/10 text-brand"
                : "text-muted-foreground hover:bg-accent hover:text-foreground",
              readOnly && kind !== item.id && "cursor-not-allowed opacity-50 hover:bg-transparent hover:text-muted-foreground",
            )}
          >
            {tr(item.label)}
          </button>
        ))}
      </div>

      {kind === "time" && (
        <div className="space-y-3 p-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              ref={(node) => { primaryRef.current = node }}
              value={input}
              readOnly={readOnly}
              onChange={(event) => updateTool({ input: event.target.value })}
              spellCheck={false}
              inputMode="text"
              placeholder={tr("Paste a timestamp, Unix time or date")}
              aria-label={tr("Input")}
              className="h-9 min-w-0 flex-1 rounded-md border bg-background px-2.5 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
            />
            {!readOnly && (
              <button
                type="button"
                onClick={() => updateTool({ input: String(Math.floor(Date.now() / 1000)) })}
                className="h-9 shrink-0 rounded-md border px-2.5 text-[11px] font-medium text-muted-foreground transition hover:bg-accent hover:text-foreground"
              >
                {tr("Now")}
              </button>
            )}
          </div>
          {input.trim() !== "" && !time && (
            <p className="text-[11px] text-destructive">{tr("Enter a valid date, timestamp or Unix time.")}</p>
          )}
          {timeParts && (
            <div className="overflow-hidden rounded-lg border bg-muted/10">
              <ValueRow label={tr("Local time")} value={timeParts.local} onCopy={copy} />
              <ValueRow label={tr("UTC time")} value={timeParts.utc} onCopy={copy} />
              <ValueRow label={tr("Relative time")} value={timeParts.relative} onCopy={copy} />
              <ValueRow label={tr("ISO 8601")} value={timeParts.iso} onCopy={copy} />
              <ValueRow label={tr("Unix seconds")} value={timeParts.seconds} onCopy={copy} />
              <ValueRow label={tr("Unix milliseconds")} value={timeParts.milliseconds} onCopy={copy} />
            </div>
          )}
        </div>
      )}

      {(kind === "base64" || kind === "url") && (
        <div className="space-y-3 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              value={direction}
              options={[{ value: "encode", label: "Encode" }, { value: "decode", label: "Decode" }]}
              onChange={(next) => !readOnly && updateTool({ direction: next })}
              disabled={readOnly}
            />
            {kind === "base64" && (
              <label className="ml-auto flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <input
                  type="checkbox"
                  checked={urlSafe}
                  disabled={readOnly}
                  onChange={(event) => updateTool({ urlSafe: event.target.checked })}
                  className="size-3 accent-brand"
                />
                {tr("URL-safe")}
              </label>
            )}
          </div>
          <textarea
            ref={(node) => { primaryRef.current = node }}
            value={input}
            readOnly={readOnly}
            onChange={(event) => updateTool({ input: event.target.value })}
            spellCheck={false}
            rows={3}
            placeholder={
              kind === "base64"
                ? direction === "encode" ? tr("Enter text to encode") : tr("Paste Base64 to decode")
                : direction === "encode" ? tr("Enter text to URL-encode") : tr("Paste a URL-encoded value")
            }
            aria-label={tr("Input")}
            className="block w-full resize-y rounded-md border bg-background px-2.5 py-2 font-mono text-xs leading-5 outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
          />
          <div>
            <div className="mb-1 flex items-center justify-between px-0.5">
              <span className="text-[10px] font-semibold text-muted-foreground">{tr("Output")}</span>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={swapDirection}
                  disabled={!converted.value || readOnly}
                  aria-label={tr("Swap")}
                  className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground transition hover:bg-accent hover:text-foreground disabled:opacity-40"
                >
                  <ArrowLeftRight className="size-3" /> {tr("Swap")}
                </button>
                <button
                  type="button"
                  onClick={() => copy(converted.value)}
                  disabled={!converted.value}
                  className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground transition hover:bg-accent hover:text-foreground disabled:opacity-40"
                >
                  <Copy className="size-3" /> {tr("Copy")}
                </button>
              </div>
            </div>
            <textarea
              readOnly
              value={converted.value}
              onFocus={(event) => event.currentTarget.select()}
              rows={3}
              spellCheck={false}
              placeholder={tr("Result")}
              aria-label={tr("Output")}
              className="block w-full resize-y rounded-md border bg-muted/20 px-2.5 py-2 font-mono text-xs leading-5 outline-none"
            />
            {converted.error && <p className="mt-1 text-[11px] text-destructive">{tr(converted.error)}</p>}
          </div>
        </div>
      )}

      {kind === "radix" && (
        <div className="space-y-3 p-3">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              {tr("Input")}
              <select
                value={fromBase}
                disabled={readOnly}
                onChange={(event) => updateTool({ fromBase: Number(event.target.value) })}
                aria-label={tr("Number base")}
                className="h-8 rounded-md border bg-background px-1.5 text-xs text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
              >
                {RADIX_ROWS.map((row) => (
                  <option key={row.base} value={row.base}>{tr(row.label)} ({row.base})</option>
                ))}
              </select>
            </label>
            <input
              ref={(node) => { primaryRef.current = node }}
              value={input}
              readOnly={readOnly}
              onChange={(event) => updateTool({ input: event.target.value })}
              spellCheck={false}
              placeholder={tr("Enter a number")}
              aria-label={tr("Input")}
              className="h-9 min-w-0 flex-1 rounded-md border bg-background px-2.5 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
            />
          </div>
          {input.trim() !== "" && radixValue === null && (
            <p className="text-[11px] text-destructive">
              {radixTooLong ? tr("That number is too long to convert.") : tr("Enter a number that matches the selected base.")}
            </p>
          )}
          {radixValue !== null && (
            <div className="overflow-hidden rounded-lg border bg-muted/10">
              {RADIX_ROWS.map((row) => (
                <ValueRow
                  key={row.base}
                  label={`${tr(row.label)} (${row.base})`}
                  value={formatRadix(radixValue, row.base)}
                  onCopy={copy}
                />
              ))}
            </div>
          )}
          <p className="text-[10px] text-muted-foreground">{tr("Use 0x, 0b or 0o prefixes to override the base.")}</p>
        </div>
      )}

      {kind === "cipher" && (
        <div className="space-y-3 p-3">
          <Segmented
            value={cipherDirection}
            options={[{ value: "encrypt", label: "Encrypt" }, { value: "decrypt", label: "Decrypt" }]}
            onChange={(next) => {
              if (readOnly) return
              updateTool({ cipherDirection: next })
              setCipherResult("")
              setCipherError("")
            }}
            disabled={readOnly}
          />
          <label className="block space-y-1">
            <span className="text-[10px] font-semibold text-muted-foreground">{tr("Passphrase")}</span>
            <input
              type="password"
              value={passphrase}
              autoComplete="off"
              onChange={(event) => { setPassphrase(event.target.value); setCipherResult(""); setCipherError("") }}
              onKeyDown={onCipherKeyDown}
              placeholder={tr("Enter a passphrase")}
              aria-label={tr("Passphrase")}
              className="h-9 w-full rounded-md border bg-background px-2.5 font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[10px] font-semibold text-muted-foreground">
              {cipherDirection === "encrypt" ? tr("Plain text") : tr("Ciphertext")}
            </span>
            <textarea
              ref={(node) => { primaryRef.current = node }}
              value={cipherInput}
              onChange={(event) => { setCipherInput(event.target.value); setCipherResult(""); setCipherError("") }}
              onKeyDown={onCipherKeyDown}
              spellCheck={false}
              rows={3}
              placeholder={cipherDirection === "encrypt" ? tr("Enter plain text") : tr("Paste ciphertext")}
              aria-label={cipherDirection === "encrypt" ? tr("Plain text") : tr("Ciphertext")}
              className="block w-full resize-y rounded-md border bg-background px-2.5 py-2 font-mono text-xs leading-5 outline-none focus-visible:ring-2 focus-visible:ring-ring/25"
            />
          </label>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void runCipher()}
              disabled={cipherBusy}
              className="inline-flex h-8 items-center gap-1.5 rounded-md bg-brand px-3 text-xs font-medium text-white transition hover:opacity-90 disabled:opacity-60"
            >
              {cipherBusy && <Loader2 className="size-3.5 animate-spin" />}
              {cipherDirection === "encrypt" ? tr("Encrypt text") : tr("Decrypt text")}
            </button>
            {cipherResult && (
              <button
                type="button"
                onClick={() => copy(cipherResult)}
                className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] text-muted-foreground transition hover:bg-accent hover:text-foreground"
              >
                <Copy className="size-3" /> {tr("Copy")}
              </button>
            )}
          </div>
          {cipherError && <p className="text-[11px] text-destructive">{cipherError}</p>}
          {cipherResult && (
            <textarea
              readOnly
              value={cipherResult}
              onFocus={(event) => event.currentTarget.select()}
              rows={3}
              spellCheck={false}
              aria-label={cipherDirection === "encrypt" ? tr("Ciphertext") : tr("Plain text")}
              className="block w-full resize-y rounded-md border bg-muted/20 px-2.5 py-2 font-mono text-xs leading-5 outline-none"
            />
          )}
          <p className="text-[10px] leading-4 text-muted-foreground">
            {tr("Encrypted in your browser with AES-256-GCM.")} {tr("Nothing you type here is saved to the page.")}
          </p>
        </div>
      )}
    </div>
  )
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
  disabled,
}: {
  value: T
  options: { value: T; label: string }[]
  onChange: (value: T) => void
  disabled?: boolean
}) {
  return (
    <div className="inline-flex items-center rounded-md bg-muted/60 p-0.5">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          disabled={disabled}
          onClick={() => onChange(option.value)}
          className={cn(
            "rounded px-2 py-1 text-[11px] font-medium transition",
            value === option.value
              ? "bg-background text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground",
            disabled && "cursor-not-allowed",
          )}
        >
          {tr(option.label)}
        </button>
      ))}
    </div>
  )
}

function ValueRow({ label, value, onCopy }: { label: string; value: string; onCopy: (value: string) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b border-border/40 px-2.5 py-2 text-[11px] last:border-b-0">
      <span className="min-w-16 text-muted-foreground">{label}</span>
      <span className="order-3 w-full min-w-0 break-all font-mono sm:order-none sm:w-auto sm:flex-1">{value}</span>
      <button
        type="button"
        onClick={() => onCopy(value)}
        aria-label={tr("Copy")}
        className="ml-auto shrink-0 rounded p-1 text-muted-foreground opacity-60 transition hover:bg-accent hover:text-foreground hover:opacity-100 sm:ml-0"
      >
        <Copy className="size-3" />
      </button>
    </div>
  )
}
