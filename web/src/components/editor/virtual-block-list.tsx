import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { useVirtualizer } from "@tanstack/react-virtual"
import type { Block } from "@/lib/types"

function textExtraLines(block: Block): number {
  if (!block.text) return 0
  const hard = block.text.split("\n").length - 1
  const soft = Math.floor([...block.text].length / 90)
  return hard + soft
}

function estimatedHeight(block: Block): number {
  if (block.height && block.height > 0) return block.height + 4
  switch (block.type) {
    case "heading1":
      return 58
    case "heading2":
      return 50
    case "heading3":
      return 44
    case "table":
      return 230
    case "curl":
      return 220
    case "diagram":
      return 280
    case "image":
      return block.url ? 320 : 120
    case "password":
      return 260
    case "bookmark":
    case "file":
      return 110
    case "pdf":
      return 560
    case "blockRef":
    case "blockSync":
      return 120
    case "video":
      return 300
    case "embed":
      return 420
    case "equation":
      return 150
    case "toc":
      return 180
    case "gantt":
      return 360
    case "chart":
      return 380
    case "calendar":
      return 420
    case "toggleHeading1":
      return 58
    case "toggleHeading2":
      return 50
    case "toggleHeading3":
      return 44
    case "toggle":
      return 38
    case "pageLink":
      return 56
    case "breadcrumb":
      return 42
    case "columns":
      return 280
    case "qrcode":
      return 380
    case "barcode":
      return 220
    case "form":
      return 320
    case "poll":
      return 240
    case "tool":
      return 320
    case "divider":
      return 32
    case "callout":
    case "quote":
      return Math.min(54 + textExtraLines(block) * 24, 1200)
    case "code":
      return Math.min(160 + textExtraLines(block) * 20, 2000)
    default:
      // paragraph / lists / headings: grow with text length
      return Math.min(34 + textExtraLines(block) * 24, 1500)
  }
}

export function VirtualBlockList({
  items,
  scrollParentRef,
  renderRow,
}: {
  items: { block: Block; index: number }[]
  scrollParentRef: React.RefObject<HTMLDivElement | null>
  renderRow: (block: Block, index: number) => React.ReactNode
}) {
  const listRef = useRef<HTMLDivElement>(null)
  const [scrollMargin, setScrollMargin] = useState(0)
  const anchorRef = useRef<{ id: string; offset: number } | null>(null)

  useLayoutEffect(() => {
    const next = listRef.current?.offsetTop ?? 0
    setScrollMargin((current) => (current === next ? current : next))
  }, [items.length])

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollParentRef.current,
    estimateSize: (index) => estimatedHeight(items[index].block),
    overscan: 10,
    scrollMargin,
    getItemKey: (index) => items[index].block.id,
  })

  const itemSignature = items.map((item) => item.block.id).join("|")

  // Deep links: scroll to #block-<id> once the virtual list has its items.
  useEffect(() => {
    function jumpToHash() {
      const match = /^#(?:block-)?(.+)$/.exec(window.location.hash)
      if (!match) return
      const id = decodeURIComponent(match[1])
      const index = items.findIndex((item) => item.block.id === id)
      if (index >= 0) virtualizer.scrollToIndex(index, { align: "center" })
    }
    const timer = window.setTimeout(jumpToHash, 80)
    window.addEventListener("hashchange", jumpToHash)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener("hashchange", jumpToHash)
    }
    // Only re-run when the set/order of blocks changes, not on every keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemSignature, virtualizer])

  useEffect(() => {
    const parent = scrollParentRef.current
    if (!parent) return
    function rememberAnchor() {
      const first = virtualizer.getVirtualItems()[0]
      if (!first) return
      const block = items[first.index]?.block
      if (!block) return
      anchorRef.current = { id: block.id, offset: first.start - parent!.scrollTop }
    }
    parent.addEventListener("scroll", rememberAnchor, { passive: true })
    return () => parent.removeEventListener("scroll", rememberAnchor)
  }, [items, scrollParentRef, virtualizer])

  useLayoutEffect(() => {
    const anchor = anchorRef.current
    if (!anchor) return
    const index = items.findIndex((item) => item.block.id === anchor.id)
    if (index < 0) {
      anchorRef.current = null
      return
    }
    const offset = virtualizer.getOffsetForIndex(index, "start")
    if (offset) virtualizer.scrollToOffset(offset[0] - anchor.offset)
    anchorRef.current = null
    // Only re-anchor when blocks are inserted/removed/reordered.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemSignature])

  useEffect(() => {
    function scrollTo(event: Event) {
      const detail = (event as CustomEvent<{ id?: string }>).detail
      if (!detail?.id) return
      const index = items.findIndex((item) => item.block.id === detail.id)
      if (index < 0) return
      // Estimated heights change after the first measurement pass, so repeat the
      // jump a few times until the target stays rendered at a stable position.
      for (const delay of [0, 80, 200, 420]) {
        window.setTimeout(() => virtualizer.scrollToIndex(index, { align: "center" }), delay)
      }
    }
    function focusTo(event: Event) {
      const detail = (event as CustomEvent<{ id?: string; replay?: boolean }>).detail
      if (!detail?.id || detail.replay) return
      const index = items.findIndex((item) => item.block.id === detail.id)
      if (index < 0) return
      virtualizer.scrollToIndex(index, { align: "auto" })
      window.setTimeout(() => {
        window.dispatchEvent(
          new CustomEvent("motion:focus-block", { detail: { ...detail, replay: true } }),
        )
      }, 90)
    }
    window.addEventListener("motion:scroll-block", scrollTo)
    window.addEventListener("motion:focus-block", focusTo)
    return () => {
      window.removeEventListener("motion:scroll-block", scrollTo)
      window.removeEventListener("motion:focus-block", focusTo)
    }
  }, [items, virtualizer])

  return (
    <div
      ref={listRef}
      style={{
        height: Math.max(0, virtualizer.getTotalSize() - scrollMargin),
        position: "relative",
      }}
    >
      {virtualizer.getVirtualItems().map((item) => {
        const entry = items[item.index]
        if (!entry) return null
        const { block, index } = entry
        return (
          <div
            key={block.id}
            data-index={item.index}
            ref={virtualizer.measureElement}
            className="absolute left-0 top-0 w-full"
            style={{ transform: `translateY(${item.start - scrollMargin}px)` }}
          >
            {renderRow(block, index)}
          </div>
        )
      })}
    </div>
  )
}
