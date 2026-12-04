export type BlockType =
  | "paragraph"
  | "heading1"
  | "heading2"
  | "heading3"
  | "bulleted"
  | "numbered"
  | "todo"
  | "quote"
  | "callout"
  | "code"
  | "curl"
  | "divider"
  | "image"
  | "table"
  | "database"
  | "diagram"
  | "password"
  | "bookmark"
  | "video"
  | "embed"
  | "file"
  | "pdf"
  | "blockRef"
  | "blockSync"
  | "equation"
  | "toc"
  | "gantt"
  | "chart"
  | "calendar"
  | "qrcode"
  | "barcode"
  | "form"
  | "map"
  | "poll"
  | "content"
  | "toggle"
  | "toggleHeading1"
  | "toggleHeading2"
  | "toggleHeading3"
  | "pageLink"
  | "breadcrumb"
  | "columns"
  | "jsonVisual"
  | "checkbox"
  | "radio"
  | "radioGroup"
  | "switch"
  | "layout"
  | "tool"

export type TableFilterOp = "contains" | "equals" | "notEquals" | "isEmpty" | "isNotEmpty" | "gt" | "lt" | "gte" | "lte"

export interface TableFilter {
  column: string
  op: TableFilterOp
  value: string
}

export interface TableQuery {
  match: "all" | "any"
  filters: TableFilter[]
}

export interface TableCellStyle {
  bg?: string
  color?: string
  bold?: boolean
  italic?: boolean
}

export type TableColumnType = "text" | "checkbox" | "switch" | "select"

export interface TableCellMerge {
  row: number
  col: number
  rowSpan: number
  colSpan: number
}

export interface TableData {
  columns: string[]
  rows: string[][]
  header: boolean
  rowNumbers?: boolean
  query?: TableQuery
  columnStyles?: (TableCellStyle | null)[]
  rowStyles?: (TableCellStyle | null)[]
  columnOrder?: number[]
  hiddenColumns?: number[]
  freezeFirst?: boolean
  frozenColumns?: number[]
  stickyHeader?: boolean
  widths?: number[]
  /** Per-row pixel heights; 0/undefined means the default row height. */
  heights?: number[]
  align?: ("left" | "center" | "right")[]
  formulas?: Record<string, string>
  columnTypes?: TableColumnType[]
  columnOptions?: (string[] | null)[]
  /** Merged ranges; values live in the top-left cell (anchor). */
  merges?: TableCellMerge[]
}

export type DatabaseColumnType = "text" | "select" | "status" | "person" | "date" | "number" | "relation" | "rollup"

export interface DatabaseRelation {
  pageId: string
  databaseBlockId: string
  multiple?: boolean
}

export interface DatabaseRollup {
  relationColumnId: string
  targetColumnId: string
  function: "count" | "sum" | "avg" | "min" | "max" | "lookup"
}

export interface DatabaseColumn {
  id: string
  name: string
  type: DatabaseColumnType
  options?: string[]
  width?: number
  relation?: DatabaseRelation
  rollup?: DatabaseRollup
}

export interface DatabaseData {
  columns: DatabaseColumn[]
  rows: Record<string, string>[]
  rowIds?: string[]
  viewMode?: "table" | "board"
  groupBy?: string
  /** Persisted view state for the table/board filter and sort. */
  filter?: string
  sortColumn?: string
  sortDirection?: "asc" | "desc"
}

export interface ShareOverride {
  userId: string
  role: "editor" | "viewer" | "none"
}

export interface FormField {
  id: string
  label: string
  type: "text" | "email" | "number" | "date" | "textarea" | "select" | "checkbox"
  required?: boolean
  options?: string[]
}

export interface LayoutColumn {
  blocks: Block[]
}

export interface LayoutData {
  columns: LayoutColumn[]
}

export interface InputData {
  options?: string[]
  /** Selected option for radio groups. */
  value?: string
}

export interface FormData {
  title?: string
  description?: string
  submitLabel?: string
  fields?: FormField[]
}

export type MapProvider = "mapbox" | "google" | "amap" | "baidu" | "osm"

export interface PollOption {
  id: string
  text: string
  votes?: string[]
}

export interface PollData {
  question: string
  options: PollOption[]
  multiple?: boolean
  showResults?: boolean
  closed?: boolean
}

export interface MapData {
  lat: number
  lng: number
  zoom?: number
  label?: string
  provider?: MapProvider
}

export type ToolKind = "time" | "base64" | "url" | "cipher" | "radix"

/** Persisted state for the small utility (toolbox) block. */
export interface ToolData {
  kind: ToolKind
  /** Last input. Never used for cipher secrets. */
  input?: string
  /** Base64 / URL direction. */
  direction?: "encode" | "decode"
  /** Cipher direction, kept separate so switching tools never flips it. */
  cipherDirection?: "encrypt" | "decrypt"
  /** Base64 URL-safe alphabet without padding. */
  urlSafe?: boolean
  /** Radix: base of the input value (2-36). */
  fromBase?: number
}

