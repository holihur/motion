import { Fragment, lazy, Suspense, useEffect, useMemo, useRef, useState } from "react"
import { useNavigate, useParams } from "react-router-dom"
import {
  AlertCircle,
  Check,
  ChevronRight,
  Clock3,
  FileQuestion,
  FileText,
  Fullscreen,
  ListTree,
  ImagePlus,
  LockKeyhole,
  Loader2,
  MessageSquare,
  MessageSquarePlus,
  MoreHorizontal,
  Plus,
  Redo2,
  RotateCcw,
  SmilePlus,
  Sparkles,
  SquarePen,
  Square,
  Star,
  Undo2,
  Users,
  Volume2,
} from "lucide-react"
import { toast } from "sonner"
import { ApiError, api, getClientId } from "@/lib/api"
import { tr } from "@/lib/i18n"
import { takeCreatedPage } from "@/lib/created-page-cache"
import { pageThemeStyle } from "@/lib/page-theme"
import type { Block, Comment, Member, Page } from "@/lib/types"
import type { HeadingItem } from "@/components/editor/rich-blocks"
import { applyBlockSync, diffBlocks } from "@/lib/blocks"
import { cn, initials, uid } from "@/lib/utils"
import { caretOffset, focusBlockById, setCaret } from "@/lib/caret"
import { SaveIndicator, rangeFromOffsets } from "@/components/editor/page-helpers"
import { Breadcrumbs } from "@/components/editor/page-breadcrumbs"
import { MobileToolButton } from "@/components/editor/mobile-tools"
import { isImeKeyEvent } from "@/lib/keyboard"
import { RealtimeClient, type RealtimePresence } from "@/lib/realtime"
import { coverStyle } from "@/lib/covers"
import { buildTree, ancestorChain, pageTitle } from "@/lib/tree"
import { Backlinks } from "@/components/editor/backlinks"
import { hasMarkdownSyntax, parseMarkdownToBlocks } from "@/lib/markdown-import"
import { useWorkspaceStore } from "@/stores/workspace"
import { useAuthStore } from "@/stores/auth"
import { useUIStore } from "@/stores/ui"
import { clearDraft, flushOfflineDrafts, pageFromDraft, pageMeta, readCachedPage, readDraft, writeCachedPage, writeDraft, type PageDraft } from "@/lib/offline-drafts"
import { SidebarToggle } from "@/components/app/sidebar-toggle"
import { PageActionsMenu } from "@/components/app/page-actions"
import { BlockEditor } from "@/components/editor/block-editor"
import { FindBar } from "@/components/editor/find-bar"
import { broadcastPageSaved } from "@/lib/page-events"
import { EmojiPicker } from "@/components/editor/emoji-picker"
import { BLOCK_LABELS } from "@/components/editor/commands"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { CoverPicker } from "@/components/editor/cover-picker"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import type { CommentSelection } from "@/components/comments/comment-composer"

const ShareDialog = lazy(() =>
  import("@/components/app/share-dialog").then((module) => ({ default: module.ShareDialog })),
)
const HistoryDialog = lazy(() =>
  import("@/components/editor/history-dialog").then((module) => ({ default: module.HistoryDialog })),
)
const CommentsPanel = lazy(() =>
  import("@/components/comments/comments-panel").then((module) => ({ default: module.CommentsPanel })),
)
const AIPanel = lazy(() =>
  import("@/components/ai/ai-panel").then((module) => ({ default: module.AIPanel })),
)
const CommentComposer = lazy(() =>
  import("@/components/comments/comment-composer").then((module) => ({
    default: module.CommentComposer,
  })),
)

type SaveState = "saved" | "saving" | "error"

interface Snapshot {
  pageId: string
  title: string
  icon: string
  cover: string
  blocks: Block[]
}

function signature(snapshot: Pick<Snapshot, "title" | "icon" | "cover" | "blocks">) {
  return JSON.stringify({
    title: snapshot.title,
    icon: snapshot.icon,
    cover: snapshot.cover,
    blocks: snapshot.blocks,
  })
}

function emptyBlock(): Block {
  return { id: uid(), type: "paragraph", text: "", checked: false }
}

function PageStats({ blocks }: { blocks: { text: string }[] }) {
  const stats = useMemo(() => {
    let chars = 0
    for (const b of blocks) chars += [...(b.text || "")].length
    return { chars, blocks: blocks.length }
  }, [blocks])
  if (stats.chars === 0) return null
  return (
    <span title={tr("{n} characters · {m} blocks", { n: stats.chars, m: stats.blocks })} className="hidden shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] tabular-nums text-muted-foreground sm:block">
      {tr("{n} chars", { n: stats.chars > 10000 ? `${(stats.chars / 1000).toFixed(1)}k` : String(stats.chars) })}
    </span>
  )
}

