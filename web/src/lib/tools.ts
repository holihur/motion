import { decryptSecret, encryptSecret } from "@/lib/crypto"
import { locale } from "@/lib/i18n"

/**
 * Pure helpers behind the toolbox block. Everything runs in the browser; the
 * cipher helpers never send plaintext or the passphrase anywhere.
 */

const CIPHER_PREFIX = "motion1"

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ""
  const chunk = 0x8000
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk))
  }
  return btoa(binary)
}

function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const binary = atob(value)
  const bytes = new Uint8Array(new ArrayBuffer(binary.length))
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

function toBase64Url(value: string): string {
  return value.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

function fromBase64Url(value: string): string {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/")
  return normalized + "=".repeat((4 - (normalized.length % 4)) % 4)
}

export function base64Encode(text: string, urlSafe = false): string {
  const value = bytesToBase64(new TextEncoder().encode(text))
  return urlSafe ? toBase64Url(value) : value
}

export function base64Decode(value: string): string {
  const normalized = value.trim().replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/")
  if (!normalized || normalized.length % 4 === 1) {
    throw new Error("Could not decode this Base64 value.")
  }
  let binary: string
  try {
    binary = atob(normalized + "=".repeat((4 - (normalized.length % 4)) % 4))
  } catch {
    throw new Error("Could not decode this Base64 value.")
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)))
  } catch {
    throw new Error("Could not decode this Base64 value.")
  }
}

export function urlEncode(text: string): string {
  return encodeURIComponent(text)
}

export function urlDecode(text: string): string {
  try {
    return decodeURIComponent(text.trim())
  } catch {
    throw new Error("Could not decode this URL value.")
  }
}

/** Parses Unix seconds/milliseconds/microseconds/nanoseconds or a date string. */
export function parseTimeInput(raw: string): Date | null {
  const value = raw.trim()
  if (!value) return null
  if (/^-?\d+(\.\d+)?$/.test(value)) {
    const amount = Number(value)
    if (!Number.isFinite(amount)) return null
    const magnitude = Math.abs(amount)
    const milliseconds =
      magnitude < 1e11 ? amount * 1_000 // seconds
        : magnitude < 1e14 ? amount // milliseconds
          : magnitude < 1e17 ? amount / 1_000 // microseconds
            : amount / 1_000_000 // nanoseconds
    const date = new Date(milliseconds)
    return Number.isNaN(date.getTime()) ? null : date
  }
  const normalized = value.replace(/^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}(?::\d{2})?)/, "$1T$2")
  const date = new Date(normalized)
  return Number.isNaN(date.getTime()) ? null : date
}

export interface TimeParts {
  local: string
  utc: string
  relative: string
  iso: string
  seconds: string
  milliseconds: string
}

const RELATIVE_UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 60 * 60],
  ["month", 30 * 24 * 60 * 60],
  ["week", 7 * 24 * 60 * 60],
  ["day", 24 * 60 * 60],
  ["hour", 60 * 60],
  ["minute", 60],
  ["second", 1],
]

/** "in 3 days" / "2 hours ago", localized with the app language. */
export function formatRelative(date: Date, now = Date.now()): string {
  const difference = (date.getTime() - now) / 1000
  const magnitude = Math.abs(difference)
  let [unit, seconds] = RELATIVE_UNITS[RELATIVE_UNITS.length - 1]
  for (const [candidate, size] of RELATIVE_UNITS) {
    if (magnitude >= size) {
      unit = candidate
      seconds = size
      break
    }
  }
  const value = Math.round(difference / seconds) || 0
  return new Intl.RelativeTimeFormat(locale(), { numeric: "auto" }).format(value, unit)
}

export function formatTime(date: Date): TimeParts {
  const local = new Intl.DateTimeFormat(locale(), {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "short",
  }).format(date)
  const utc = new Intl.DateTimeFormat(locale(), {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: "UTC",
  }).format(date) + " UTC"
  return {
    local,
    utc,
    relative: formatRelative(date),
    iso: date.toISOString(),
    seconds: String(Math.floor(date.getTime() / 1000)),
    milliseconds: String(date.getTime()),
  }
}

const RADIX_PREFIX: Record<string, number> = { "0x": 16, "0b": 2, "0o": 8 }

/** Parses an integer in a base; 0x / 0b / 0o prefixes override the base. */
export function parseRadixInput(raw: string, base: number): bigint | null {
  let value = raw.trim().replace(/[\s_]/g, "")
  if (!value || value.length > 256) return null
  let negative = false
  if (value.startsWith("+") || value.startsWith("-")) {
    negative = value.startsWith("-")
    value = value.slice(1)
  }
  const prefix = value.slice(0, 2).toLowerCase()
  if (RADIX_PREFIX[prefix]) {
    base = RADIX_PREFIX[prefix]
    value = value.slice(2)
  }
  if (!value || base < 2 || base > 36) return null
  let result = 0n
  const radix = BigInt(base)
  for (const char of value.toLowerCase()) {
    const digit = parseInt(char, 36)
    if (Number.isNaN(digit) || digit >= base) return null
    result = result * radix + BigInt(digit)
  }
  return negative ? -result : result
}

export function formatRadix(value: bigint, base: number): string {
  const digits = (value < 0 ? -value : value).toString(base)
  return (value < 0 ? "-" : "") + (base === 16 ? digits.toUpperCase() : digits)
}

function assertCryptoAvailable() {
  if (!globalThis.crypto?.subtle) {
    throw new Error("Cipher tools need HTTPS or localhost.")
  }
}

/** Encrypts text and returns one copy-paste token: motion1.salt.iv.ciphertext. */
export async function encryptToolText(text: string, passphrase: string): Promise<string> {
  assertCryptoAvailable()
  const encrypted = await encryptSecret(text, passphrase)
  return [CIPHER_PREFIX, toBase64Url(encrypted.salt), toBase64Url(encrypted.iv), toBase64Url(encrypted.ciphertext)].join(".")
}

export async function decryptToolText(token: string, passphrase: string): Promise<string> {
  assertCryptoAvailable()
  const parts = token.trim().split(".")
  if (parts.length !== 4 || parts[0] !== CIPHER_PREFIX) {
    throw new Error("Unrecognized ciphertext. It should start with motion1.")
  }
  try {
    return await decryptSecret(
      {
        salt: fromBase64Url(parts[1]),
        iv: fromBase64Url(parts[2]),
        ciphertext: fromBase64Url(parts[3]),
      },
      passphrase,
    )
  } catch {
    throw new Error("The passphrase is wrong or the ciphertext was tampered with.")
  }
}