export interface Block {
  id: string
  type: BlockType
  text: string
  /** Serialized Lexical editor state for inline formatting. */
  rich?: string
  checked?: boolean
  language?: string
  color?: string
  icon?: string
  /** Optional text/background palette keys for text-like blocks. */
  textColor?: string
  bgColor?: string
  /** left | center | right */
  align?: string
  /** Image display width: small | medium | full. */
  width?: string
  url?: string
  /** Source page/block for blockRef / blockSync. */
  refPageId?: string
  refBlockId?: string
  caption?: string
  /** Client-side encrypted password area. The server never sees plaintext. */
  ciphertext?: string
  salt?: string
  iv?: string
  table?: TableData
  database?: DatabaseData
  form?: FormData
  input?: InputData
  layout?: LayoutData
  map?: MapData
  poll?: PollData
  tool?: ToolData
  translations?: Record<string, string>
  lineNumbers?: boolean
  /** 0 = root. Used by toggles and nested content. */
  indent?: number
  collapsed?: boolean
  locked?: boolean
  /** Manual pixel height; 0/undefined keeps the height content-driven. */
  height?: number
}

export interface NotifyPrefs {
  mention: boolean
  reply: boolean
  agentDone: boolean
  browser: boolean
}

export interface User {
  id: string
  name: string
  email: string
  avatar?: string
  isAdmin?: boolean
  notifyPrefs?: NotifyPrefs
  createdAt: string
  updatedAt: string
}

export interface Member {
  userId: string
  name: string
  email: string
  avatar?: string
  role: "owner" | "editor" | "viewer"
  joinedAt: string
  isOwner?: boolean
}

export interface WorkspaceSkill {
  id: string
  name: string
  description: string
  instructions: string
}

export interface WorkspaceMCP {
  id: string
  name: string
  url: string
  headers?: Record<string, string>
  enabled: boolean
}

export interface Workspace {
  id: string
  name: string
  icon: string
  ownerId: string
  members?: Member[]
  skills?: WorkspaceSkill[]
  mcpServers?: WorkspaceMCP[]
  variables?: Record<string, string>
  createdAt: string
  updatedAt: string
}

export interface PageSummary {
  id: string
  parentId?: string | null
  title: string
  icon: string
  cover: string
  theme?: string
  width?: "standard" | "wide" | "full"
  favorite: boolean
  archived: boolean
  locked?: boolean
  lockedByName?: string
  pageCommentsDisabled?: boolean
  pageCommentRoles?: ("owner" | "editor")[]
  layoutId?: string
  isLayout?: boolean
  shareOverrides?: ShareOverride[]
  watermark?: boolean
  order: number
  updatedAt: string
  snippet?: string
  publicSlug?: string
}

export interface Page extends PageSummary {
  workspaceId: string
  role?: "owner" | "editor" | "viewer"
  isLayout?: boolean
  blocksRev?: number
  blocks: Block[]
  createdBy: string
  createdAt: string
  archivedAt?: string
}

export interface Integration {
  provider: string
  config: Record<string, string>
  events?: string[]
  secretHint?: string
  hasSecret: boolean
  enabled: boolean
  updatedAt: string
}

export interface WebhookDelivery {
  id: string
  event: string
  url: string
  status: string
  attempts: number
  responseCode?: number
  error?: string
  createdAt: string
  deliveredAt?: string
}

export interface PublishGroup {
  id: string
  workspaceId: string
  name: string
  targets: string[]
  createdAt: string
  updatedAt: string
}

export interface PublishResult {
  provider: string
  pageId: string
  url: string
  fileCount?: number
  externalId?: string
}

export interface Backlink {
  id: string
  title: string
  icon: string
  updatedAt: string
  /** Set when the backlink comes from a blockRef / blockSync. */
  blockId?: string
  refBlockId?: string
}

export interface PageRevision {
  id: string
  pageId: string
  workspaceId: string
  title: string
  icon: string
  cover: string
  blocks?: Block[]
  authorId: string
  authorName: string
  createdAt: string
}

export interface RealtimePresence {
  userId: string
  clientId: string
  name: string
  color: string
  blockId?: string
}

export interface CommentAnnotation {
  x: number
  y: number
  width: number
  height: number
}

export interface Notification {
  id: string
  workspaceId: string
  actorId?: string
  actorName: string
  type: "mention" | "comment_reply" | "agent_done" | "agent_failed"
  title: string
  body?: string
  pageId?: string
  blockId?: string
  commentId?: string
  read: boolean
  createdAt: string
  readAt?: string
}

export interface Comment {
  id: string
  pageId: string
  workspaceId: string
  blockId: string
  quote: string
  startOffset: number
  endOffset: number
  annotation?: CommentAnnotation
  body: string
  authorId: string
  authorName: string
  parentId?: string
  mentions?: string[]
  resolved: boolean
  createdAt: string
  updatedAt: string
}