export function PageEditor() {
  const { pageId } = useParams<{ pageId: string }>()
  const navigate = useNavigate()
  const pages = useWorkspaceStore((state) => state.pages)
  const activeId = useWorkspaceStore((state) => state.activeId)
  const setActive = useWorkspaceStore((state) => state.setActive)
  const patchSummary = useWorkspaceStore((state) => state.patchSummary)
  const refreshPages = useWorkspaceStore((state) => state.refreshPages)
  const toggleFavorite = useWorkspaceStore((state) => state.toggleFavorite)

  const [page, setPage] = useState<Page | null>(null)
  const [blocks, setBlocks] = useState<Block[]>([emptyBlock()])
  const [outline, setOutline] = useState<HeadingItem[]>([])
  const [members, setMembers] = useState<Member[]>([])
  const [layoutPage, setLayoutPage] = useState<Page | null>(null)
  const [layoutVersion, setLayoutVersion] = useState(0)
  const [title, setTitle] = useState("")
  const [icon, setIcon] = useState("")
  const [cover, setCover] = useState("")
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [saveState, setSaveState] = useState<SaveState>("saved")
  const [, setHistoryVersion] = useState(0)
  const [localDraft, setLocalDraft] = useState(false)
  const [draftFailed, setDraftFailed] = useState(false)
  const [collaborators, setCollaborators] = useState<RealtimePresence[]>([])
  const [liveStatus, setLiveStatus] = useState<"connecting" | "connected" | "disconnected">("connecting")
  const [online, setOnline] = useState(() => navigator.onLine)
  const [shareOpen, setShareOpen] = useState(false)
  const [findOpen, setFindOpen] = useState(false)
  const [historyOpen, setHistoryOpen] = useState(false)
  const [commentsOpen, setCommentsOpen] = useState(false)
  const [aiOpen, setAiOpen] = useState(false)
  const [composerOpen, setComposerOpen] = useState(false)
  const zenMode = useUIStore((state) => state.zenMode)
  const setZenMode = useUIStore((state) => state.setZenMode)
  const [reading, setReading] = useState(false)

  function toggleReadAloud() {
    try {
      if (reading) {
        window.speechSynthesis?.cancel()
        setReading(false)
        return
      }
      const text = [title, ...blocks.map((b) => b.text || "")].join("\n").slice(0, 8000)
      if (!text.trim()) {
        toast.error(tr("Nothing to read"))
        return
      }
      const utter = new SpeechSynthesisUtterance(text)
      utter.lang = document.documentElement.lang || "zh-CN"
      utter.onend = () => setReading(false)
      utter.onerror = () => setReading(false)
      window.speechSynthesis?.cancel()
      window.speechSynthesis?.speak(utter)
      setReading(true)
    } catch {
      toast.error(tr("Read aloud not supported"))
    }
  }

  useEffect(() => () => {
    try {
      window.speechSynthesis?.cancel()
    } catch { /* ignore */ }
  }, [])
  const [tabCollision, setTabCollision] = useState(false)
  const clientId = useMemo(() => Math.random().toString(36).slice(2), [])
  const userId = useAuthStore((state) => state.user?.id ?? "")

  // 块链接 hash：#blockId 直达定位。
  useEffect(() => {
    if (!page?.id) return
    const hash = window.location.hash.slice(1)
    if (!hash) return
    let tries = 0
    const timer = window.setInterval(() => {
      tries++
      const el = document.getElementById(`block-input-${hash}`) ?? document.querySelector(`[data-block-id="${hash}"]`)
      if (el || tries >= 25) {
        window.clearInterval(timer)
        if (el) {
          window.history.replaceState(null, "", window.location.pathname)
          window.dispatchEvent(new CustomEvent("motion:focus-block", { detail: { id: hash } }))
        }
      }
    }, 200)
    return () => window.clearInterval(timer)
  }, [page?.id])

  // 同一页面多 tab 打开提示：localStorage 心跳，30s 过期。
  useEffect(() => {
    if (!page?.id) return
    const key = `motion:tab:${page.id}`
    const beat = () => {
      try {
        localStorage.setItem(key, JSON.stringify({ client: clientId, ts: Date.now() }))
      } catch { /* ignore */ }
    }
    const check = () => {
      try {
        const raw = localStorage.getItem(key)
        if (!raw) {
          setTabCollision(false)
          return
        }
        const data = JSON.parse(raw) as { client?: string; ts?: number }
        setTabCollision(!!data.client && data.client !== clientId && Date.now() - (data.ts ?? 0) < 30000)
      } catch {
        setTabCollision(false)
      }
    }
    beat()
    check()
    const timer = window.setInterval(() => {
      beat()
      check()
    }, 10000)
    function onStorage(e: StorageEvent) {
      if (e.key === key) check()
    }
    window.addEventListener("storage", onStorage)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener("storage", onStorage)
    }
  }, [page?.id, clientId])
  const [comments, setComments] = useState<Comment[]>([])
  const [commentsLoading, setCommentsLoading] = useState(false)
  const [commentsPage, setCommentsPage] = useState(1)
  const [commentsHasMore, setCommentsHasMore] = useState(false)
  const [commentsTotal, setCommentsTotal] = useState(0)
  const [commentsLoadingMore, setCommentsLoadingMore] = useState(false)
  const [commentVersion, setCommentVersion] = useState(0)
  const [selection, setSelection] = useState<(CommentSelection & { x: number; y: number }) | null>(null)

  const titleRef = useRef<HTMLTextAreaElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const stateRef = useRef<Snapshot>({ pageId: "", title: "", icon: "", cover: "", blocks: [] })
  const lastSavedRef = useRef("")
  const dirtyRef = useRef(false)
  const savingRef = useRef(false)
  const resumeRef = useRef(false)
  const timerRef = useRef<number | null>(null)
  const loadIdRef = useRef<string | undefined>(pageId)
  const clientIdRef = useRef(getClientId())
  const pageRef = useRef<Page | null>(null)
  const userIdRef = useRef("")
  const baseBlocksRef = useRef<Block[]>([])
  const undoStackRef = useRef<Block[][]>([])
  const redoStackRef = useRef<Block[][]>([])
  const lastBlockChangeRef = useRef(0)
  const draftMergeRef = useRef(false)
  const blocksRevRef = useRef(0)
  const pendingRemoteRef = useRef<Block[] | null>(null)
  const pendingOpsRef = useRef<
    { order: string[]; upserts: Block[]; deletes: string[]; blocksRev: number }[]
  >([])
  const realtimeRef = useRef<RealtimeClient | null>(null)
  const lastFocusRef = useRef("")
  const openedBeforeRef = useRef(false)

  const summary = pages.find((item) => item.id === pageId)
  const favorite = summary?.favorite ?? page?.favorite ?? false
  const pageLocked = Boolean(page?.locked)
  const readOnly = page?.role === "viewer" || pageLocked
  const layoutContentIndex = layoutPage?.blocks.findIndex((block) => block.type === "content") ?? -1
  const layoutHeader = (layoutPage ? (layoutContentIndex >= 0 ? layoutPage.blocks.slice(0, layoutContentIndex) : layoutPage.blocks) : []).filter((block) => block.type !== "content")
  const layoutFooter = (layoutPage && layoutContentIndex >= 0 ? layoutPage.blocks.slice(layoutContentIndex + 1) : []).filter((block) => block.type !== "content")

  useEffect(() => {
    stateRef.current = { pageId: page?.id ?? "", title, icon, cover, blocks }
  }, [page?.id, title, icon, cover, blocks])

  useEffect(() => {
    pageRef.current = page
  }, [page])

  useEffect(() => {
    userIdRef.current = userId
  }, [userId])

  // Auto-grow title.
  useEffect(() => {
    const el = titleRef.current
    if (!el) return
    el.style.height = "auto"
    el.style.height = `${el.scrollHeight}px`
  }, [title, loading])

  useEffect(() => {
    if (!pageId || !page) return
    document.title = `${title.trim() || tr("Untitled")} · Motion`
    return () => {
      document.title = "Motion"
    }
  }, [title, page, pageId])

  function sameBlocks(a: Block[], b: Block[]) {
    return JSON.stringify(a) === JSON.stringify(b)
  }

  function applyRemoteBlocks(next: Block[], rev?: number) {
    if (stateRef.current.pageId !== pageId) return
    if (rev) blocksRevRef.current = rev
    if (sameBlocks(stateRef.current.blocks, next)) {
      baseBlocksRef.current = next
      lastSavedRef.current = signature({
        title: stateRef.current.title,
        icon: stateRef.current.icon,
        cover: stateRef.current.cover,
        blocks: next,
      })
      return
    }
    const active = document.activeElement as HTMLElement | null
    const editable = active?.closest("[data-block-input]") as HTMLElement | null
    let focusId = ""
    let focusOffset = 0
    if (editable?.id.startsWith("block-input-")) {
      focusId = editable.id.slice("block-input-".length)
      focusOffset =
        editable instanceof HTMLTextAreaElement ? editable.selectionStart : caretOffset(editable)
    }

    setBlocks(next)
    baseBlocksRef.current = next
    lastSavedRef.current = signature({
      title: stateRef.current.title,
      icon: stateRef.current.icon,
      cover: stateRef.current.cover,
      blocks: next,
    })
    dirtyRef.current = false
    pendingRemoteRef.current = null
    setSaveState("saved")

    if (focusId) {
      requestAnimationFrame(() => {
        const el = document.getElementById(`block-input-${focusId}`) as HTMLElement | null
        if (!el) return
        if (el.hasAttribute("data-lexical-input")) {
          focusBlockById(focusId, "end", focusOffset)
          return
        }
        el.focus()
        if (el instanceof HTMLTextAreaElement) {
          const offset = Math.min(focusOffset, el.value.length)
          el.setSelectionRange(offset, offset)
        } else {
          setCaret(el, focusOffset)
        }
      })
    }
  }

  function resetBlockHistory() {
    undoStackRef.current = []
    redoStackRef.current = []
    lastBlockChangeRef.current = 0
    setHistoryVersion((value) => value + 1)
  }

  function recordBlockChange(previous: Block[]) {
    if (readOnly) return
    const now = Date.now()
    const top = undoStackRef.current[undoStackRef.current.length - 1]
    if (now - lastBlockChangeRef.current > 450 && (!top || !sameBlocks(top, previous))) {
      undoStackRef.current.push(previous)
      if (undoStackRef.current.length > 60) undoStackRef.current.shift()
    }
    lastBlockChangeRef.current = now
    redoStackRef.current = []
    setHistoryVersion((value) => value + 1)
  }

  function applyBlockHistory(snapshot: Block[]) {
    setBlocks(snapshot)
    setSaveState("saving")
    scheduleSave()
  }

  function undoBlocks() {
    if (readOnly) return
    const previous = undoStackRef.current.pop()
    if (!previous) return
    redoStackRef.current.push(stateRef.current.blocks)
    lastBlockChangeRef.current = 0
    applyBlockHistory(previous)
    setHistoryVersion((value) => value + 1)
  }

  function redoBlocks() {
    if (readOnly) return
    const next = redoStackRef.current.pop()
    if (!next) return
    undoStackRef.current.push(stateRef.current.blocks)
    if (undoStackRef.current.length > 60) undoStackRef.current.shift()
    lastBlockChangeRef.current = 0
    applyBlockHistory(next)
    setHistoryVersion((value) => value + 1)
  }

  function saveDraftNow(notify = true) {
    if (!dirtyRef.current) return false
    const current = stateRef.current
    const meta = pageRef.current
    const uid = userIdRef.current
    if (!current.pageId || !meta || !uid) return false
    const role = meta.role
    if (role === "viewer" || meta.locked) return false
    const base = pageMeta(meta)
    const ok = writeDraft({
      version: 1,
      userId: uid,
      page: { ...base, title: current.title, icon: current.icon, cover: current.cover },
      blocks: current.blocks,
      baseBlocks: baseBlocksRef.current,
      savedAt: Date.now(),
    })
    if (notify) {
      setDraftFailed(!ok)
      if (ok) setLocalDraft(true)
    }
    return ok
  }

  function applyLoadedPage(loaded: Page, draft?: PageDraft) {
    const initialBlocks = loaded.blocks?.length ? loaded.blocks : [emptyBlock()]
    const base = draft?.baseBlocks?.length ? draft.baseBlocks : initialBlocks
    setPage(loaded)
    setBlocks(initialBlocks)
    baseBlocksRef.current = base
    blocksRevRef.current = loaded.blocksRev ?? draft?.page.blocksRev ?? 0
    setTitle(loaded.title)
    setIcon(loaded.icon)
    setCover(loaded.cover)
    lastSavedRef.current = draft
      ? ""
      : signature({
          title: loaded.title,
          icon: loaded.icon,
          cover: loaded.cover,
          blocks: initialBlocks,
        })
    dirtyRef.current = !!draft
    draftMergeRef.current = !!draft
    setLocalDraft(!!draft)
    setDraftFailed(false)
    setSaveState(draft ? (navigator.onLine ? "saving" : "saved") : "saved")
    patchSummary(loaded.id, {
      title: loaded.title,
      icon: loaded.icon,
      cover: loaded.cover,
      favorite: loaded.favorite,
    })
    setLoading(false)
    if (draft && navigator.onLine) {
      window.setTimeout(() => {
        if (dirtyRef.current) void saveNow()
      }, 500)
    }
  }

  // Load page, preferring an unsynced local draft over the server copy.
  useEffect(() => {
    if (!pageId) return
    let alive = true
    loadIdRef.current = pageId
    setLoading(true)
    setError(null)
    setPage(null)
    resetBlockHistory()

    const draft = readDraft(pageId)
    const usableDraft = draft && draft.userId === userId ? draft : null
    const cachedPage = usableDraft ? null : readCachedPage(pageId, userId)
    const cached = takeCreatedPage(pageId)
    const cleanup = () => {
      alive = false
      if (timerRef.current) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
      if (dirtyRef.current) {
        saveDraftNow(false)
        const snapshot = stateRef.current
        dirtyRef.current = false
        void persist(snapshot, true)
      }
    }
    if (!navigator.onLine && (usableDraft || cachedPage)) {
      applyLoadedPage(usableDraft ? pageFromDraft(usableDraft) : cachedPage!, usableDraft ?? undefined)
      return cleanup
    }
    const request = cached ? Promise.resolve(cached) : api.pages.get(pageId)
    request
      .then(async (loaded) => {
        if (!alive) return
        if (loaded.workspaceId !== useWorkspaceStore.getState().activeId) {
          await setActive(loaded.workspaceId).catch(() => undefined)
        }
        if (!alive) return
        applyLoadedPage(usableDraft ? pageFromDraft(usableDraft) : loaded, usableDraft ?? undefined)
        if (!usableDraft) writeCachedPage(userId, loaded, loaded.blocks ?? [])
      })
      .catch((err) => {
        if (!alive) return
        if (usableDraft || cachedPage) {
          applyLoadedPage(usableDraft ? pageFromDraft(usableDraft) : cachedPage!, usableDraft ?? undefined)
          return
        }
        setError(err instanceof Error ? err.message : tr("Could not load this page"))
        setLoading(false)
      })

    return cleanup
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageId, userId])

  // Persist an unsynced local draft shortly after each edit. localStorage is
  // synchronous so it also works when the tab is torn down.
  useEffect(() => {
    if (!page?.id || loading || readOnly || !dirtyRef.current || !userId) return
    const timer = window.setTimeout(() => saveDraftNow(), 600)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blocks, title, icon, cover, page?.id, loading, readOnly, userId])

  // Support deep links to a block: /page/<id>#block-<blockID>
  useEffect(() => {
    if (loading || !page || page.id !== pageId) return
    let timer: number | undefined
    let attempts = 0
    function scrollToHash() {
      const match = /^#(?:block-)?(.+)$/.exec(window.location.hash)
      if (!match) return
      const blockId = decodeURIComponent(match[1])
      if (!blockId) return
      if (timer) window.clearTimeout(timer)
      attempts = 0
      function tryScroll() {
        // The block may not be mounted yet (virtual list / lazy page load).
        window.dispatchEvent(new CustomEvent("motion:scroll-block", { detail: { id: blockId } }))
        timer = window.setTimeout(() => {
          const el = document.getElementById(`block-${blockId}`)
          if (el) {
            el.scrollIntoView({ block: "center", behavior: "auto" })
            return
          }
          attempts += 1
          if (attempts < 30) tryScroll()
        }, 160)
      }
      // Let the virtual list finish its first measurement pass before jumping.
      timer = window.setTimeout(tryScroll, 500)
    }
    scrollToHash()
    window.addEventListener("hashchange", scrollToHash)
    return () => {
      if (timer) window.clearTimeout(timer)
      window.removeEventListener("hashchange", scrollToHash)
    }
  }, [loading, page?.id, pageId])

  // Keep in sync with renames or metadata changes made elsewhere (sidebar, menus).
  useEffect(() => {
    function onMeta(event: Event) {
      const detail = (event as CustomEvent<{ id: string; patch: Partial<Page> }>).detail
      if (!detail || detail.id !== pageId) return
      const { patch } = detail
      if (patch.title !== undefined) {
        const editingTitle = document.activeElement?.getAttribute("data-editor-title") === "true"
        if (!editingTitle) setTitle(patch.title)
      }
      if (patch.icon !== undefined) setIcon(patch.icon)
      if (patch.cover !== undefined) setCover(patch.cover)
      if (patch.watermark !== undefined) setPage((current) => (current ? { ...current, watermark: patch.watermark } : current))
      if (patch.theme !== undefined) setPage((current) => (current ? { ...current, theme: patch.theme } : current))
      if (patch.width !== undefined) setPage((current) => (current ? { ...current, width: patch.width } : current))
      if (patch.layoutId !== undefined) setPage((current) => (current ? { ...current, layoutId: patch.layoutId } : current))
      if ((patch as { isLayout?: boolean }).isLayout !== undefined) setPage((current) => (current ? { ...current, isLayout: (patch as { isLayout?: boolean }).isLayout } : current))
    }
    function onOpenComments() {
      setCommentsOpen(true)
    }
    window.addEventListener("motion:open-comments", onOpenComments)
    window.addEventListener("motion:page-meta", onMeta)
    return () => {
      window.removeEventListener("motion:open-comments", onOpenComments)
      window.removeEventListener("motion:page-meta", onMeta)
    }
  }, [pageId])

  useEffect(() => {
    function onReplaceBlocks(event: Event) {
      const detail = (event as CustomEvent<{ id?: string; blocks?: Block[]; blocksRev?: number }>).detail
      if (!detail?.id || detail.id !== pageId || !detail.blocks) return
      baseBlocksRef.current = detail.blocks
      if (detail.blocksRev) blocksRevRef.current = detail.blocksRev
      applyRemoteBlocks(detail.blocks, detail.blocksRev)
    }
    window.addEventListener("motion:page-blocks", onReplaceBlocks)
    return () => window.removeEventListener("motion:page-blocks", onReplaceBlocks)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageId])

  // Paint persistent highlights for commented ranges using the CSS Custom
  // Highlight API. This keeps the anchor visible after the selection loses
  // focus, without mutating the editable DOM.
  useEffect(() => {
    const registry = (CSS as unknown as {
      highlights?: { set: (name: string, value: unknown) => void; delete: (name: string) => void }
    })?.highlights
    const HighlightCtor = (globalThis as unknown as {
      Highlight?: new (...ranges: Range[]) => unknown
    }).Highlight
    if (!registry || !HighlightCtor) return
    const ranges: Range[] = []
    for (const comment of comments) {
      if (comment.parentId || !comment.quote) continue
      const el = document.getElementById(`block-input-${comment.blockId}`)
      if (!el || el instanceof HTMLTextAreaElement || !el.isContentEditable) continue
      const text = el.textContent ?? ""
      let start = comment.startOffset
      let end = comment.endOffset
      if (start < 0 || end > text.length || text.slice(start, end) !== comment.quote) {
        const found = text.indexOf(comment.quote)
        if (found === -1) continue
        start = found
        end = found + comment.quote.length
      }
      const range = rangeFromOffsets(el, start, end)
      if (range) ranges.push(range)
    }
    if (ranges.length > 0) {
      registry.set("motion-comment", new HighlightCtor(...ranges))
    } else {
      registry.delete("motion-comment")
    }
    return () => registry.delete("motion-comment")
  }, [comments, blocks])

  useEffect(() => {
    if (!pageId || !page) return
    let alive = true
    setCommentsLoading(true)
    api.pages
      .comments(pageId, 1, 50)
      .then((result) => {
        if (!alive) return
        setComments(result.items)
        setCommentsPage(result.page)
        setCommentsHasMore(result.hasMore)
        setCommentsTotal(result.total)
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setCommentsLoading(false)
      })
    return () => {
      alive = false
    }
  }, [pageId, page?.id, commentVersion])

  useEffect(() => {
    if (!page || loading || composerOpen || readOnly) return
    function readSelection() {
      const native = window.getSelection()
      if (!native || native.isCollapsed || native.rangeCount === 0) {
        setSelection(null)
        return
      }
      const quote = native.toString().trim()
      if (!quote || quote.length > 500) {
        setSelection(null)
        return
      }
      const range = native.getRangeAt(0)
      const startNode = range.startContainer
      const endNode = range.endContainer
      const startElement = (startNode.nodeType === Node.ELEMENT_NODE
        ? startNode
        : startNode.parentElement) as HTMLElement | null
      const endElement = (endNode.nodeType === Node.ELEMENT_NODE
        ? endNode
        : endNode.parentElement) as HTMLElement | null
      const startBlock = startElement?.closest("[data-block-input]") as HTMLElement | null
      const endBlock = endElement?.closest("[data-block-input]") as HTMLElement | null
      if (!startBlock || startBlock !== endBlock || startBlock instanceof HTMLTextAreaElement) {
        setSelection(null)
        return
      }
      if (!startBlock.id.startsWith("block-input-")) {
        setSelection(null)
        return
      }
      const before = range.cloneRange()
      before.selectNodeContents(startBlock)
      before.setEnd(range.startContainer, range.startOffset)
      const startOffset = before.toString().length
      const endOffset = startOffset + range.toString().length
      const rect = range.getBoundingClientRect()
      setSelection({
        blockId: startBlock.id.slice("block-input-".length),
        quote,
        startOffset,
        endOffset,
        x: rect.left + rect.width / 2,
        y: rect.bottom,
      })
    }
    function clearOnScroll() {
      setSelection(null)
    }
    document.addEventListener("mouseup", readSelection)
    document.addEventListener("keyup", readSelection)
    window.addEventListener("scroll", clearOnScroll, true)
    return () => {
      document.removeEventListener("mouseup", readSelection)
      document.removeEventListener("keyup", readSelection)
      window.removeEventListener("scroll", clearOnScroll, true)
    }
  }, [page?.id, loading, composerOpen])

  // Live collaboration: presence, remote edits and remote metadata.
  useEffect(() => {
    if (!pageId || !page || page.id !== pageId) return
    const client = new RealtimeClient(pageId, {
      onStatus: setLiveStatus,
      onOpen: () => {
        if (!openedBeforeRef.current) {
          openedBeforeRef.current = true
          return
        }
        void api.pages
          .get(pageId)
          .then((fresh) => {
            if (stateRef.current.pageId !== pageId) return
            useWorkspaceStore.getState().patchSummary(fresh.id, {
              title: fresh.title,
              icon: fresh.icon,
              cover: fresh.cover,
              favorite: fresh.favorite,
            })
            blocksRevRef.current = fresh.blocksRev ?? blocksRevRef.current
            if (dirtyRef.current || savingRef.current) {
              pendingRemoteRef.current = fresh.blocks
              baseBlocksRef.current = fresh.blocks
              return
            }
            baseBlocksRef.current = fresh.blocks
            applyRemoteBlocks(fresh.blocks, fresh.blocksRev)
            if (document.activeElement?.getAttribute("data-editor-title") !== "true") {
              setTitle(fresh.title)
            }
            setIcon(fresh.icon)
            setCover(fresh.cover)
            setPage(fresh)
          })
          .catch(() => undefined)
      },
      onEvent: (event) => {
        if (event.type === "presence") {
          setCollaborators((event.users as RealtimePresence[]) ?? [])
          return
        }
        if (event.clientId === clientIdRef.current) return
        if (event.type === "ops") {
          const rev = Number(event.blocksRev ?? 0)
          const op = {
            order: (event.order as string[]) ?? [],
            upserts: (event.upserts as Block[]) ?? [],
            deletes: (event.deletes as string[]) ?? [],
            blocksRev: rev,
          }
          if (dirtyRef.current || savingRef.current) {
            pendingOpsRef.current.push(op)
            return
          }
          if (rev && blocksRevRef.current && rev !== blocksRevRef.current + 1) {
            void refreshFromServer()
            return
          }
          const next = applyBlockSync(
            stateRef.current.blocks,
            op.order,
            op.upserts,
            op.deletes,
          )
          applyRemoteBlocks(next, rev || blocksRevRef.current + 1)
          return
        }
        if (event.type === "blocks") {
          const remote = (event.blocks as Block[]) ?? []
          const rev = Number(event.blocksRev ?? 0)
          baseBlocksRef.current = remote
          if (rev) blocksRevRef.current = rev
          if (dirtyRef.current || savingRef.current) {
            pendingRemoteRef.current = remote
          } else {
            applyRemoteBlocks(remote, rev)
          }
          return
        }
        if (event.type === "meta") {
          const patch = (event.page ?? {}) as Partial<Page>
          if (patch.archived) {
            toast(tr("This page was moved to Trash"))
            navigate("/")
            return
          }
          if (patch.locked !== undefined) {
            setPage((current) => current ? { ...current, locked: patch.locked, lockedByName: (patch as { lockedByName?: string }).lockedByName ?? current.lockedByName } : current)
            if (patch.locked) dirtyRef.current = false
          }
          if (patch.title !== undefined && document.activeElement?.getAttribute("data-editor-title") !== "true") {
            setTitle(patch.title)
          }
          if (patch.icon !== undefined) setIcon(patch.icon)
              if (patch.cover !== undefined) setCover(patch.cover)
          if (patch.watermark !== undefined) setPage((current) => (current ? { ...current, watermark: patch.watermark } : current))
          if (patch.theme !== undefined) setPage((current) => (current ? { ...current, theme: patch.theme } : current))
          if ((patch as { layoutId?: string }).layoutId !== undefined) setPage((current) => (current ? { ...current, layoutId: (patch as { layoutId?: string }).layoutId } : current))
          if (patch.favorite !== undefined) {
            setPage((current) => (current ? { ...current, favorite: patch.favorite! } : current))
          }
          useWorkspaceStore.getState().patchSummary(pageId, {
            ...(patch.title !== undefined ? { title: patch.title } : {}),
            ...(patch.icon !== undefined ? { icon: patch.icon } : {}),
            ...(patch.cover !== undefined ? { cover: patch.cover } : {}),
            ...(patch.theme !== undefined ? { theme: patch.theme } : {}),
            ...(patch.favorite !== undefined ? { favorite: patch.favorite } : {}),
          })
          if (!dirtyRef.current) {
            lastSavedRef.current = signature({
              title: patch.title ?? stateRef.current.title,
              icon: patch.icon ?? stateRef.current.icon,
              cover: patch.cover ?? stateRef.current.cover,
              blocks: baseBlocksRef.current,
            })
          }
          return
        }
        if (event.type === "deleted") {
          toast(tr("This page was permanently deleted"))
          navigate("/")
          return
        }
        if (event.type === "layout") {
          setLayoutVersion((value) => value + 1)
          return
        }
        if (event.type === "comments") {
          setCommentVersion((value) => value + 1)
          return
        }
        if (event.type === "tree") {
          if (event.workspaceId === useWorkspaceStore.getState().activeId) {
            void refreshPages()
          }
        }
      },
    })
    client.connect()
    realtimeRef.current = client
    return () => {
      client.close()
      realtimeRef.current = null
      setCollaborators([])
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageId, page?.id])

  useEffect(() => {
    async function onOnline() {
      setOnline(true)
      if (dirtyRef.current) await saveNow()
      if (userIdRef.current) {
        void flushOfflineDrafts(userIdRef.current).then((result) => {
          if (result.synced > 0) void refreshPages()
        })
      }
    }
    function onOffline() {
      setOnline(false)
    }
    window.addEventListener("online", onOnline)
    window.addEventListener("offline", onOffline)
    return () => {
      window.removeEventListener("online", onOnline)
      window.removeEventListener("offline", onOffline)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (readOnly) return
    function onUndoKey(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return
      const key = event.key.toLowerCase()
      if (key !== "z" && key !== "y") return
      const target = event.target as HTMLElement | null
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return
      if (document.querySelector('[role="dialog"]')) return
      event.preventDefault()
      if (key === "y" || event.shiftKey) redoBlocks()
      else undoBlocks()
    }
    window.addEventListener("keydown", onUndoKey)
    return () => window.removeEventListener("keydown", onUndoKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnly, page?.id])

  useEffect(() => {
    function onBeforeUnload(event: BeforeUnloadEvent) {
      if (!dirtyRef.current) return
      saveDraftNow(false)
      event.preventDefault()
      event.returnValue = ""
    }
    function onPageHide() {
      if (!dirtyRef.current) return
      saveDraftNow(false)
      const snapshot = stateRef.current
      if (!snapshot.pageId) return
      const init: RequestInit = { keepalive: true }
      // Best-effort last write while the tab is being torn down. The next load
      // still reconciles with the server, so a lost race is recoverable.
      void api.pages.update(
        snapshot.pageId,
        { title: snapshot.title, icon: snapshot.icon, cover: snapshot.cover },
        init,
      ).catch(() => undefined)
      void api.pages.saveBlocks(
        snapshot.pageId,
        snapshot.blocks,
        baseBlocksRef.current,
        init,
      ).catch(() => undefined)
    }
    window.addEventListener("beforeunload", onBeforeUnload)
    window.addEventListener("pagehide", onPageHide)
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload)
      window.removeEventListener("pagehide", onPageHide)
      // SPA navigation unmounts the editor without firing pagehide.
      onPageHide()
    }
  }, [])

  async function refreshFromServer() {
    if (!pageId) return
    try {
      const fresh = await api.pages.get(pageId)
      blocksRevRef.current = fresh.blocksRev ?? 0
      baseBlocksRef.current = fresh.blocks
      if (dirtyRef.current || savingRef.current) {
        pendingRemoteRef.current = fresh.blocks
        return
      }
      applyRemoteBlocks(fresh.blocks, fresh.blocksRev)
    } catch {
      // The next autosave or reconnect will retry.
    }
  }

  function drainPendingOps(blocks: Block[], rev: number) {
    let next = blocks
    for (const op of pendingOpsRef.current) next = applyBlockSync(next, op.order, op.upserts, op.deletes)
    pendingOpsRef.current = []
    return { blocks: next, rev: Math.max(rev, blocksRevRef.current) }
  }

  async function persist(snapshot: Snapshot, silent = false) {
    if (!snapshot.pageId) return
    if (savingRef.current) {
      resumeRef.current = true
      return
    }
    const sig = signature(snapshot)
    if (sig === lastSavedRef.current) {
      dirtyRef.current = false
      clearDraft(snapshot.pageId)
      if (stateRef.current.pageId === snapshot.pageId) {
        setLocalDraft(false)
        setDraftFailed(false)
      }
      if (!silent) setSaveState("saved")
      return
    }
    savingRef.current = true
    dirtyRef.current = false
    if (!silent) setSaveState("saving")
    try {
      let merged = snapshot.blocks
      let rev = blocksRevRef.current
      if (draftMergeRef.current) {
        // A restored offline draft may be based on a revision that advanced
        // while this device was away. Merge it with the server snapshot first
        // instead of sending stale ops and provoking a 409.
        const [, saved] = await Promise.all([
          api.pages.update(snapshot.pageId, {
            title: snapshot.title,
            icon: snapshot.icon,
            cover: snapshot.cover,
          }),
          api.pages.saveBlocks(
            snapshot.pageId,
            snapshot.blocks,
            baseBlocksRef.current,
          ),
        ])
        merged = saved.blocks
        rev = saved.blocksRev ?? rev
      } else {
        try {
          const [, saved] = await Promise.all([
            api.pages.update(snapshot.pageId, {
              title: snapshot.title,
              icon: snapshot.icon,
              cover: snapshot.cover,
            }),
            api.pages.applyOps(snapshot.pageId, {
              baseRev: blocksRevRef.current,
              ...diffBlocks(baseBlocksRef.current, snapshot.blocks),
            }),
          ])
          rev = saved.blocksRev
          merged = applyBlockSync(snapshot.blocks, saved.order, saved.upserts, saved.deletes)
          const known = new Set([...snapshot.blocks.map((block) => block.id), ...saved.upserts.map((block) => block.id)])
          if (saved.order.some((id) => !known.has(id))) {
            const fresh = await api.pages.get(snapshot.pageId)
            merged = fresh.blocks
            rev = fresh.blocksRev ?? rev
          }
        } catch (error) {
          if (!(error instanceof ApiError) || error.status !== 409) throw error
          // A collaborator saved first. Fall back to the three-way merge endpoint.
          const saved = await api.pages.saveBlocks(
            snapshot.pageId,
            snapshot.blocks,
            baseBlocksRef.current,
          )
          merged = saved.blocks
          rev = saved.blocksRev ?? rev
        }
      }
      if (stateRef.current.pageId === snapshot.pageId) {
        const drained = drainPendingOps(merged, rev)
        merged = drained.blocks
        rev = drained.rev
        blocksRevRef.current = rev
        baseBlocksRef.current = merged
        draftMergeRef.current = false
        lastSavedRef.current = signature({
          title: snapshot.title,
          icon: snapshot.icon,
          cover: snapshot.cover,
          blocks: merged,
        })
        if (dirtyRef.current) {
          pendingRemoteRef.current = merged
        } else if (!silent) {
          applyRemoteBlocks(merged, rev)
        }
        if (!silent) setSaveState(dirtyRef.current ? "saving" : "saved")
      }
      useWorkspaceStore.getState().patchSummary(snapshot.pageId, {
        title: snapshot.title,
        icon: snapshot.icon,
        cover: snapshot.cover,
      })
      // Let reference/synced blocks (also in other tabs) refresh their preview.
      broadcastPageSaved(snapshot.pageId)
      if (!dirtyRef.current) {
        clearDraft(snapshot.pageId)
        const meta = pageRef.current
        if (meta?.id === snapshot.pageId) {
          const mergedPage = { ...meta, title: snapshot.title, icon: snapshot.icon, cover: snapshot.cover, blocks: merged }
          writeCachedPage(userIdRef.current, mergedPage, merged)
        }
        if (stateRef.current.pageId === snapshot.pageId) {
          setLocalDraft(false)
          setDraftFailed(false)
        }
      }
    } catch (err) {
      dirtyRef.current = true
      if (stateRef.current.pageId === snapshot.pageId) {
        const stored = saveDraftNow(false)
        setDraftFailed(!stored)
        if (stored) setLocalDraft(true)
        if (!silent) setSaveState(navigator.onLine || !stored ? "error" : "saved")
      }
    } finally {
      savingRef.current = false
      if (resumeRef.current) {
        resumeRef.current = false
        const latest = stateRef.current
        if (latest.pageId === snapshot.pageId && dirtyRef.current) {
          void persist(latest)
        }
      }
    }
  }

  async function saveNow() {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    if (!dirtyRef.current) {
      if (stateRef.current.pageId === pageId) setSaveState("saved")
      return
    }
    await persist(stateRef.current)
  }

  useEffect(() => {
    function onFlush(event: Event) {
      const detail = (event as CustomEvent<{ id?: string; done?: () => void }>).detail
      if (detail?.id && detail.id !== pageId) return
      void saveNow().finally(() => detail?.done?.())
    }
    function onRefresh(event: Event) {
      const detail = (event as CustomEvent<{ id?: string }>).detail
      if (detail?.id && detail.id !== pageId) return
      if (!dirtyRef.current) void refreshFromServer()
    }
    window.addEventListener("motion:flush-page", onFlush)
    window.addEventListener("motion:refresh-page", onRefresh)
    return () => {
      window.removeEventListener("motion:flush-page", onFlush)
      window.removeEventListener("motion:refresh-page", onRefresh)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageId])

  useEffect(() => {
    if (!page?.layoutId) {
      setLayoutPage(null)
      return
    }
    let alive = true
    api.pages.get(page.layoutId)
      .then((value) => { if (alive) setLayoutPage(value) })
      .catch(() => { if (alive) setLayoutPage(null) })
    return () => { alive = false }
  }, [page?.layoutId, layoutVersion])

  useEffect(() => {
    if (!page) return
    let alive = true
    api.workspaces.members(page.workspaceId)
      .then((value) => { if (alive) setMembers(value) })
      .catch(() => { if (alive) setMembers([]) })
    return () => { alive = false }
  }, [page?.workspaceId])

  function insertMarkdown(text: string, filename = "") {
    if (readOnly || !page) return
    const imported = parseMarkdownToBlocks(text)
    if (imported.length === 0) {
      toast.error(tr("No blocks found in this file"))
      return
    }
    setBlocks((previous) => previous.length === 1 && previous[0].text === "" ? imported : [...previous, ...imported])
    scheduleSave()
    toast.success(filename
      ? tr("Imported {n} block(s) from {name}", { n: imported.length, name: filename })
      : tr("Pasted {n} block(s)", { n: imported.length }))
  }


  function insertBlocks(blocks: Block[], filename = "") {
    if (readOnly || !page) return
    if (blocks.length === 0) {
      toast.error(tr("No blocks found in this file"))
      return
    }
    setBlocks((previous) => previous.length === 1 && previous[0].text === "" ? blocks : [...previous, ...blocks])
    scheduleSave()
    toast.success(tr("Imported {n} block(s) from {name}", { n: blocks.length, name: filename || tr("file") }))
  }

  useEffect(() => {
    function onMarkdownPaste(event: ClipboardEvent) {
      if (readOnly || !page) return
      const target = event.target as HTMLElement | null
      if (!target?.closest("[data-lexical-input]")) return
      const text = event.clipboardData?.getData("text/plain") ?? ""
      if (!text || !hasMarkdownSyntax(text)) return
      event.preventDefault()
      event.stopPropagation()
      insertMarkdown(text)
    }
    document.addEventListener("paste", onMarkdownPaste, true)
    return () => document.removeEventListener("paste", onMarkdownPaste, true)
    // scheduleSave intentionally uses the current page closure.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnly, page?.id])

  useEffect(() => {
    function onImport(event: Event) {
      if (readOnly || !page) return
      const detail = (event as CustomEvent<{ pageId?: string; text?: string; filename?: string }>).detail
      if (!detail?.text || (detail.pageId && detail.pageId !== pageId)) return
      insertMarkdown(detail.text, detail.filename || tr("file"))
    }
    function onPasteMarkdown(event: Event) {
      const detail = (event as CustomEvent<{ pageId?: string; text?: string }>).detail
      if (!detail?.text || (detail.pageId && detail.pageId !== pageId)) return
      insertMarkdown(detail.text)
    }
    function onImportBlocks(event: Event) {
      if (readOnly || !page) return
      const detail = (event as CustomEvent<{ pageId?: string; blocks?: Block[]; filename?: string }>).detail
      if (!detail?.blocks || (detail.pageId && detail.pageId !== pageId)) return
      insertBlocks(detail.blocks, detail.filename || tr("file"))
    }
    window.addEventListener("motion:import-markdown", onImport)
    window.addEventListener("motion:import-blocks", onImportBlocks)
    window.addEventListener("motion:paste-markdown", onPasteMarkdown)
    return () => {
      window.removeEventListener("motion:import-markdown", onImport)
      window.removeEventListener("motion:import-blocks", onImportBlocks)
      window.removeEventListener("motion:paste-markdown", onPasteMarkdown)
    }
    // scheduleSave intentionally uses the current page closure.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnly, page?.id])

  useEffect(() => {
    function onPageLock(event: Event) {
      const detail = (event as CustomEvent<{ id: string; locked: boolean; lockedByName?: string }>).detail
      if (!detail || detail.id !== pageId) return
      setPage((current) => current ? { ...current, locked: detail.locked, lockedByName: detail.lockedByName ?? "" } : current)
      if (detail.locked) {
        dirtyRef.current = false
        toast(tr("This page is locked. Editing is paused."))
      }
    }
    window.addEventListener("motion:page-lock", onPageLock)
    return () => window.removeEventListener("motion:page-lock", onPageLock)
  }, [pageId])

  async function unlockPage() {
    if (!page) return
    try {
      await api.pages.unlock(page.id)
      setPage(await api.pages.get(page.id))
      toast.success(tr("Page unlocked"))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : tr("Could not unlock page"))
    }
  }

  async function uploadAttachments(files: FileList | File[]) {
    if (readOnly || !page) return
    const list = Array.from(files).filter((file) => file.size > 0).slice(0, 10)
    if (list.length === 0) return
    const created: Block[] = []
    for (const file of list) {
      try {
        const uploaded = await api.files.upload(file, page.workspaceId)
        if (uploaded.contentType.startsWith("image/")) {
          created.push({ id: uid(), type: "image", text: "", url: uploaded.url, caption: uploaded.name })
        } else {
          created.push({
            id: uid(),
            type: "file",
            text: uploaded.name,
            url: uploaded.url,
            caption: `${Math.max(1, Math.round(uploaded.size / 1024))} KB`,
          })
        }
      } catch (error) {
        toast.error(error instanceof Error ? error.message : tr("Could not upload file"))
      }
    }
    if (created.length === 0) return
    setBlocks((previous) => [...previous, ...created])
    scheduleSave()
    toast.success(tr("{n} attachment(s) uploaded", { n: created.length }))
  }

  useEffect(() => {
    function onPaste(event: ClipboardEvent) {
      if (readOnly) return
      const target = event.target as HTMLElement | null
      if (target?.closest("textarea, input") && !target.closest("[data-lexical-input]")) return
      const files = Array.from(event.clipboardData?.files ?? []).filter((file) => file.type.startsWith("image/"))
      if (files.length === 0) return
      event.preventDefault()
      void uploadAttachments(files)
    }
    document.addEventListener("paste", onPaste)
    return () => document.removeEventListener("paste", onPaste)
    // uploadAttachments intentionally follows the current page state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnly, page?.id])

  function scheduleSave() {
    if (readOnly) return
    dirtyRef.current = true
    if (page) setSaveState("saving")
    if (timerRef.current) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null
      void saveNow()
    }, 600)
  }

  function onTitleChange(value: string) {
    if (readOnly) return
    const singleLine = value.replace(/\n/g, " ")
    setTitle(singleLine)
    scheduleSave()
  }

  function onIconChange(value: string) {
    setIcon(value)
    if (page) patchSummary(page.id, { icon: value })
    scheduleSave()
  }

  function onCoverChange(value: string) {
    setCover(value)
    if (page) patchSummary(page.id, { cover: value })
    scheduleSave()
  }

  async function onToggleFavorite() {
    if (!page) return
    try {
      const next = await toggleFavorite(page.id)
      toast.success(next ? tr("Added to Favorites") : tr("Removed from Favorites"))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : tr("Could not update Favorites"))
    }
  }

  async function restorePage() {
    if (!page) return
    try {
      await api.pages.update(page.id, { archived: false })
      setPage({ ...page, archived: false })
      await refreshPages()
      toast.success(tr("Page restored"))
    } catch (err) {
      toast.error(err instanceof Error ? err.message : tr("Could not restore page"))
    }
  }

  const collaboratorsForDisplay = collaborators.filter(
    (person) => person.clientId !== clientIdRef.current,
  )
  const remoteFocus: Record<string, RealtimePresence[]> = {}
  for (const person of collaboratorsForDisplay) {
    if (!person.blockId) continue
    ;(remoteFocus[person.blockId] ??= []).push(person)
  }

  function openBlockComment(blockId: string) {
    setSelection({ blockId, quote: "", startOffset: 0, endOffset: 0, x: 0, y: 0 })
    setComposerOpen(true)
  }

  function applyRestoredPage(restored: Page) {
    setPage(restored)
    setTitle(restored.title)
    setIcon(restored.icon)
    setCover(restored.cover)
    setBlocks(restored.blocks)
    baseBlocksRef.current = restored.blocks
    blocksRevRef.current = restored.blocksRev ?? blocksRevRef.current + 1
    dirtyRef.current = false
    lastSavedRef.current = signature({
      title: restored.title,
      icon: restored.icon,
      cover: restored.cover,
      blocks: restored.blocks,
    })
    setSaveState("saved")
    useWorkspaceStore.getState().patchSummary(restored.id, {
      title: restored.title,
      icon: restored.icon,
      cover: restored.cover,
    })
  }

  async function undoAIRevision(revisionId: string) {
    if (!page) return
    const restored = await api.pages.restoreRevision(page.id, revisionId)
    applyRestoredPage(restored)
  }

  function addParagraph() {
    if (readOnly) return
    const last = blocks[blocks.length - 1]
    if (last && last.type === "paragraph" && last.text === "") {
      focusBlockById(last.id, "end")
      return
    }
    const block = emptyBlock()
    setBlocks([...blocks, block])
    scheduleSave()
    requestAnimationFrame(() => focusBlockById(block.id, "start"))
  }

  function announceFocus(blockId: string) {
    if (lastFocusRef.current === blockId) return
    lastFocusRef.current = blockId
    realtimeRef.current?.focus(blockId)
  }

  async function loadMoreComments() {
    if (!page || commentsLoadingMore || !commentsHasMore) return
    setCommentsLoadingMore(true)
    try {
      const result = await api.pages.comments(page.id, commentsPage + 1, 50)
      setComments((current) => [...current, ...result.items])
      setCommentsPage(result.page)
      setCommentsHasMore(result.hasMore)
      setCommentsTotal(result.total)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : tr("Could not load comments"))
    } finally {
      setCommentsLoadingMore(false)
    }
  }

  const commentCounts: Record<string, number> = {}
  const blockComments: Record<string, Comment[]> = {}
  let unresolvedComments = 0
  for (const comment of comments) {
    if (comment.parentId || comment.resolved) continue
    unresolvedComments += 1
    commentCounts[comment.blockId] = (commentCounts[comment.blockId] ?? 0) + 1
    ;(blockComments[comment.blockId] ??= []).push(comment)
  }

  const navigableBlocks = blocks
    .filter((block) => block.type !== "heading1" && block.type !== "heading2" && block.type !== "heading3" && block.type !== "toggleHeading1" && block.type !== "toggleHeading2" && block.type !== "toggleHeading3")
    .filter((block) => block.text.trim() !== "" || block.type !== "paragraph")
    .slice(0, 80)

  function scrollToBlock(id: string) {
    window.dispatchEvent(new CustomEvent("motion:scroll-block", { detail: { id } }))
    window.location.hash = `block-${id}`
    window.setTimeout(() => {
      document.getElementById(`block-${id}`)?.scrollIntoView({ block: "center", behavior: "smooth" })
    }, 120)
  }

  // Cmd/Ctrl+F opens in-page find & replace instead of the browser's.
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === "f") {
        event.preventDefault()
        setFindOpen(true)
      } else if (event.key === "Escape" && findOpen) {
        setFindOpen(false)
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [findOpen])

  function applyBlocks(next: Block[]) {
    recordBlockChange(stateRef.current.blocks)
    setBlocks(next)
    if (!readOnly) scheduleSave()
  }

  if (!pageId) return null

  if (loading || (page && page.id !== pageId)) {
    return (
      <div className="flex h-full flex-col">
      <header className="flex h-11 shrink-0 items-center gap-1 bg-background/60 px-3 backdrop-blur-sm">
          <SidebarToggle />
          <Skeleton className="ml-1 h-4 w-40" />
        </header>
        <div className="mx-auto w-full max-w-3xl px-6 pt-16 sm:px-10">
          <Skeleton className="size-14 rounded-xl" />
          <Skeleton className="mt-5 h-10 w-2/3" />
          <div className="mt-10 space-y-3">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-11/12" />
            <Skeleton className="h-4 w-4/5" />
          </div>
        </div>
      </div>
    )
  }

  if (error || !page) {
    return (
      <div className="flex h-full flex-col">
      <header className="flex h-11 shrink-0 items-center gap-1 bg-background/60 px-3 backdrop-blur-sm">
          <SidebarToggle />
        </header>
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 text-center">
          <div className="flex size-12 items-center justify-center rounded-2xl bg-muted">
            <FileQuestion className="size-5 text-muted-foreground" />
          </div>
          <h1 className="text-lg font-semibold">{tr("We couldn’t open this page")}</h1>
          <p className="max-w-sm text-sm text-muted-foreground">
            {error ?? "It may have been deleted, or you may not have access."}
          </p>
          <div className="mt-2 flex gap-2">
            <Button variant="outline" onClick={() => navigate("/")}>{tr("Back home")}</Button>
            <Button onClick={() => window.location.reload()}>{tr("Try again")}</Button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="relative flex h-full flex-col" style={pageThemeStyle(page.theme ?? summary?.theme)}>
      {page?.watermark && (
        <div className="pointer-events-none absolute inset-0 z-0 overflow-hidden" aria-hidden>
          <div className="flex h-full w-full -rotate-12 flex-wrap content-center justify-center gap-x-16 gap-y-12 opacity-[0.045] select-none">
            {Array.from({ length: 24 }).map((_, index) => (
              <span key={index} className="text-2xl font-semibold tracking-[0.3em] text-foreground">{tr("Motion")}</span>
            ))}
          </div>
        </div>
      )}
      <header className="flex h-11 shrink-0 items-center gap-1 bg-background/60 px-3 backdrop-blur-sm">
        <SidebarToggle />
        <Breadcrumbs page={page} title={title} icon={icon} />
        <PageStats blocks={blocks} />
        {(outline.length > 0 || navigableBlocks.length > 0) && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                title={tr("Outline")}
                className="hidden shrink-0 rounded-md p-1.5 text-muted-foreground transition hover:bg-accent hover:text-foreground md:block"
              >
                <ListTree className="size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-72">
              {outline.length > 0 && <>
                <DropdownMenuLabel>{tr("Headings")}</DropdownMenuLabel>
                {outline.map((h) => (
                  <DropdownMenuItem key={h.id} onSelect={() => scrollToBlock(h.id)} className={h.level === 1 ? "font-medium" : ""}>
                    <span className="truncate" style={{ paddingLeft: (h.level - 1) * 12 }}>{h.text || tr("Untitled")}</span>
                  </DropdownMenuItem>
                ))}
              </>}
              {navigableBlocks.length > 0 && <>
                {outline.length > 0 && <DropdownMenuSeparator />}
                <DropdownMenuLabel>{tr("Blocks")}</DropdownMenuLabel>
                {navigableBlocks.map((block) => (
                  <DropdownMenuItem key={block.id} onSelect={() => scrollToBlock(block.id)} className="gap-2">
                    <span className="shrink-0 rounded bg-muted px-1 py-0.5 text-[9px] text-muted-foreground">{tr(BLOCK_LABELS[block.type])}</span>
                    <span className="truncate">{block.text.trim().split("\n")[0].slice(0, 60) || tr(BLOCK_LABELS[block.type])}</span>
                  </DropdownMenuItem>
                ))}
              </>}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {readOnly && (
          <span className="ml-1 rounded-full bg-muted/60 px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
            {tr("View only")}
          </span>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          {collaboratorsForDisplay.length > 0 && (
            <div className="mr-1 flex items-center -space-x-1.5">
              {collaboratorsForDisplay.slice(0, 5).map((person) => (
                <Tooltip key={person.clientId}>
                  <TooltipTrigger asChild>
                    <span
                      aria-label={tr("{name} is here", { name: person.name })}
                      className="flex size-6 items-center justify-center rounded-full border-2 border-background text-[9px] font-semibold text-white shadow-sm"
                      style={{ backgroundColor: person.color }}
                    >
                      {initials(person.name)}
                    </span>
                  </TooltipTrigger>
                  <TooltipContent>{tr("{name} is here", { name: person.name })}</TooltipContent>
                </Tooltip>
              ))}
              {collaboratorsForDisplay.length > 5 && (
                <span className="flex size-6 items-center justify-center rounded-full border-2 border-background bg-muted text-[9px] text-muted-foreground">
                  +{collaboratorsForDisplay.length - 5}
                </span>
              )}
            </div>
          )}
          <span
            className={cn(
              "hidden items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] sm:flex",
              liveStatus === "connected"
                ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "bg-amber-500/15 text-amber-800 dark:text-amber-200",
            )}
            title={liveStatus === "connected" ? "Live collaboration connected" : "Reconnecting…"}
          >
            <span className={cn("size-1.5 rounded-full", liveStatus === "connected" ? "bg-emerald-500" : "bg-amber-500")} />
            {liveStatus === "connected" ? tr("Live") : tr("Reconnecting")}
          </span>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => setZenMode(!zenMode)}
                aria-label={tr("Focus mode")}
                title={tr("Focus mode")}
                data-catch-event="editor_focus_mode"
                className={cn("text-muted-foreground", zenMode && "bg-brand-soft text-brand")}
              >
                <Fullscreen className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{tr("Focus mode")}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => toggleReadAloud()}
                aria-label={reading ? tr("Stop reading") : tr("Read aloud")}
                title={reading ? tr("Stop reading") : tr("Read aloud")}
                data-catch-event={reading ? "editor_read_stop" : "editor_read_aloud"}
                className={cn("text-muted-foreground", reading && "bg-brand-soft text-brand")}
              >
                {reading ? <Square className="size-4" /> : <Volume2 className="size-4" />}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{reading ? tr("Stop reading") : tr("Read aloud")}</TooltipContent>
          </Tooltip>
          {!readOnly && <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => {
                  setAiOpen((value) => !value)
                  setCommentsOpen(false)
                }}
                aria-label={tr("Ask Motion AI")}
                data-catch-event="editor_ai_toggle"
                className={cn("text-muted-foreground", aiOpen && "bg-brand-soft text-brand")}
              >
                <Sparkles className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{tr("Ask Motion AI · BYOK")}</TooltipContent>
          </Tooltip>}
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => {
                  setCommentsOpen((value) => !value)
                  setAiOpen(false)
                }}
                aria-label={tr("Comments")}
                data-catch-event="editor_comments_toggle"
                className="relative text-muted-foreground"
              >
                <MessageSquare className="size-4" />
                {unresolvedComments > 0 && (
                  <span className="absolute -right-0.5 -top-0.5 flex min-w-3.5 items-center justify-center rounded-full bg-brand px-1 text-[9px] font-semibold leading-3.5 text-white">
                    {unresolvedComments}
                  </span>
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent>{tr("Comments")}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => setHistoryOpen(true)}
                aria-label={tr("Version history")}
                data-catch-event="editor_history_open"
                className="text-muted-foreground"
              >
                <Clock3 className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{tr("Version history")}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => setShareOpen(true)}
                aria-label={tr("Share")}
                data-catch-event="editor_share_open"
                className="text-muted-foreground"
              >
                <Users className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{tr("Share workspace")}</TooltipContent>
          </Tooltip>
          {!readOnly && <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={undoBlocks}
                disabled={undoStackRef.current.length === 0}
                aria-label={tr("Undo")}
                className="text-muted-foreground"
              >
                <Undo2 className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{tr("Undo")} · ⌘Z</TooltipContent>
          </Tooltip>}
          {!readOnly && <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={redoBlocks}
                disabled={redoStackRef.current.length === 0}
                aria-label={tr("Redo")}
                className="text-muted-foreground"
              >
                <Redo2 className="size-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{tr("Redo")} · ⇧⌘Z</TooltipContent>
          </Tooltip>}
          {!readOnly && <SaveIndicator state={saveState} local={localDraft} onRetry={() => void saveNow()} />}
          {!readOnly && <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={() => void onToggleFavorite()}
                aria-label={favorite ? tr("Remove from Favorites") : tr("Add to Favorites")}
                className="text-muted-foreground"
              >
                <Star className={cn("size-4", favorite && "fill-amber-400 text-amber-400")} />
              </Button>
            </TooltipTrigger>
            <TooltipContent>{favorite ? tr("Remove from Favorites") : tr("Add to Favorites")}</TooltipContent>
          </Tooltip>}
          <PageActionsMenu
            readOnly={page.role === "viewer"}
            page={{ ...page, title, icon, cover, favorite, locked: page.locked, lockedByName: page.lockedByName }}
            align="end"
            trigger={
              <button
                type="button"
                aria-label={tr("Page options")}
                data-catch-event="page_options_open"
                className="flex size-7 items-center justify-center rounded-md text-muted-foreground transition hover:bg-accent hover:text-foreground data-[state=open]:bg-accent"
              >
                <MoreHorizontal className="size-4" />
              </button>
            }
          />
        </div>
      </header>

      {tabCollision && (
        <div className="flex items-center gap-2 border-b border-sky-500/20 bg-sky-500/10 px-4 py-1.5 text-[11px] text-sky-900 dark:text-sky-100">
          <AlertCircle className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">
            {tr("This page is open in another tab — edits may conflict.")}
          </span>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="shrink-0 rounded border border-sky-600/30 px-2 py-0.5 font-medium transition hover:bg-sky-500/10"
          >
            {tr("Reload")}
          </button>
        </div>
      )}
      {draftFailed && (
        <div className="flex items-center gap-2 border-b border-destructive/20 bg-destructive/10 px-4 py-1.5 text-[11px] text-destructive">
          <AlertCircle className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">{tr("Offline draft could not be stored. This page may be too large.")}</span>
        </div>
      )}
      {(liveStatus === "disconnected" || !online || localDraft) && (
        <div className="flex items-center gap-2 border-b border-amber-500/20 bg-amber-500/15 px-4 py-1.5 text-[11px] text-amber-900 dark:text-amber-100">
          <AlertCircle className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">
            {!online
              ? tr("You’re offline. Changes stay on this device until the connection returns.")
              : localDraft
                ? tr("Offline draft restored. Save to sync it.")
                : tr("Live connection lost. Reconnecting automatically…")}
          </span>
          <button
            type="button"
            onClick={() => {
              if (localDraft) void saveNow()
              else realtimeRef.current?.retryNow()
            }}
            className="shrink-0 rounded border border-amber-600/30 px-2 py-0.5 font-medium transition hover:bg-amber-500/15"
          >
            {localDraft ? tr("Save now") : tr("Retry now")}
          </button>
        </div>
      )}

      {pageLocked && (
        <div className="flex items-center gap-2 border-b border-amber-500/20 bg-amber-500/15 px-4 py-1.5 text-[11px] text-amber-900 dark:text-amber-100">
          <LockKeyhole className="size-3.5 shrink-0" />
          <span className="min-w-0 flex-1 truncate">
            {tr("This page is locked{name}. Editing is paused to prevent accidents.", {
              name: page.lockedByName ? ` by ${page.lockedByName}` : "",
            })}
          </span>
          {page.role !== "viewer" && (
            <button type="button" onClick={() => void unlockPage()} className="shrink-0 rounded border border-amber-600/30 px-2 py-0.5 font-medium transition hover:bg-amber-500/15">
              {tr("Unlock")}
            </button>
          )}
        </div>
      )}
      {pageLocked && (
        <div className="pointer-events-none absolute inset-0 z-[5] bg-foreground/[0.04]" aria-hidden />
      )}

      {page.archived && (
        <div className="flex items-center gap-2 border-b border-amber-500/20 bg-amber-500/15 px-4 py-2 text-xs text-amber-900 dark:text-amber-100">
          {tr("This page is in Trash.")}
          <button
            type="button"
            onClick={() => void restorePage()}
            className="inline-flex items-center gap-1 font-medium underline underline-offset-2 hover:no-underline"
          >
            <RotateCcw className="size-3" /> {tr("Restore")}
          </button>
        </div>
      )}

      <div className="flex min-h-0 flex-1">
        <div
          ref={scrollRef}
          onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) event.preventDefault() }}
          onDrop={(event) => {
            if (event.dataTransfer.files.length === 0) return
            event.preventDefault()
            void uploadAttachments(event.dataTransfer.files)
          }}
          className="min-h-0 flex-1 overflow-y-auto thin-scrollbar"
        >
          {cover && (
            <div
              className="group/cover relative h-40 w-full sm:h-52"
              style={coverStyle(cover)}
            >
              <div className="absolute inset-0 bg-gradient-to-b from-black/5 to-transparent" />
              {!readOnly && <div className="absolute right-3 top-3 flex items-center gap-1.5 opacity-0 transition-opacity group-hover/cover:opacity-100 focus-within:opacity-100">
                <CoverPicker value={cover} onSelect={onCoverChange}>
                  <button
                    type="button"
                    className="rounded-md bg-background/85 px-2 py-1 text-[11px] font-medium text-foreground shadow-sm backdrop-blur transition hover:bg-background"
                  >
                    {tr("Change cover")}
                  </button>
                </CoverPicker>
                <button
                  type="button"
                  onClick={() => onCoverChange("")}
                  className="rounded-md bg-background/85 px-2 py-1 text-[11px] font-medium text-muted-foreground shadow-sm backdrop-blur transition hover:bg-background hover:text-foreground"
                >
                  {tr("Remove")}
                </button>
              </div>}
            </div>
          )}

          <div data-catch-ignore className={cn("mx-auto w-full px-5 pb-28 sm:px-10", page.width === "full" ? "max-w-none" : page.width === "wide" ? "max-w-7xl" : "max-w-3xl lg:max-w-4xl xl:max-w-5xl 2xl:max-w-6xl", !cover && "pt-6")}>
            {layoutHeader.length > 0 && (
              <div className="mb-6 pb-1">
                <BlockEditor
                  blocks={layoutHeader}
                  readOnly
                  onChange={() => undefined}
                  workspaceId={page.workspaceId}
                  pageId={layoutPage!.id}
                  members={members}
                />
              </div>
            )}
            {page.isLayout && (
              <div className="mb-6 flex items-start gap-3 rounded-xl bg-brand-soft/25 px-3.5 py-3 text-xs">
                <span className="mt-0.5 rounded-full bg-brand px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wider text-white">{tr("Layout")}</span>
                <span className="leading-5 text-muted-foreground">{tr("This page is a layout. Blocks before the Content placeholder become the header; blocks after it become the footer.")}</span>
              </div>
            )}
            <div className={cn("relative z-10 flex items-center gap-2", cover ? "-mt-9 mb-1" : "mt-1")}>
              {readOnly ? (
                icon ? <span className="rounded-xl px-1 text-[58px] leading-none">{icon}</span> : null
              ) : <EmojiPicker value={icon} onSelect={onIconChange}>
                {icon ? (
                  <button
                    type="button"
                    aria-label={tr("Add icon")}
                    className="rounded-xl px-1 text-[58px] leading-none transition hover:bg-accent/60"
                  >
                    {icon}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground transition hover:bg-accent hover:text-foreground"
                  >
                    <SmilePlus className="size-3.5" /> {tr("Add icon")}
                  </button>
                )}
              </EmojiPicker>}
              {!cover && !readOnly && (
                <CoverPicker value={cover} onSelect={onCoverChange}>
                  <button
                    type="button"
                    className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted-foreground transition hover:bg-accent hover:text-foreground"
                  >
                    <ImagePlus className="size-3.5" /> {tr("Add cover")}
                  </button>
                </CoverPicker>
              )}
            </div>

            <textarea
              ref={titleRef}
              data-editor-title="true"
              value={title}
              rows={1}
              readOnly={readOnly}
              placeholder={tr("Untitled")}
              spellCheck={false}
              onChange={(event) => onTitleChange(event.target.value)}
              onKeyDown={(event) => {
                if (isImeKeyEvent(event)) return
                if (event.key === "Enter" && !event.shiftKey && !readOnly) {
                  event.preventDefault()
                  const first = blocks[0]
                  if (first) {
                    requestAnimationFrame(() => focusBlockById(first.id, "start"))
                  }
                }
              }}
              className="mt-2 block w-full resize-none overflow-hidden bg-transparent text-[40px] font-bold leading-[1.15] tracking-[-0.025em] outline-none placeholder:text-muted-foreground/35 sm:text-[44px]"
            />

            <div className="mt-5">
              <BlockEditor
                blocks={blocks}
                readOnly={readOnly}
                allowVote={!pageLocked}
                onHeadings={setOutline}
                isLayout={Boolean(page.isLayout)}
                hasContentPlaceholder={blocks.some((block) => block.type === "content")}
                scrollParentRef={scrollRef}
                onChange={applyBlocks}
                onFocusBlock={announceFocus}
                remoteFocus={remoteFocus}
                commentCounts={commentCounts}
                blockComments={blockComments}
                onOpenComments={() => setCommentsOpen(true)}
                onCommentsChanged={() => setCommentVersion((value) => value + 1)}
                onCommentBlock={openBlockComment}
                breadcrumb={ancestorChain(pages, page.id).map((item) => ({
                  id: item.id,
                  title: item.title,
                  icon: item.icon,
                }))}
                workspaceId={page.workspaceId}
                pageId={page.id}
                members={members}
              />
            </div>
            <Backlinks pageId={page.id} />
            {layoutFooter.length > 0 && (
              <div className="mt-10 pt-1">
                <BlockEditor
                  blocks={layoutFooter}
                  readOnly
                  onChange={() => undefined}
                  workspaceId={page.workspaceId}
                  pageId={layoutPage!.id}
                  members={members}
                />
              </div>
            )}
          </div>
        </div>
        {commentsOpen && (
          <Suspense fallback={null}>
            <CommentsPanel
              open
              onOpenChange={setCommentsOpen}
              pageId={page.id}
              members={members}
              comments={comments}
              pageCommentsDisabled={page.pageCommentsDisabled}
              pageCommentRoles={page.pageCommentRoles}
              role={page.role}
              loading={commentsLoading}
              readOnly={readOnly}
              hasMore={commentsHasMore}
              total={commentsTotal}
              loadingMore={commentsLoadingMore}
              onLoadMore={() => void loadMoreComments()}
              onReload={() => setCommentVersion((value) => value + 1)}
            />
          </Suspense>
        )}
      </div>

      {selection && !composerOpen && !readOnly && (
        <button
          type="button"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setComposerOpen(true)}
          className="fixed z-50 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-popover px-3 py-1.5 text-xs font-medium text-popover-foreground shadow-[var(--shadow-pop)] transition hover:bg-accent animate-in fade-in-0 zoom-in-95"
          style={{ left: selection.x, top: Math.min(selection.y + 8, window.innerHeight - 48) }}
        >
          <MessageSquarePlus className="size-3.5 text-brand" />
          {tr("Comment")}
        </button>
      )}

      {!readOnly && (
        <div className="fixed inset-x-0 bottom-0 z-30 bg-background/90 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 shadow-[0_-12px_30px_-24px_rgba(0,0,0,0.3)] backdrop-blur-xl md:hidden">
          <div className="mx-auto flex max-w-md items-center justify-around">
            <MobileToolButton label={tr("Add block")} onClick={addParagraph}>
              <Plus className="size-5" />
            </MobileToolButton>
            <MobileToolButton
              label={tr("Insert block")}
              onClick={() => window.dispatchEvent(new CustomEvent("motion:open-insert"))}
            >
              <SquarePen className="size-5" />
            </MobileToolButton>
            <MobileToolButton
              label={tr("Comments")}
              onClick={() => {
                setCommentsOpen(true)
                setAiOpen(false)
              }}
            >
              <span className="relative">
                <MessageSquare className="size-5" />
                {unresolvedComments > 0 && (
                  <span className="absolute -right-2 -top-1.5 flex min-w-3.5 items-center justify-center rounded-full bg-brand px-1 text-[9px] font-semibold leading-3.5 text-white">
                    {unresolvedComments}
                  </span>
                )}
              </span>
            </MobileToolButton>
            <MobileToolButton
              label={tr("Ask Motion AI")}
              onClick={() => {
                setAiOpen(true)
                setCommentsOpen(false)
              }}
            >
              <Sparkles className="size-5" />
            </MobileToolButton>
          </div>
        </div>
      )}

      {aiOpen && (
        <Suspense fallback={null}>
          <AIPanel
            open
            onOpenChange={setAiOpen}
            pageId={page.id}
            workspaceId={page.workspaceId}
            pageTitle={title}
            onUndoRevision={undoAIRevision}
          />
        </Suspense>
      )}
      {findOpen && (
        <FindBar
          blocks={blocks}
          readOnly={readOnly}
          onClose={() => setFindOpen(false)}
          onChange={applyBlocks}
          onJump={scrollToBlock}
        />
      )}
      {composerOpen && (
        <Suspense fallback={null}>
          <CommentComposer
            open
            members={members}
            onOpenChange={(value) => {
              setComposerOpen(value)
              if (!value) {
                setSelection(null)
                window.getSelection()?.removeAllRanges()
              }
            }}
            pageId={page.id}
            selection={selection}
            onCreated={() => {
              setCommentVersion((value) => value + 1)
              setSelection(null)
              setCommentsOpen(true)
              window.getSelection()?.removeAllRanges()
            }}
          />
        </Suspense>
      )}

      {shareOpen && (
        <Suspense fallback={null}>
          <ShareDialog open onOpenChange={setShareOpen} page={page} />
        </Suspense>
      )}
      {historyOpen && (
        <Suspense fallback={null}>
          <HistoryDialog open onOpenChange={setHistoryOpen} page={page} onRestored={applyRestoredPage} />
        </Suspense>
      )}
    </div>
  )
}