export interface AISettingsProvider {
  provider: string
  label: string
  model: string
  baseUrl: string
  keyHint?: string
  configured: boolean
  active: boolean
}

export interface AISettings {
  configured: boolean
  provider: string
  providerLabel: string
  model: string
  baseUrl: string
  keyHint?: string
  updatedAt?: string
  providers?: AISettingsProvider[]
}

export interface AIChatResponse {
  reply: string
  usage?: { promptTokens: number; completionTokens: number; totalTokens: number }
  actions?: string[]
  model: string
  revisionId?: string
  agentId?: string
  agentName?: string
  mode?: AgentMode
  sessionId?: string
  proposals?: AIProposal[]
}

export type AgentMode = "auto" | "approval"

export interface TaskTemplate {
  id: string
  name: string
  prompt: string
  pageId?: string
  agentId?: string
  createdAt: string
}

export interface AgentSchedule {
  enabled: boolean
  everyHours: number
  prompt: string
  pageId?: string
  nextRun?: string
  lastRun?: string
  lastRunError?: string
}

export interface AgentMessage {
  id: string
  runId: string
  role: "user" | "tool" | "assistant" | "error" | string
  content: string
  createdAt: string
}

export interface AgentSession {
  id: string
  workspaceId: string
  userId: string
  agentId: string
  agentName: string
  title: string
  pageId?: string
  runCount: number
  messageCount: number
  messages?: AgentMessage[]
  createdAt: string
  updatedAt: string
}

export interface AgentRun {
  id: string
  workspaceId: string
  agentId: string
  agentName: string
  actorId: string
  actorName: string
  prompt: string
  pageId?: string
  sessionId?: string
  scheduled?: boolean
  status: "queued" | "running" | "succeeded" | "failed"
  proposalIds?: string[]
  actions?: number
  actionLog?: string[]
  reply?: string
  tokens?: number
  error?: string
  createdAt: string
  startedAt?: string
  finishedAt?: string
}

export interface Agent {
  id: string
  workspaceId: string
  ownerId: string
  name: string
  icon: string
  description?: string
  mode: AgentMode
  scopes: string[]
  enabled: boolean
  isDefault?: boolean
  schedule?: AgentSchedule
  createdAt: string
  updatedAt: string
}

export interface AIProposal {
  id: string
  workspaceId: string
  pageId: string
  agentId: string
  agentName: string
  actorId: string
  actorName: string
  pageTitle: string
  prompt?: string
  rejectReason?: string
  before?: Page
  after: Page
  created?: boolean
  status: "pending" | "approved" | "rejected"
  createdAt: string
  reviewedAt?: string
  reviewedBy?: string
}

export interface Paginated<T> {
  items: T[]
  page: number
  pageSize: number
  total: number
  hasMore: boolean
}

export interface AuditLog {
  id: string
  workspaceId: string
  actorId?: string
  actorName: string
  agentId?: string
  agentName?: string
  action: string
  targetType?: string
  targetId?: string
  summary: string
  createdAt: string
}

export interface AIChatMessage {
  role: "user" | "assistant"
  content: string
  actions?: string[]
  revisionId?: string
  undone?: boolean
  stopped?: boolean
  streaming?: boolean
}

export interface OpsOIDCSettings {
  enabled: boolean
  issuer: string
  clientId: string
  redirectUrl: string
  name: string
  scopes: string[]
  allowedDomains: string[]
  autoCreate: boolean
  hasClientSecret: boolean
}

export interface OpsSettings {
  version: number
  appName: string
  allowSignup: boolean
  mcpEnabled: boolean
  aiModel: string
  aiDailyTokenBudget: number
  adminEmails: string[]
  trashRetentionDays: number
  oidc: OpsOIDCSettings
  maps: {
    mapboxToken: string
    googleMapsKey: string
    amapKey: string
    baiduMapAK: string
  }
  update: {
    repo: string
    mode: "off" | "check" | "apply"
    intervalHours: number
  }
}

export interface OpsSession {
  configured: boolean
}

export interface OpsStats {
  users: number
  workspaces: number
  pages: number
  archived: number
  comments: number
  revisions: number
  tokens: number
  aiConfigured: number
  dataSize: number
  storageSize: number
  realtimeClients: number
  realtimePages: number
  webhookFailed: number
  agentRunsToday: number
  exportsToday: number
  commentsToday: number
}

export interface SystemInfo {
  version: string
  commit: string
  buildDate: string
  checkedAt?: string
  latest?: string
  available?: boolean
  releaseUrl?: string
  publishedAt?: string
}

export interface UpdateCheck {
  version: string
  commit: string
  date: string
  repo: string
  latest?: string
  available: boolean
  releaseUrl?: string
  publishedAt?: string
  error?: string
}

export interface WorkspaceDatabase {
  pageId: string
  pageTitle: string
  blockId: string
  columns: DatabaseColumn[]
  rows: Record<string, string>[]
  rowIds: string[]
}
