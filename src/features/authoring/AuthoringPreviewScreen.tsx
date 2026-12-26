import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from 'react'
import { describeFileExport, FILE_EXPORT_ERROR, type TextFileExportPort } from '../../application/export/textFileExportPort'
import { JSON_FILE_ACCEPT } from '../../infrastructure/export/jsonFileAccept'
import { defaultTextFileExportPort } from '../../infrastructure/export/platformTextFileExportAdapter'
import type {
  AuthoringGatewayClient,
  AuthoringGatewayClientResult,
} from '../../application/authoring/authoringGatewayClient'
import { importAgentDraft } from '../../application/authoring/agentDraftImport'
import {
  buildContinuationPrompt,
} from '../../application/authoring/continuationPromptBuilder'
import { importContinuation } from '../../application/authoring/continuationImport'
import { buildAgentPrompt } from '../../application/authoring/agentPromptBuilder'
import { exportDraftJson } from '../../application/authoring/draftExport'
import { prepareDraftFileRestore } from '../../application/authoring/draftFileRestore'
import type {
  AuthoringProjectLoadResult,
  AuthoringProjectRepository,
  AuthoringProjectStoreV1,
  AuthoringQuarantinedImportPreviewEntry,
} from '../../application/authoring/authoringProjectRepository'
import {
  getActiveProject,
  replaceProjectSession,
  withActiveProject,
} from '../../application/authoring/authoringProjectRepository'
import {
  createEmptyAuthoringSession,
  INITIAL_PUBLICATION_PREPARATION,
  INITIAL_SPEC,
} from '../../application/authoring/authoringSessionDefaults'
import type {
  AuthoringSession,
  AuthoringSessionRepository,
} from '../../application/authoring/authoringSessionRepository'
import type { ContentBook } from '../../application/catalog/contentRepository'
import type { ClipboardPort } from '../../application/authoring/clipboardPort'
import {
  buildPortableProjectFileName,
  getPortableProjectByteLength,
  MAX_PORTABLE_PROJECT_FILE_BYTES,
  type PortableProjectFilePort,
} from '../../application/authoring/portableProjectFilePort'
import type {
  AuthoringSpec,
  Draft,
  GeneratedDraft,
} from '../../domain/authoring/authoringContracts'
import type { AgentDraftValidationError } from '../../domain/authoring/agentDraftExchange'
import {
  DEFAULT_CONTINUATION_CHAPTER_COUNT,
  MAX_CONTINUATION_CHAPTER_COUNT,
  MIN_CONTINUATION_CHAPTER_COUNT,
  type ContinuationValidationError,
} from '../../domain/authoring/continuationExchange'
import {
  addDraftChapter,
  moveDraftChapter,
  removeDraftChapter,
  updateDraftChapter,
  updateDraftMetadata,
} from '../../domain/authoring/draftEditing'
import {
  evaluateDraftQuality,
  type DraftQualityResult,
} from '../../domain/authoring/qualityEvaluator'
import { validateAuthoringSpec } from '../../domain/authoring/authoringContracts'
import {
  buildPublicationCandidate,
  type PublicationPreparationMetadata,
} from '../../domain/authoring/publicationCandidate'
import {
  buildPublishedAppendCandidate,
  createPublishedBookSnapshot,
  exportPublishedAppendCandidate,
  fingerprintPublishedBook,
  isPublishedAppendCandidateCurrent,
  type PublishedAppendCandidate,
  type PublishedAppendCandidateBuildResult,
  type ProductionFixtureValidator,
} from '../../domain/authoring/publishedAppendCandidate'
import {
  advanceContinuityCheckpointAfterDraftEdit,
  isContinuityReviewDraftRangeChanged,
  type ContinuityReviewBatchV1,
} from '../../domain/authoring/continuityReview'
import { buildPublishedBookContinuationDraft } from '../../domain/authoring/publishedBookContinuation'
import {
  createEmptyStoryBible,
  hasStoryBibleContent,
  type StoryBibleV1,
} from '../../domain/authoring/storyBible'
import { StoryBibleEditor } from './StoryBibleEditor'
import { ContinuityReviewPanel } from './ContinuityReviewPanel'

interface AuthoringPreviewScreenProps {
  readonly textFileExportPort?: TextFileExportPort
  readonly gatewayClient: AuthoringGatewayClient
  readonly previewGenerationAvailable?: boolean
  readonly previewProviderName?: string
  readonly onBack: () => void
  readonly projectRepository?: AuthoringProjectRepository
  readonly sessionRepository?: AuthoringSessionRepository
  readonly clipboardPort?: ClipboardPort
  readonly portableProjectFilePort?: PortableProjectFilePort
  readonly productionBooks?: readonly ContentBook[]
  readonly productionChapterProse?: (
    chapterId: string,
  ) => readonly string[] | undefined
  readonly validateProductionFixture?: ProductionFixtureValidator
}

type SuccessfulDraftResult = Extract<
  AuthoringGatewayClientResult,
  { readonly ok: true }
>

type DraftPreviewResult = SuccessfulDraftResult & {
  readonly source:
    | 'gateway'
    | 'agent-import'
    | 'continuation-import'
    | 'published-book-import'
    | 'restored-session'
}

type ClipboardStatus = 'copying' | 'copied' | 'failed'
type ClipboardTarget = 'prompt' | 'continuation-prompt' | 'draft' | 'append-candidate'

interface FileExportFeedback {
  readonly target: 'draft' | 'project' | 'quarantined'
  readonly projectId?: string
  readonly role: 'status' | 'alert'
  readonly message: string
}

interface PendingQuarantinedImport {
  readonly fileName: string
  readonly text: string
  readonly entries: readonly AuthoringQuarantinedImportPreviewEntry[]
}

function restoredAppendBuildResult(
  candidate: PublishedAppendCandidate,
): PublishedAppendCandidateBuildResult {
  return {
    readiness: candidate.readiness,
    targetPublishedBookId: candidate.targetPublishedBookId,
    baseFixtureFingerprint: candidate.baseFixtureFingerprint,
    publishedChapterCount: candidate.publishedChapterCount,
    proposedAppendedChapterCount: candidate.appendedChapters.length,
    quality: candidate.quality,
    validation: { status: 'PASS' },
    issues: [],
    warnings: candidate.warnings,
    candidate,
  }
}

function hasMeaningfulSession(
  spec: AuthoringSpec,
  storyBible: StoryBibleV1,
  agentPrompt: string | undefined,
  continuationPrompt: string | undefined,
  draft: Draft | undefined,
  publicationPreparation: PublicationPreparationMetadata,
  targetPublishedBookId: string | undefined,
  basePublishedBookFingerprint: string | undefined,
  publishedAppendCandidate: PublishedAppendCandidate | undefined,
  lastContinuityReviewedSequence: number,
  continuityReviewBatch: ContinuityReviewBatchV1 | undefined,
): boolean {
  return (
    spec.premise.trim().length > 0 ||
    spec.genre !== INITIAL_SPEC.genre ||
    Boolean(spec.titleHint?.trim()) ||
    Boolean(spec.instructions?.trim()) ||
    spec.requestedChapterCount !== INITIAL_SPEC.requestedChapterCount ||
    hasStoryBibleContent(storyBible) ||
    Boolean(agentPrompt) ||
    Boolean(continuationPrompt) ||
    Boolean(draft) ||
    Boolean(publicationPreparation.publicationSlug.trim()) ||
    Boolean(publicationPreparation.authorName.trim()) ||
    Boolean(publicationPreparation.description.trim()) ||
    publicationPreparation.catalogSequence !== undefined ||
    Boolean(targetPublishedBookId) ||
    Boolean(basePublishedBookFingerprint) ||
    Boolean(publishedAppendCandidate) ||
    lastContinuityReviewedSequence > 0 ||
    Boolean(continuityReviewBatch)
  )
}

function restoredPreviewResult(
  session: AuthoringSession | undefined,
): DraftPreviewResult | undefined {
  if (!session?.draft) {
    return undefined
  }

  return {
    ok: true,
    draft: session.draft,
    quality: session.draft.quality,
    providerName: 'local-authoring-session',
    source: 'restored-session',
  }
}

function withQuality(
  generated: GeneratedDraft,
  quality: DraftQualityResult,
): Draft {
  return { ...generated, status: 'DRAFT', quality }
}

function snapshotForPublishedBook(
  selectedPublishedBook: ContentBook,
  productionChapterProse: (
    chapterId: string,
  ) => readonly string[] | undefined,
) {
  return createPublishedBookSnapshot(
    {
      book: {
        id: selectedPublishedBook.book.id as string,
        title: selectedPublishedBook.book.title,
        authorName: selectedPublishedBook.book.authorName,
        categoryLabel: selectedPublishedBook.book.categoryLabel,
      },
      catalogSequence: selectedPublishedBook.catalogSequence,
      description: selectedPublishedBook.description,
      chapters: selectedPublishedBook.chapters.map((chapter) => ({
        chapterId: chapter.id as string,
        sequence: chapter.sequence,
        title: chapter.title,
        access: chapter.access,
      })),
    },
    productionChapterProse,
  )
}

function draftsHaveSameContent(left: Draft | undefined, right: Draft): boolean {
  if (!left) {
    return false
  }

  return JSON.stringify({
    title: left.title,
    categoryLabel: left.categoryLabel,
    chapters: left.chapters,
  }) === JSON.stringify({
    title: right.title,
    categoryLabel: right.categoryLabel,
    chapters: right.chapters,
  })
}

export function AuthoringPreviewScreen({
  textFileExportPort = defaultTextFileExportPort,
  gatewayClient,
  previewGenerationAvailable = true,
  previewProviderName,
  onBack,
  projectRepository,
  sessionRepository,
  clipboardPort,
  portableProjectFilePort,
  productionBooks = [],
  productionChapterProse,
  validateProductionFixture,
}: AuthoringPreviewScreenProps) {
  const [projectLoad] = useState<AuthoringProjectLoadResult | undefined>(() =>
    projectRepository?.load(),
  )
  const initialProjectStore = projectLoad?.ok ? projectLoad.store : undefined
  // Stateful so a quarantined-backup re-import can refresh the alert
  // (recovered entries leave quarantine; still-malformed ones remain).
  const [quarantinedProjectCount, setQuarantinedProjectCount] = useState(
    projectLoad?.ok ? (projectLoad.quarantinedProjectCount ?? 0) : 0,
  )
  const initialProject = initialProjectStore
    ? getActiveProject(initialProjectStore)
    : undefined
  const projectMode = projectRepository !== undefined
  const [projectStore, setProjectStore] = useState<
    AuthoringProjectStoreV1 | undefined
  >(initialProjectStore)
  const [projectError, setProjectError] = useState<string | undefined>(() =>
    projectLoad && !projectLoad.ok ? projectLoad.message : undefined,
  )
  const [projectName, setProjectName] = useState(
    () => initialProject?.name ?? 'Untitled Project',
  )
  const [newProjectName, setNewProjectName] = useState('Untitled Project')
  const restoredSession = projectMode
    ? initialProject?.session
    : sessionRepository?.load()
  const [spec, setSpec] = useState<AuthoringSpec>(
    () => restoredSession?.spec ?? INITIAL_SPEC,
  )
  const [storyBible, setStoryBible] = useState<StoryBibleV1>(
    () => restoredSession?.storyBible ?? createEmptyStoryBible(),
  )
  const [agentPrompt, setAgentPrompt] = useState<string | undefined>(
    () => restoredSession?.agentPrompt,
  )
  const [continuationPrompt, setContinuationPrompt] = useState<
    string | undefined
  >(() => restoredSession?.continuationPrompt)
  const [result, setResult] = useState<DraftPreviewResult | undefined>(() =>
    restoredPreviewResult(restoredSession),
  )
  const [publicationPreparation, setPublicationPreparation] =
    useState<PublicationPreparationMetadata>(
      () =>
        restoredSession?.publicationPreparation ?? INITIAL_PUBLICATION_PREPARATION,
    )
  const [targetPublishedBookId, setTargetPublishedBookId] = useState<
    string | undefined
  >(() => restoredSession?.targetPublishedBookId)
  const [basePublishedBookFingerprint, setBasePublishedBookFingerprint] =
    useState<string | undefined>(() => restoredSession?.basePublishedBookFingerprint)
  const [publishedBookSelection, setPublishedBookSelection] = useState(
    () => restoredSession?.targetPublishedBookId ?? '',
  )
  const [publishedAppendCandidate, setPublishedAppendCandidate] = useState<
    PublishedAppendCandidate | undefined
  >(() => restoredSession?.publishedAppendCandidate)
  const [lastContinuityReviewedSequence, setLastContinuityReviewedSequence] =
    useState(() => restoredSession?.lastContinuityReviewedSequence ?? 0)
  const [continuityReviewBatch, setContinuityReviewBatch] = useState<
    ContinuityReviewBatchV1 | undefined
  >(() => restoredSession?.continuityReviewBatch)
  const [appendBuildResult, setAppendBuildResult] = useState<
    PublishedAppendCandidateBuildResult | undefined
  >(() =>
    restoredSession?.publishedAppendCandidate
      ? restoredAppendBuildResult(restoredSession.publishedAppendCandidate)
      : undefined,
  )
  const [isPreparingAppend, setIsPreparingAppend] = useState(false)
  const [qualityIsStale, setQualityIsStale] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | undefined>()
  const [importErrors, setImportErrors] = useState<
    readonly AgentDraftValidationError[]
  >([])
  const [rawAgentDraft, setRawAgentDraft] = useState('')
  const [continuationChapterCount, setContinuationChapterCount] = useState(
    DEFAULT_CONTINUATION_CHAPTER_COUNT,
  )
  const [rawContinuationJson, setRawContinuationJson] = useState('')
  const [continuationImportErrors, setContinuationImportErrors] = useState<
    readonly ContinuationValidationError[]
  >([])
  const [clipboardStatus, setClipboardStatus] = useState<ClipboardStatus>()
  const [clipboardTarget, setClipboardTarget] = useState<ClipboardTarget>()
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isPortableProjectBusy, setIsPortableProjectBusy] = useState(false)
  const projectFileImportInFlight = useRef(false)
  const projectFileImportRequest = useRef(0)
  // Synchronous mirror of isSubmitting (same pattern as the in-flight
  // refs above): a quarantined-backup selection/confirm in the same
  // batch as submitting must see generation as in flight, not the
  // stale state, or the generated result would land on the recovered
  // project after confirm switches to it.
  const isSubmittingRef = useRef(false)
  const [draftFilePreview, setDraftFilePreview] = useState<Draft>()
  const draftFilePreviewRef = useRef<Draft | undefined>(undefined)
  const clearDraftFilePreview = () => {
    draftFilePreviewRef.current = undefined
    setDraftFilePreview(undefined)
    projectFileImportRequest.current += 1
  }
  const fileExportInFlight = useRef(false)
  const [isFileExporting, setIsFileExporting] = useState(false)
  const [fileExportFeedback, setFileExportFeedback] = useState<FileExportFeedback>()
  const [pendingQuarantinedImport, setPendingQuarantinedImport] =
    useState<PendingQuarantinedImport>()
  // Synchronous mirror of the pending preview, consumed on confirm/cancel
  // (same pattern as draftFilePreviewRef) so a stale double-click cannot
  // import the same backup twice or overwrite the success feedback.
  const pendingQuarantinedImportRef =
    useRef<PendingQuarantinedImport | undefined>(undefined)
  const fileExportFeedbackRef = useRef<HTMLParagraphElement>(null)
  // Quarantined-draft feedback is library-scoped, not tied to whichever
  // project happens to be active, so it stays visible across switches.
  const visibleFileExportFeedback =
    fileExportFeedback?.target === 'quarantined' ||
    fileExportFeedback?.projectId === projectStore?.activeProjectId
      ? fileExportFeedback
      : undefined

  useEffect(() => {
    fileExportFeedbackRef.current?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [visibleFileExportFeedback])

  // Persist in the same commit that renders the session. A passive effect
  // runs later for updates that land after an await (draft generation,
  // published-book fingerprinting, append preparation), leaving a window
  // where the result is on screen but storage still holds the previous
  // session; a reload or a read in that window loses or contradicts it.
  useLayoutEffect(() => {
    if (projectRepository && projectStore) {
      const nextStore = replaceProjectSession(
        projectStore,
        projectStore.activeProjectId,
        {
          spec,
          storyBible,
          agentPrompt,
          continuationPrompt,
          draft: result?.draft,
          publicationPreparation,
          targetPublishedBookId,
          basePublishedBookFingerprint,
          publishedAppendCandidate,
          lastContinuityReviewedSequence,
          continuityReviewBatch,
        },
      )
      projectRepository.save(nextStore)
      return
    }

    if (!sessionRepository) {
      return
    }

    if (
      !hasMeaningfulSession(
        spec,
        storyBible,
        agentPrompt,
        continuationPrompt,
        result?.draft,
        publicationPreparation,
        targetPublishedBookId,
        basePublishedBookFingerprint,
        publishedAppendCandidate,
        lastContinuityReviewedSequence,
        continuityReviewBatch,
      )
    ) {
      sessionRepository.clear()
      return
    }

    sessionRepository.save({
      spec,
      storyBible,
      agentPrompt,
      continuationPrompt,
      draft: result?.draft,
      publicationPreparation,
      targetPublishedBookId,
      basePublishedBookFingerprint,
      publishedAppendCandidate,
      lastContinuityReviewedSequence,
      continuityReviewBatch,
    })
  }, [
    agentPrompt,
    continuationPrompt,
    publicationPreparation,
    publishedAppendCandidate,
    basePublishedBookFingerprint,
    projectRepository,
    projectStore,
    result,
    sessionRepository,
    spec,
    storyBible,
    targetPublishedBookId,
    continuityReviewBatch,
    lastContinuityReviewedSequence,
  ])

  const currentSession = (): AuthoringSession => ({
    spec,
    storyBible,
    agentPrompt,
    continuationPrompt,
    draft: result?.draft,
    publicationPreparation,
    targetPublishedBookId,
    basePublishedBookFingerprint,
    publishedAppendCandidate,
    lastContinuityReviewedSequence,
    continuityReviewBatch,
  })

  const restoreProjectSession = (session: AuthoringSession) => {
    clearDraftFilePreview()
    setSpec(session.spec)
    setStoryBible(session.storyBible)
    setAgentPrompt(session.agentPrompt)
    setContinuationPrompt(session.continuationPrompt)
    setResult(
      session.draft
        ? {
            ok: true,
            draft: session.draft,
            quality: session.draft.quality,
            providerName: 'local-authoring-session',
            source: 'restored-session',
          }
        : undefined,
    )
    setPublicationPreparation(
      session.publicationPreparation ?? INITIAL_PUBLICATION_PREPARATION,
    )
    setTargetPublishedBookId(session.targetPublishedBookId)
    setBasePublishedBookFingerprint(session.basePublishedBookFingerprint)
    setPublishedBookSelection(session.targetPublishedBookId ?? '')
    setPublishedAppendCandidate(session.publishedAppendCandidate)
    setLastContinuityReviewedSequence(session.lastContinuityReviewedSequence ?? 0)
    setContinuityReviewBatch(session.continuityReviewBatch)
    setAppendBuildResult(
      session.publishedAppendCandidate
        ? restoredAppendBuildResult(session.publishedAppendCandidate)
        : undefined,
    )
    setQualityIsStale(false)
    setErrorMessage(undefined)
    setImportErrors([])
    setContinuationImportErrors([])
    setRawAgentDraft('')
    setRawContinuationJson('')
    setContinuationChapterCount(DEFAULT_CONTINUATION_CHAPTER_COUNT)
    setClipboardStatus(undefined)
    setClipboardTarget(undefined)
    // Quarantined-draft feedback is library-scoped (see
    // visibleFileExportFeedback): restoring another project's session
    // must not silently drop an already-shown quarantined alert/status,
    // while draft/project feedback belongs to the previous session.
    setFileExportFeedback((previous) =>
      previous?.target === 'quarantined' ? previous : undefined,
    )
  }

  const handleProjectSwitch = (nextProjectId: string) => {
    if (!projectRepository || !projectStore) {
      return
    }

    const currentStore = replaceProjectSession(
      projectStore,
      projectStore.activeProjectId,
      currentSession(),
    )
    const targetProject = currentStore.projects.find(
      (project) => project.projectId === nextProjectId,
    )
    if (!targetProject) {
      setProjectError('選擇的專案不存在，現有專案未變更。')
      return
    }

    const nextStore = withActiveProject(currentStore, nextProjectId)
    if (!projectRepository.save(nextStore)) {
      setProjectError('專案切換保存失敗，現有內容未變更。')
      return
    }
    setProjectStore(nextStore)
    setProjectName(targetProject.name)
    setProjectError(undefined)
    restoreProjectSession(targetProject.session)
  }

  const handleRenameProject = () => {
    if (!projectRepository || !projectStore) {
      return
    }
    const normalizedName = projectName.trim()
    if (normalizedName.length === 0) {
      setProjectError('Project name cannot be empty.')
      return
    }

    const currentStore = replaceProjectSession(
      projectStore,
      projectStore.activeProjectId,
      currentSession(),
    )
    const nextStore: AuthoringProjectStoreV1 = {
      ...currentStore,
      projects: currentStore.projects.map((project) =>
        project.projectId === currentStore.activeProjectId
          ? { ...project, name: normalizedName }
          : project,
      ),
    }
    if (!projectRepository.save(nextStore)) {
      setProjectError('專案重新命名保存失敗。')
      return
    }
    setProjectStore(nextStore)
    setProjectName(normalizedName)
    setProjectError(undefined)
  }

  const handleCreateProject = () => {
    if (!projectRepository || !projectStore) {
      return
    }

    const newSession = createEmptyAuthoringSession()
    const created = projectRepository.createProject(
      replaceProjectSession(
        projectStore,
        projectStore.activeProjectId,
        currentSession(),
      ),
      newProjectName,
      newSession,
    )
    if (!created.ok) {
      setProjectError(created.message)
      return
    }
    const newProject = created.store.projects[created.store.projects.length - 1]
    setProjectStore(created.store)
    setProjectName(newProject?.name ?? newProjectName.trim())
    setNewProjectName('Untitled Project')
    setProjectError(undefined)
    restoreProjectSession(newSession)
  }

  const handleExportProject = async () => {
    if (!projectRepository || !projectStore || !portableProjectFilePort || fileExportInFlight.current || isPortableProjectBusy) {
      return
    }
    const activeProject = getActiveProject(projectStore)
    const project = {
      ...activeProject,
      session: currentSession(),
    }
    const serialized = projectRepository.exportPortableProject(project)
    if (getPortableProjectByteLength(serialized) > MAX_PORTABLE_PROJECT_FILE_BYTES) {
      setFileExportFeedback({
        target: 'project', projectId: project.projectId, role: 'alert',
        message: 'This project is too large to export safely with the current portable-file limit.',
      })
      return
    }
    fileExportInFlight.current = true
    setIsFileExporting(true)
    setFileExportFeedback(undefined)
    try {
      const outcome = await portableProjectFilePort.download(
        buildPortableProjectFileName(project.name, project.projectId), serialized,
      )
      setFileExportFeedback({
        target: 'project', projectId: project.projectId, role: 'status',
        message: outcome ? describeFileExport(outcome) : '已開始匯出專案。',
      })
      setProjectError(undefined)
    } catch {
      setFileExportFeedback({
        target: 'project', projectId: project.projectId, role: 'alert', message: FILE_EXPORT_ERROR,
      })
    } finally {
      fileExportInFlight.current = false
      setIsFileExporting(false)
    }
  }

  const handleExportDraft = async () => {
    if (!result || isExportBlocked || fileExportInFlight.current || isPortableProjectBusy) return
    fileExportInFlight.current = true
    setIsFileExporting(true)
    setFileExportFeedback(undefined)
    const projectId = projectStore?.activeProjectId
    try {
      const outcome = await textFileExportPort.exportFile({
        filename: buildPortableProjectFileName(result.draft.title, 'draft').replace('innovative-novels-project-', 'innovative-novels-draft-'),
        content: exportDraftJson(result.draft), mimeType: 'application/json',
      })
      setFileExportFeedback({ target: 'draft', projectId, role: 'status', message: describeFileExport(outcome) })
    } catch {
      setFileExportFeedback({ target: 'draft', projectId, role: 'alert', message: FILE_EXPORT_ERROR })
    } finally {
      fileExportInFlight.current = false
      setIsFileExporting(false)
    }
  }

  const handleExportQuarantinedProjects = async () => {
    if (!projectRepository || !projectStore || fileExportInFlight.current || isPortableProjectBusy) return
    const projectId = projectStore.activeProjectId
    const serialized = projectRepository.exportQuarantinedProjects()
    if (!serialized) {
      setFileExportFeedback({
        target: 'quarantined', projectId, role: 'alert',
        message: '目前沒有可匯出的隔離草稿；本機資料未被刪除。',
      })
      return
    }
    fileExportInFlight.current = true
    setIsFileExporting(true)
    setFileExportFeedback(undefined)
    try {
      const outcome = await textFileExportPort.exportFile({
        filename: 'innovative-novels-quarantined-drafts.json',
        content: serialized, mimeType: 'application/json',
      })
      setFileExportFeedback({ target: 'quarantined', projectId, role: 'status', message: describeFileExport(outcome) })
    } catch {
      setFileExportFeedback({ target: 'quarantined', projectId, role: 'alert', message: FILE_EXPORT_ERROR })
    } finally {
      fileExportInFlight.current = false
      setIsFileExporting(false)
    }
  }

  const handleImportQuarantinedProjects = async (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const input = event.currentTarget
    const files = Array.from(input.files ?? [])
    input.value = ''
    if (!projectRepository || !projectStore || !portableProjectFilePort) return
    if (files.length === 0) return
    const projectId = projectStore.activeProjectId
    const fail = (message: string) =>
      setFileExportFeedback({ target: 'quarantined', projectId, role: 'alert', message })
    // Blocked selections must say so instead of silently dropping the
    // chosen file; guard on synchronous refs, not busy/submitting state.
    if (projectFileImportInFlight.current || fileExportInFlight.current || isSubmittingRef.current) {
      fail('目前有其他檔案處理或草稿產生進行中；未讀取所選備份，原有專案未變更，未刪除任何資料，請稍後再選擇。')
      return
    }
    // A pending preview (kept after a confirm failure for retry) must be
    // confirmed or cancelled first; selecting another backup must not
    // silently discard its retained backup text. Guard on the synchronous
    // ref (consumed by confirm/cancel), not state, so selecting right
    // after a cancel/confirm is not falsely blocked by stale state.
    if (pendingQuarantinedImportRef.current) {
      fail('已有待確認的再匯入預覽；請先重試確認或取消目前預覽，再選擇其他備份檔案。原有專案未變更，未刪除任何資料。')
      return
    }
    if (files.length !== 1 || !files[0]) {
      fail('請選擇一份隔離草稿備份 JSON 檔案；原有專案未變更。')
      return
    }
    if (files[0].size > MAX_PORTABLE_PROJECT_FILE_BYTES) {
      fail('JSON 檔案超過 15 MB，未匯入；原有專案未變更。')
      return
    }
    const fileName = files[0].name

    projectFileImportInFlight.current = true
    setIsPortableProjectBusy(true)
    setFileExportFeedback(undefined)
    try {
      // No shared request invalidation here: unlike a portable-project
      // import, this only builds a preview (confirm reloads the store),
      // so switching projects while the backup is being read must not
      // silently drop the preview or its error.
      const read = await portableProjectFilePort.read(files[0])
      if (!read.ok) {
        fail(read.message)
        return
      }
      const preview = projectRepository.previewQuarantinedImport(read.text)
      if (!preview.ok) {
        fail('無法再匯入隔離草稿備份，原有專案未變更。')
        return
      }
      // Preview only (with per-entry recoverability prediction): storage
      // is untouched until the user confirms.
      const pendingImport = { fileName, text: read.text, entries: preview.entries }
      pendingQuarantinedImportRef.current = pendingImport
      setPendingQuarantinedImport(pendingImport)
    } catch {
      fail('無法安全再匯入隔離草稿備份；原有專案未變更，請重試。')
    } finally {
      projectFileImportInFlight.current = false
      setIsPortableProjectBusy(false)
    }
  }

  const handleCancelQuarantinedImport = () => {
    if (!projectStore || !pendingQuarantinedImportRef.current) return
    pendingQuarantinedImportRef.current = undefined
    setPendingQuarantinedImport(undefined)
    setFileExportFeedback({
      target: 'quarantined',
      projectId: projectStore.activeProjectId,
      role: 'status',
      message: '已取消再匯入隔離草稿備份；原有專案未變更，未刪除任何資料。',
    })
  }

  const handleConfirmQuarantinedImport = () => {
    if (!projectRepository || !projectStore || !pendingQuarantinedImport) return
    const projectId = projectStore.activeProjectId
    const fail = (message: string) =>
      setFileExportFeedback({ target: 'quarantined', projectId, role: 'alert', message })
    const pending = pendingQuarantinedImport
    if (pendingQuarantinedImportRef.current !== pending) return
    // Synchronous refs, not stale busy/submitting state; a blocked
    // confirm keeps the preview and says so instead of silently
    // doing nothing.
    if (projectFileImportInFlight.current || fileExportInFlight.current || isSubmittingRef.current) {
      fail('目前有其他檔案處理或草稿產生進行中，未再匯入；預覽已保留，可稍後重試確認或取消。原有專案未變更，未刪除任何資料。')
      return
    }
    // Consume the preview synchronously so a stale second confirm cannot
    // import the same backup twice; restored below on any failure.
    pendingQuarantinedImportRef.current = undefined
    // Keep the preview (and its backup text) until the import actually
    // succeeds: on failure the user can retry or cancel without having
    // to re-select the file, and no data is lost either way.
    try {
      const loaded = projectRepository.load()
      if (!loaded.ok) {
        pendingQuarantinedImportRef.current = pending
        fail(`${loaded.message} 預覽已保留，可直接重試或取消。`)
        return
      }
      const imported = projectRepository.importQuarantinedProjects(
        loaded.store,
        pending.text,
      )
      if (!imported.ok) {
        pendingQuarantinedImportRef.current = pending
        fail('無法再匯入隔離草稿備份，原有專案未變更；預覽已保留，可直接重試或取消。')
        return
      }

      setPendingQuarantinedImport(undefined)
      setProjectStore(imported.store)
      const recovered = imported.store.projects.find(
        (project) => project.projectId === imported.importedProjectIds[0],
      )
      if (recovered) {
        // Same batch as setProjectStore so autosave cannot overwrite the
        // recovered session with the previously active project's session.
        setProjectName(recovered.name)
        // A pending draft-file preview is library-scoped file content,
        // not part of the previous session: restoring the recovered
        // session must not silently discard it (the user would have to
        // re-select the draft file), so retain it across the switch.
        const retainedDraftPreview = draftFilePreviewRef.current
        restoreProjectSession(recovered.session)
        if (retainedDraftPreview) {
          draftFilePreviewRef.current = retainedDraftPreview
          setDraftFilePreview(retainedDraftPreview)
        }
      }
      const reloaded = projectRepository.load()
      if (reloaded.ok) {
        setQuarantinedProjectCount(reloaded.quarantinedProjectCount ?? 0)
      }
      setProjectError(undefined)
      const recoveredCount = imported.importedProjectIds.length
      setFileExportFeedback({
        target: 'quarantined',
        projectId: imported.store.activeProjectId,
        role: 'status',
        message:
          recoveredCount > 0
            ? `已再匯入 ${recoveredCount} 個隔離草稿並加入專案庫${
                imported.stillQuarantinedCount > 0
                  ? `；另有 ${imported.stillQuarantinedCount} 個仍損壞，已保留隔離，未被刪除。`
                  : '。'
              }`
            : `備份中沒有可回復的草稿；${imported.stillQuarantinedCount} 個仍損壞，已保留隔離，未被刪除。`,
      })
    } catch {
      pendingQuarantinedImportRef.current = pending
      fail('無法安全再匯入隔離草稿備份；原有專案未變更，預覽已保留，可直接重試或取消。')
    }
  }

  const handleImportProject = async (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const input = event.currentTarget
    const files = Array.from(input.files ?? [])
    input.value = ''
    if (!projectRepository || !projectStore || !portableProjectFilePort) {
      return
    }
    if (files.length === 0) return
    // Synchronous refs, not stale busy/submitting state (same pattern as
    // the quarantined-backup selection): a selection in the same batch
    // as submitting must not start an import mid-generation, and a
    // blocked selection must say so instead of silently dropping the
    // chosen file. The existing preview is kept until a new selection
    // is actually read (clearDraftFilePreview below).
    if (projectFileImportInFlight.current || fileExportInFlight.current || isSubmittingRef.current) {
      setProjectError('目前有其他檔案處理或草稿產生進行中；未讀取所選檔案，原有作品保留，請稍後再選擇。')
      return
    }
    clearDraftFilePreview()
    setProjectError(undefined)
    if (files.length !== 1 || !files[0]) {
      setProjectError('Please select exactly one project or draft JSON file.')
      return
    }
    if (files[0].size > MAX_PORTABLE_PROJECT_FILE_BYTES) {
      setProjectError('JSON 檔案超過 15 MB，未匯入；原有作品保留。')
      return
    }

    projectFileImportInFlight.current = true
    const request = projectFileImportRequest.current
    setIsPortableProjectBusy(true)
    setProjectError(undefined)
    try {
      const read = await portableProjectFilePort.read(files[0])
      if (request !== projectFileImportRequest.current) return
      if (!read.ok) {
        setProjectError(read.message)
        return
      }

      const prepared = prepareDraftFileRestore(read.text)
      if (prepared.kind === 'error') {
        setProjectError(prepared.message)
        return
      }
      if (prepared.kind === 'draft') {
        draftFilePreviewRef.current = prepared.draft
        setDraftFilePreview(prepared.draft)
        return
      }
      const loaded = projectRepository.load()
      if (!loaded.ok) {
        setProjectError(loaded.message)
        return
      }
      const imported = projectRepository.importPortableProject(
        loaded.store,
        read.text,
      )
      if (!imported.ok) {
        setProjectError(imported.message)
        return
      }

      const importedProject = imported.store.projects.find(
        (project) => project.projectId === imported.importedProjectId,
      )
      if (!importedProject) {
        setProjectError('The imported project could not be found after saving.')
        return
      }
      setProjectStore(imported.store)
      setProjectName(importedProject.name)
      restoreProjectSession(importedProject.session)
      setProjectError(undefined)
    } catch {
      if (request === projectFileImportRequest.current) {
        setProjectError('The imported project could not be loaded safely. Existing projects were not changed.')
      }
    } finally {
      projectFileImportInFlight.current = false
      setIsPortableProjectBusy(false)
    }
  }

  const handleConfirmDraftFileRestore = () => {
    const draft = draftFilePreviewRef.current
    if (!draft || !projectRepository || !projectStore) return
    // Synchronous refs, not stale busy/submitting state (same pattern as
    // the quarantined re-import confirm): a blocked confirm keeps the
    // preview and says so instead of silently doing nothing, and a
    // confirm in the same batch as submitting must not import while
    // generation is in flight.
    if (projectFileImportInFlight.current || fileExportInFlight.current || isSubmittingRef.current) {
      setProjectError('目前有其他檔案處理或草稿產生進行中，未匯入；草稿預覽已保留，可稍後重試確認或取消。原有作品保留。')
      return
    }
    // Consume the preview synchronously so two clicks before React renders save only once;
    // restored below on any failure so the user can retry without re-selecting the file.
    draftFilePreviewRef.current = undefined
    try {
      const loaded = projectRepository.load()
      if (!loaded.ok) {
        draftFilePreviewRef.current = draft
        setProjectError(`${loaded.message} 草稿預覽已保留，可直接重試或取消。`)
        return
      }
      const session: AuthoringSession = {
        ...createEmptyAuthoringSession(),
        spec: { ...INITIAL_SPEC, genre: draft.categoryLabel, titleHint: draft.title },
        draft,
      }
      const created = projectRepository.createProject(loaded.store, draft.title, session, { requirePersistence: true })
      if (!created.ok) {
        draftFilePreviewRef.current = draft
        setProjectError(`無法另存匯入專案：${created.message} 原有作品保留；草稿預覽已保留，可直接重試或取消。`)
        return
      }
      const imported = getActiveProject(created.store)
      setProjectStore(created.store)
      setProjectName(imported.name)
      restoreProjectSession(imported.session)
      setProjectError(undefined)
    } catch {
      draftFilePreviewRef.current = draft
      setProjectError('無法安全保存匯入專案；原有作品保留，草稿預覽已保留，可直接重試或取消。')
    }
  }

  const currentQuality = result
    ? evaluateDraftQuality(result.draft)
    : undefined
  const isExportBlocked = Boolean(currentQuality?.hardFailures.length)
  const publicationCandidate = result
    ? buildPublicationCandidate(
        result.draft,
        publicationPreparation,
        productionBooks.map(({ book, chapters }) => ({
          bookId: book.id as string,
          chapterIds: chapters.map((chapter) => chapter.id as string),
        })),
      )
    : undefined
  const selectedPublishedBook = productionBooks.find(
    ({ book }) => (book.id as string) === targetPublishedBookId,
  )
  const continuationSelectionBook = productionBooks.find(
    ({ book }) => (book.id as string) === publishedBookSelection,
  )
  const publishedBookSnapshot = selectedPublishedBook
    ? snapshotForPublishedBook(
        selectedPublishedBook,
        productionChapterProse ?? (() => undefined),
      )
    : undefined
  const allProductionChapterIds = productionBooks.flatMap(({ chapters }) =>
    chapters.map((chapter) => chapter.id as string),
  )
  const displayedAppendResult =
    appendBuildResult ??
    (publishedAppendCandidate
      ? restoredAppendBuildResult(publishedAppendCandidate)
      : undefined)

  useEffect(() => {
    if (
      !publishedAppendCandidate ||
      !result ||
      !targetPublishedBookId ||
      !publishedBookSnapshot
    ) {
      return
    }

    let cancelled = false
    void isPublishedAppendCandidateCurrent(
      publishedAppendCandidate,
      result.draft,
      targetPublishedBookId,
      publishedBookSnapshot,
    )
      .then((isCurrent) => {
        if (!isCurrent && !cancelled) {
          setPublishedAppendCandidate(undefined)
          setAppendBuildResult(undefined)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPublishedAppendCandidate(undefined)
          setAppendBuildResult(undefined)
        }
      })

    return () => {
      cancelled = true
    }
  }, [
    productionBooks,
    productionChapterProse,
    publishedAppendCandidate,
    publishedBookSnapshot,
    result,
    targetPublishedBookId,
  ])

  const hasPublicationPreparationInput =
    publicationPreparation.publicationSlug.trim().length > 0 ||
    publicationPreparation.authorName.trim().length > 0 ||
    publicationPreparation.description.trim().length > 0 ||
    publicationPreparation.catalogSequence !== undefined

  const updateCurrentDraft = (edit: (draft: GeneratedDraft) => GeneratedDraft) => {
    setResult((current) => {
      if (!current) {
        return current
      }

      const nextGeneratedDraft = edit(current.draft)
      const nextDraft = withQuality(nextGeneratedDraft, current.draft.quality)
      setLastContinuityReviewedSequence((checkpoint) =>
        advanceContinuityCheckpointAfterDraftEdit(
          current.draft,
          nextDraft,
          checkpoint,
        ),
      )
      setContinuityReviewBatch((batch) =>
        batch && isContinuityReviewDraftRangeChanged(batch, current.draft, nextDraft)
          ? { ...batch, status: 'STALE' }
          : batch,
      )
      return {
        ...current,
        draft: nextDraft,
      }
    })
    setPublishedAppendCandidate(undefined)
    setAppendBuildResult(undefined)
    setContinuationPrompt(undefined)
    setContinuationImportErrors([])
    setQualityIsStale(true)
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!previewGenerationAvailable || isSubmittingRef.current) {
      return
    }
    isSubmittingRef.current = true
    setIsSubmitting(true)
    setErrorMessage(undefined)
    setImportErrors([])
    setContinuationImportErrors([])
    setContinuationPrompt(undefined)

    try {
      const nextResult = await gatewayClient.generateDraft(spec)
      if (!nextResult.ok) {
        setErrorMessage(
          nextResult.errors?.map((error) => error.message).join(' ') ??
            nextResult.message,
        )
        return
      }

      setResult({ ...nextResult, source: 'gateway' })
      setStoryBible(createEmptyStoryBible())
      setLastContinuityReviewedSequence(0)
      setContinuityReviewBatch(undefined)
      setPublishedAppendCandidate(undefined)
      setAppendBuildResult(undefined)
      setQualityIsStale(false)
    } catch {
      setErrorMessage('創作預覽暫時無法處理。')
    } finally {
      isSubmittingRef.current = false
      setIsSubmitting(false)
    }
  }

  const handleGeneratePrompt = () => {
    const validationErrors = validateAuthoringSpec(spec)
    if (validationErrors.length > 0) {
      setErrorMessage(validationErrors.map((error) => error.message).join(' '))
      return
    }

    setAgentPrompt(buildAgentPrompt(spec, storyBible))
    setClipboardStatus(undefined)
    setClipboardTarget(undefined)
    setErrorMessage(undefined)
    setImportErrors([])
  }

  const handleGenerateContinuationPrompt = () => {
    if (!result) {
      return
    }

    const continuation = buildContinuationPrompt(
      result.draft,
      spec,
      continuationChapterCount,
      storyBible,
    )
    if (!continuation.ok) {
      setErrorMessage(continuation.message)
      return
    }

    setContinuationPrompt(continuation.prompt)
    setClipboardStatus(undefined)
    setClipboardTarget(undefined)
    setErrorMessage(undefined)
    setContinuationImportErrors([])
  }

  const handleCopy = async (text: string, target: ClipboardTarget) => {
    setClipboardTarget(target)
    setClipboardStatus('copying')
    try {
      if (!clipboardPort) {
        throw new Error('Clipboard capability unavailable.')
      }
      await clipboardPort.writeText(text)
      setClipboardStatus('copied')
    } catch {
      setClipboardStatus('failed')
    }
  }

  const handleImportDraft = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setErrorMessage(undefined)

    const imported = importAgentDraft(rawAgentDraft)
    if (!imported.ok) {
      setImportErrors(imported.errors)
      return
    }

    setImportErrors([])
    setContinuationImportErrors([])
    setContinuationPrompt(undefined)
    setStoryBible(createEmptyStoryBible())
    setLastContinuityReviewedSequence(0)
    setContinuityReviewBatch(undefined)
    setPublishedAppendCandidate(undefined)
    setAppendBuildResult(undefined)
    setResult({
      ok: true,
      draft: imported.draft,
      quality: imported.quality,
      providerName: 'external-agent-import',
      source: 'agent-import',
    })
    setQualityIsStale(false)
  }

  const handleImportContinuation = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!result) {
      return
    }

    setErrorMessage(undefined)
    const imported = importContinuation(
      result.draft,
      rawContinuationJson,
      continuationChapterCount,
    )
    if (!imported.ok) {
      setContinuationImportErrors(imported.errors)
      return
    }

    setContinuationImportErrors([])
    setContinuationPrompt(undefined)
    setPublishedAppendCandidate(undefined)
    setAppendBuildResult(undefined)
    setRawContinuationJson('')
    setResult((current) =>
      current
        ? {
            ...current,
            draft: imported.draft,
            quality: imported.draft.quality,
            source: 'continuation-import',
          }
        : current,
    )
    setQualityIsStale(true)
  }

  const handleRecheckQuality = () => {
    if (!result) {
      return
    }

    const quality = evaluateDraftQuality(result.draft)
    setPublishedAppendCandidate(undefined)
    setAppendBuildResult(undefined)
    setResult((current) =>
      current
        ? {
            ...current,
            draft: withQuality(current.draft, quality),
            quality,
          }
        : current,
    )
    setQualityIsStale(false)
  }

  const handleClearSession = () => {
    clearDraftFilePreview()
    if (projectRepository && projectStore) {
      const emptySession = createEmptyAuthoringSession()
      const nextStore = replaceProjectSession(
        projectStore,
        projectStore.activeProjectId,
        emptySession,
      )
      if (!projectRepository.save(nextStore)) {
        setProjectError('目前專案無法清除，原有內容未變更。')
        return
      }
      setProjectStore(nextStore)
      restoreProjectSession(emptySession)
      return
    }

    sessionRepository?.clear()
    setSpec(INITIAL_SPEC)
    setStoryBible(createEmptyStoryBible())
    setLastContinuityReviewedSequence(0)
    setContinuityReviewBatch(undefined)
    setAgentPrompt(undefined)
    setContinuationPrompt(undefined)
    setResult(undefined)
    setPublicationPreparation(INITIAL_PUBLICATION_PREPARATION)
    setTargetPublishedBookId(undefined)
    setBasePublishedBookFingerprint(undefined)
    setPublishedBookSelection('')
    setPublishedAppendCandidate(undefined)
    setAppendBuildResult(undefined)
    setQualityIsStale(false)
    setErrorMessage(undefined)
    setImportErrors([])
    setRawAgentDraft('')
    setRawContinuationJson('')
    setContinuationImportErrors([])
    setContinuationChapterCount(DEFAULT_CONTINUATION_CHAPTER_COUNT)
    setClipboardStatus(undefined)
    setClipboardTarget(undefined)
    setFileExportFeedback(undefined)
  }

  const handleContinuePublishedBook = async () => {
    setErrorMessage(undefined)
    setImportErrors([])
    setContinuationImportErrors([])

    if (!continuationSelectionBook) {
      setErrorMessage('請先選擇要開始續寫的 published book。')
      return
    }

    const snapshot = snapshotForPublishedBook(
      continuationSelectionBook,
      productionChapterProse ?? (() => undefined),
    )
    if (!snapshot) {
      setErrorMessage(
        'PUBLISHED_BOOK_MALFORMED: published book 缺少有效的 catalog metadata，無法開始續寫。',
      )
      return
    }

    const converted = buildPublishedBookContinuationDraft(snapshot)
    if (!converted.ok) {
      setErrorMessage(converted.issue.message)
      return
    }

    const nextSpec: AuthoringSpec = {
      ...INITIAL_SPEC,
      premise: continuationSelectionBook.description,
      genre: continuationSelectionBook.book.categoryLabel,
      titleHint: continuationSelectionBook.book.title,
    }
    const hasMateriallyDifferentSession =
      hasMeaningfulSession(
        spec,
        storyBible,
        agentPrompt,
        continuationPrompt,
        result?.draft,
        publicationPreparation,
        targetPublishedBookId,
        basePublishedBookFingerprint,
        publishedAppendCandidate,
        lastContinuityReviewedSequence,
        continuityReviewBatch,
      ) &&
      (targetPublishedBookId !== (continuationSelectionBook.book.id as string) ||
        !draftsHaveSameContent(result?.draft, converted.draft) ||
        JSON.stringify(spec) !== JSON.stringify(nextSpec) ||
        hasStoryBibleContent(storyBible) ||
        Boolean(agentPrompt) ||
        Boolean(continuationPrompt) ||
        hasPublicationPreparationInput ||
        Boolean(publishedAppendCandidate) ||
        lastContinuityReviewedSequence > 0 ||
        Boolean(continuityReviewBatch))

    if (
      hasMateriallyDifferentSession &&
      !window.confirm(
        '目前已有 Authoring Draft 或 session。開始此 published book continuation 會取代它，是否繼續？',
      )
    ) {
      return
    }

    let baseFingerprint: string
    try {
      baseFingerprint = await fingerprintPublishedBook(snapshot)
    } catch {
      setErrorMessage('無法建立 published book 的 deterministic base fingerprint。')
      return
    }

    setSpec(nextSpec)
    setStoryBible(createEmptyStoryBible())
    setLastContinuityReviewedSequence(0)
    setContinuityReviewBatch(undefined)
    setAgentPrompt(undefined)
    setContinuationPrompt(undefined)
    setRawAgentDraft('')
    setRawContinuationJson('')
    setContinuationImportErrors([])
    setImportErrors([])
    setPublicationPreparation(INITIAL_PUBLICATION_PREPARATION)
    setTargetPublishedBookId(continuationSelectionBook.book.id as string)
    setBasePublishedBookFingerprint(baseFingerprint)
    setPublishedAppendCandidate(undefined)
    setAppendBuildResult(undefined)
    setResult({
      ok: true,
      draft: converted.draft,
      quality: converted.draft.quality,
      providerName: 'published-book-continuation',
      source: 'published-book-import',
    })
    setQualityIsStale(true)
  }

  const handlePrepareAppend = async () => {
    if (!result) {
      return
    }

    setIsPreparingAppend(true)
    setErrorMessage(undefined)
    setPublishedAppendCandidate(undefined)
    setAppendBuildResult(undefined)
    try {
      const buildResult = await buildPublishedAppendCandidate({
        draft: result.draft,
        targetPublishedBookId,
        publishedBook: publishedBookSnapshot,
        allProductionChapterIds,
        validateProductionFixture,
      })
      setAppendBuildResult(buildResult)
      setPublishedAppendCandidate(buildResult.candidate)
    } finally {
      setIsPreparingAppend(false)
    }
  }

  if (projectMode && (!projectLoad?.ok || !projectStore)) {
    return (
      <section aria-labelledby="authoring-project-error-heading" className="authoring-screen">
        <h1 id="authoring-project-error-heading" className="screen-heading">
          Authoring Projects
        </h1>
        <p className="authoring-error" role="alert">
          {projectError ?? 'Authoring project library could not be loaded safely.'}
        </p>
        <button className="button-secondary" onClick={onBack} type="button">
          返回閱讀目錄
        </button>
      </section>
    )
  }

  const exportFeedback = visibleFileExportFeedback && (
    <p
      aria-atomic="true"
      className={`authoring-file-export-feedback${visibleFileExportFeedback.role === 'alert' ? ' authoring-error' : ''}`}
      id={`authoring-${visibleFileExportFeedback.target}-export-feedback`}
      ref={fileExportFeedbackRef}
      role={visibleFileExportFeedback.role}
    >
      {visibleFileExportFeedback.message}
    </p>
  )

  return (
    <section aria-labelledby="authoring-heading" className="authoring-screen">
      <div className="actions authoring-navigation">
        <button className="button-secondary" onClick={onBack} type="button">
          返回閱讀目錄
        </button>
        <button
          className="button-secondary"
          onClick={handleClearSession}
          type="button"
        >
          Clear Draft / Start New
        </button>
      </div>

      {projectMode && projectStore && (
        <section aria-labelledby="authoring-project-library-heading" className="agent-exchange-panel">
          <h2 id="authoring-project-library-heading">Authoring Projects</h2>
          {quarantinedProjectCount > 0 && (
            <p className="authoring-error" role="alert">
              有 {quarantinedProjectCount}{' '}
              個損壞的草稿專案無法開啟，已隔離保留於本機儲存中，未被刪除；其他專案可正常使用。
            </p>
          )}
          {(quarantinedProjectCount > 0 || portableProjectFilePort) && (
            <div aria-label="隔離草稿備份" className="authoring-file-export" role="group">
              {visibleFileExportFeedback?.target === 'quarantined' && exportFeedback}
              {quarantinedProjectCount > 0 && (
                <button
                  aria-describedby={visibleFileExportFeedback?.target === 'quarantined' ? 'authoring-quarantined-export-feedback' : undefined}
                  disabled={isPortableProjectBusy || isFileExporting}
                  onClick={() => void handleExportQuarantinedProjects()}
                  type="button"
                >
                  匯出隔離草稿備份 JSON
                </button>
              )}
              {portableProjectFilePort && (
                <label className="button-secondary" htmlFor="quarantined-project-file">
                  匯入隔離草稿備份 JSON
                  <input
                    accept={JSON_FILE_ACCEPT}
                    aria-describedby={visibleFileExportFeedback?.target === 'quarantined' ? 'authoring-quarantined-export-feedback' : undefined}
                    aria-label="匯入隔離草稿備份檔案"
                    disabled={isPortableProjectBusy || isFileExporting || isSubmitting || pendingQuarantinedImport !== undefined}
                    id="quarantined-project-file"
                    onChange={(event) => void handleImportQuarantinedProjects(event)}
                    type="file"
                  />
                </label>
              )}
              {pendingQuarantinedImport && (
                <div aria-label="隔離草稿再匯入預覽" role="group">
                  <p role="status">
                    預覽：{pendingQuarantinedImport.fileName} 共{' '}
                    {pendingQuarantinedImport.entries.length}{' '}
                    個隔離草稿（
                    {pendingQuarantinedImport.entries
                      .map(
                        (entry) =>
                          `${entry.name}（${entry.recoverable ? '預判可回復' : '預判仍損壞'}）`,
                      )
                      .join('、')}
                    ）；預判{' '}
                    {
                      pendingQuarantinedImport.entries.filter(
                        (entry) => entry.recoverable,
                      ).length
                    }{' '}
                    個可回復、
                    {
                      pendingQuarantinedImport.entries.filter(
                        (entry) => !entry.recoverable,
                      ).length
                    }{' '}
                    個仍損壞。尚未寫入；確認後可回復者加入專案庫，仍損壞者保留隔離，未被刪除。
                  </p>
                  <button
                    disabled={isPortableProjectBusy || isFileExporting || isSubmitting}
                    onClick={handleConfirmQuarantinedImport}
                    type="button"
                  >
                    確認再匯入隔離草稿
                  </button>
                  <button
                    disabled={isPortableProjectBusy || isFileExporting || isSubmitting}
                    onClick={handleCancelQuarantinedImport}
                    type="button"
                  >
                    取消再匯入
                  </button>
                </div>
              )}
            </div>
          )}
          <label className="authoring-field" htmlFor="authoring-current-project">
            Current Project
            <select
              aria-label="Current Project"
              id="authoring-current-project"
              onChange={(event) => handleProjectSwitch(event.target.value)}
              value={projectStore.activeProjectId}
            >
              {projectStore.projects.map((project) => (
                <option key={project.projectId} value={project.projectId}>
                  {project.name}
                </option>
              ))}
            </select>
          </label>
          <label className="authoring-field" htmlFor="authoring-project-name">
            Project name
            <input
              aria-label="Project name"
              id="authoring-project-name"
              onChange={(event) => setProjectName(event.target.value)}
              value={projectName}
            />
          </label>
          <button onClick={handleRenameProject} type="button">
            Rename Project
          </button>
          <label className="authoring-field" htmlFor="authoring-new-project-name">
            New project name
            <input
              aria-label="New project name"
              id="authoring-new-project-name"
              onChange={(event) => setNewProjectName(event.target.value)}
              value={newProjectName}
            />
          </label>
          <button onClick={handleCreateProject} type="button">
            New Project
          </button>
          {portableProjectFilePort && (
            <div className="actions authoring-file-export-actions">
              <div aria-label="專案檔案匯出" className="authoring-file-export" role="group">
                {visibleFileExportFeedback?.target === 'project' && exportFeedback}
                <button
                  aria-describedby={visibleFileExportFeedback?.target === 'project' ? 'authoring-project-export-feedback' : undefined}
                  disabled={isPortableProjectBusy || isFileExporting}
                  onClick={() => void handleExportProject()}
                  type="button"
                >
                  Export Current Project
                </button>
              </div>
              <label className="button-secondary" htmlFor="portable-project-file">
                Import Project / Draft JSON
                <input
                  accept={JSON_FILE_ACCEPT}
                  aria-label="Import Project file"
                  disabled={isPortableProjectBusy || isFileExporting || isSubmitting}
                  id="portable-project-file"
                  onChange={(event) => void handleImportProject(event)}
                  type="file"
                />
              </label>
            </div>
          )}
          {portableProjectFilePort && (
            <p>可選擇完整專案或匯出的草稿 JSON。草稿先預覽，確認後另存新專案；原有作品保留。</p>
          )}
          {draftFilePreview && (
            <section aria-labelledby="draft-file-preview-heading" className="draft-file-import-preview" role="region">
              <h3 id="draft-file-preview-heading">草稿 JSON 還原預覽</h3>
              <p><strong>{draftFilePreview.title}</strong></p>
              <p>{draftFilePreview.categoryLabel} · 共 {draftFilePreview.chapters.length} 章。確認後會完整另存；以下顯示前 6 章的正文摘要。</p>
              <ol>
                {draftFilePreview.chapters.slice(0, 6).map((chapter) => (
                  <li key={chapter.sequence}>
                    <strong>{chapter.title}</strong>
                    <p>{chapter.prose[0]?.slice(0, 200)}</p>
                  </li>
                ))}
              </ol>
              <div className="actions">
                <button disabled={isPortableProjectBusy || isFileExporting || isSubmitting} onClick={handleConfirmDraftFileRestore} type="button">確認另存新專案</button>
                <button className="button-secondary" onClick={() => { clearDraftFilePreview(); setProjectError(undefined) }} type="button">取消匯入</button>
              </div>
            </section>
          )}
          {projectError && (
            <p className="authoring-error" role="alert">
              {projectError}
            </p>
          )}
        </section>
      )}

      <p className="eyebrow">Authoring Foundation</p>
      <h1 className="screen-heading" id="authoring-heading">
        AI 創作預覽
      </h1>
      <p className="screen-copy">
        輸入一份創作規格，產生可交給外部 Agent 的提示，匯入結構化 JSON，
        並在本地編輯、檢查與匯出尚未發佈的草稿。
      </p>
      <p className="authoring-provider-note" role="status">
        {previewProviderName
          ? `已設定本機模型 ${previewProviderName}；服務可用性將於生成時確認。`
          : 'Draft provider / AI provider not connected'}
      </p>
      {!previewGenerationAvailable && (
        <p className="authoring-provider-note" role="status">
          尚未接通本機 AI backend；草稿預覽目前不可用。請匯入草稿，再使用本地編輯、檢查與匯出功能。
        </p>
      )}

      {productionBooks.length > 0 && (
        <section
          aria-labelledby="published-book-continuation-heading"
          className="agent-exchange-panel"
        >
          <h2 id="published-book-continuation-heading">
            Continue Published Book
          </h2>
          <p>
            從目前 production 的完整章節建立本地 Authoring Draft；不會修改或發佈 production。
          </p>
          <label className="authoring-field" htmlFor="published-book-selection">
            Published Book
            <select
              id="published-book-selection"
              onChange={(event) => setPublishedBookSelection(event.target.value)}
              value={publishedBookSelection}
            >
              <option value="">選擇要續寫的書</option>
              {productionBooks.map(({ book, chapters }) => (
                <option key={book.id} value={book.id}>
                  {book.title}（已出版 {chapters.length} 章）
                </option>
              ))}
            </select>
          </label>
          {continuationSelectionBook && (
            <p className="authoring-draft-status" role="status">
              將載入「{continuationSelectionBook.book.title}」的{' '}
              {continuationSelectionBook.chapters.length} 章；既有章節正文與順序會完整保留。
            </p>
          )}
          <button
            disabled={!continuationSelectionBook}
            onClick={() => void handleContinuePublishedBook()}
            type="button"
          >
            Continue Published Book
          </button>
          {basePublishedBookFingerprint && targetPublishedBookId && (
            <p className="authoring-provider-note" role="status">
              Base fingerprint captured for {targetPublishedBookId}：{basePublishedBookFingerprint}
            </p>
          )}
        </section>
      )}

      <form className="authoring-form" onSubmit={handleSubmit}>
        <label className="authoring-field" htmlFor="authoring-premise">
          故事前提
          <textarea
            id="authoring-premise"
            onChange={(event) =>
              setSpec((current) => ({
                ...current,
                premise: event.target.value,
              }))
            }
            placeholder="例如：一名守夜人發現城市的鐘每天少響一聲。"
            value={spec.premise}
          />
        </label>

        <label className="authoring-field" htmlFor="authoring-genre">
          故事分類
          <input
            id="authoring-genre"
            onChange={(event) =>
              setSpec((current) => ({
                ...current,
                genre: event.target.value,
              }))
            }
            value={spec.genre}
          />
        </label>

        <label className="authoring-field" htmlFor="authoring-title-hint">
          工作標題提示（選填）
          <input
            id="authoring-title-hint"
            onChange={(event) =>
              setSpec((current) => ({
                ...current,
                titleHint: event.target.value,
              }))
            }
            value={spec.titleHint ?? ''}
          />
        </label>

        <label className="authoring-field" htmlFor="authoring-instructions">
          額外創作指示（選填）
          <textarea
            id="authoring-instructions"
            onChange={(event) =>
              setSpec((current) => ({
                ...current,
                instructions: event.target.value,
              }))
            }
            value={spec.instructions ?? ''}
          />
        </label>

        <label className="authoring-field" htmlFor="authoring-chapter-count">
          預覽章節數（1–6）
          <input
            id="authoring-chapter-count"
            max={6}
            min={1}
            onChange={(event) =>
              setSpec((current) => ({
                ...current,
                requestedChapterCount:
                  event.target.value.length > 0
                    ? Number(event.target.value)
                    : undefined,
              }))
            }
            type="number"
            value={spec.requestedChapterCount ?? ''}
          />
        </label>

        <div className="actions authoring-form-actions">
          <button onClick={handleGeneratePrompt} type="button">
            Generate Agent Prompt
          </button>
          <button disabled={isSubmitting || !previewGenerationAvailable} type="submit">
            {isSubmitting ? '產生中…' : '產生草稿預覽'}
          </button>
        </div>
      </form>

      <StoryBibleEditor
        onChange={(nextStoryBible) => {
          setStoryBible(nextStoryBible)
          setContinuityReviewBatch((batch) =>
            batch ? { ...batch, status: 'STALE' } : batch,
          )
          setAgentPrompt(undefined)
          setContinuationPrompt(undefined)
          setClipboardStatus(undefined)
          setClipboardTarget(undefined)
        }}
        storyBible={storyBible}
      />

      <ContinuityReviewPanel
        batch={continuityReviewBatch}
        checkpoint={lastContinuityReviewedSequence}
        clipboardPort={clipboardPort}
        draft={result?.draft}
        onApply={(nextStoryBible, nextBatch) => {
          setStoryBible(nextStoryBible)
          setContinuityReviewBatch(nextBatch)
          setAgentPrompt(undefined)
          setContinuationPrompt(undefined)
          setClipboardStatus(undefined)
          setClipboardTarget(undefined)
        }}
        onBatchChange={setContinuityReviewBatch}
        onComplete={(nextCheckpoint) => {
          setLastContinuityReviewedSequence(nextCheckpoint)
          setContinuityReviewBatch(undefined)
        }}
        projectId={projectStore?.activeProjectId}
        spec={spec}
        storyBible={storyBible}
      />

      {errorMessage && (
        <p className="authoring-error" role="alert">
          {errorMessage}
        </p>
      )}

      {agentPrompt && (
        <section aria-labelledby="agent-prompt-heading" className="agent-exchange-panel">
          <h2 id="agent-prompt-heading">Agent Prompt</h2>
          <p>
            請將下方提示貼給任一 capable external Agent，要求對方只回傳 raw JSON。
          </p>
          <label className="authoring-field" htmlFor="agent-prompt-output">
            Generated Agent Prompt
            <textarea
              aria-label="Generated Agent Prompt"
              id="agent-prompt-output"
              readOnly
              value={agentPrompt}
            />
          </label>
          <div className="actions">
            <button
              disabled={clipboardStatus === 'copying'}
              onClick={() => void handleCopy(agentPrompt, 'prompt')}
              type="button"
            >
              Copy Agent Prompt
            </button>
            {clipboardStatus === 'copied' && clipboardTarget === 'prompt' && (
              <p className="authoring-copy-status" role="status">
                Prompt copied.
              </p>
            )}
            {clipboardStatus === 'failed' && clipboardTarget === 'prompt' && (
              <p className="authoring-error" role="alert">
                無法自動複製，請選取下方提示文字手動複製。
              </p>
            )}
          </div>
        </section>
      )}

      <section aria-labelledby="agent-import-heading" className="agent-exchange-panel">
        <h2 id="agent-import-heading">Structured Draft Import</h2>
        <p>
          將外部 Agent 的完整回應貼上。V1 只接受 raw JSON object；不要貼上說明文字或 Markdown code fence。
        </p>
        {projectRepository && portableProjectFilePort && (
          <p>此處會替換目前草稿與故事設定。還原備份請使用上方 Import Project / Draft JSON，先預覽再另存新專案。</p>
        )}
        <form onSubmit={handleImportDraft}>
          <label className="authoring-field" htmlFor="agent-draft-json">
            Raw Agent JSON
            <textarea
              aria-label="Raw Agent JSON"
              id="agent-draft-json"
              onChange={(event) => setRawAgentDraft(event.target.value)}
              placeholder={'{"title":"小說名稱","genre":"類型","chapters":[]}' }
              value={rawAgentDraft}
            />
          </label>
          <button type="submit">Import Structured Draft</button>
        </form>
        {importErrors.length > 0 && (
          <div className="authoring-error" role="alert">
            <p>Import validation failed. The previous accepted Draft was preserved.</p>
            <ul>
              {importErrors.map((error, index) => (
                <li key={`${error.code}-${error.path ?? index}`}>
                  {error.message}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {result && currentQuality && (
        <section aria-labelledby="draft-preview-heading" className="draft-preview">
          <div className="draft-preview-header">
            <div>
              <p className="authoring-draft-status">DRAFT / NOT PUBLISHED</p>
              <p className="authoring-provider-note">
                {result.source === 'agent-import'
                  ? '來源：外部 Agent JSON（本地匯入）'
                  : result.source === 'continuation-import'
                    ? '來源：外部 Continuation JSON（本地附加）'
                  : result.source === 'published-book-import'
                    ? '來源：published production book（本地續寫 Draft）'
                  : result.source === 'restored-session'
                    ? '來源：本地 authoring session restore'
                    : `Provider: ${result.providerName}`}
              </p>
            </div>
            <div>
              <p className="authoring-quality-status" role="status">
                品質檢查：{qualityIsStale ? 'STALE' : result.draft.quality.status}
              </p>
              <p className="authoring-quality-status">
                驗證狀態：{currentQuality.hardFailures.length === 0 ? 'PASS' : 'FAIL'}
              </p>
              {qualityIsStale && (
                <p className="authoring-quality-stale" role="status">
                  草稿已變更，品質結果需要重新檢查。
                </p>
              )}
            </div>
          </div>

          <h2 id="draft-preview-heading">{result.draft.title}</h2>
          <p className="authoring-category">
            分類：{result.draft.categoryLabel}
          </p>
          <div className="authoring-draft-fields">
            <label className="authoring-field" htmlFor="draft-title">
              草稿標題
              <input
                aria-describedby="draft-validation-feedback"
                aria-invalid={currentQuality.hardFailures.some(
                  (issue) => issue.code === 'TITLE_REQUIRED',
                )}
                id="draft-title"
                onChange={(event) =>
                  updateCurrentDraft((draft) =>
                    updateDraftMetadata(draft, { title: event.target.value }),
                  )
                }
                value={result.draft.title}
              />
            </label>
            <label className="authoring-field" htmlFor="draft-genre">
              草稿分類／Genre
              <input
                aria-describedby="draft-validation-feedback"
                aria-invalid={currentQuality.hardFailures.some(
                  (issue) => issue.code === 'CATEGORY_REQUIRED',
                )}
                id="draft-genre"
                onChange={(event) =>
                  updateCurrentDraft((draft) =>
                    updateDraftMetadata(draft, {
                      categoryLabel: event.target.value,
                    }),
                  )
                }
                value={result.draft.categoryLabel}
              />
            </label>
          </div>

          <div className="actions authoring-review-actions">
            <button onClick={handleRecheckQuality} type="button">
              Re-check Quality
            </button>
          </div>

          <section
            aria-labelledby="continuation-heading"
            className="agent-exchange-panel"
          >
            <h3 id="continuation-heading">Continue with Agent</h3>
            <p>
              只為目前有效 Draft 產生下一段章節提示；這個流程不會呼叫外部模型，也不會改寫既有章節。
            </p>
            {currentQuality.hardFailures.length > 0 ? (
              <p role="status">
                目前 Draft 有硬性驗證失敗，請先修正後再使用續寫。
              </p>
            ) : (
              <>
                <label
                  className="authoring-field"
                  htmlFor="continuation-chapter-count"
                >
                  Requested next chapters（1–5）
                  <input
                    id="continuation-chapter-count"
                    max={MAX_CONTINUATION_CHAPTER_COUNT}
                    min={MIN_CONTINUATION_CHAPTER_COUNT}
                    onChange={(event) =>
                      setContinuationChapterCount(Number(event.target.value))
                    }
                    type="number"
                    value={continuationChapterCount}
                  />
                </label>
                <div className="actions">
                  <button
                    onClick={handleGenerateContinuationPrompt}
                    type="button"
                  >
                    Generate Continuation Prompt
                  </button>
                </div>
                {continuationPrompt && (
                  <>
                    <label
                      className="authoring-field"
                      htmlFor="continuation-prompt-output"
                    >
                      Generated Continuation Prompt
                      <textarea
                        aria-label="Generated Continuation Prompt"
                        id="continuation-prompt-output"
                        readOnly
                        value={continuationPrompt}
                      />
                    </label>
                    <div className="actions">
                      <button
                        disabled={clipboardStatus === 'copying'}
                        onClick={() =>
                          void handleCopy(
                            continuationPrompt,
                            'continuation-prompt',
                          )
                        }
                        type="button"
                      >
                        Copy Continuation Prompt
                      </button>
                      {clipboardStatus === 'copied' &&
                        clipboardTarget === 'continuation-prompt' && (
                          <p className="authoring-copy-status" role="status">
                            Continuation prompt copied.
                          </p>
                        )}
                      {clipboardStatus === 'failed' &&
                        clipboardTarget === 'continuation-prompt' && (
                          <p className="authoring-error" role="alert">
                            無法自動複製，請選取下方續寫提示文字手動複製。
                          </p>
                        )}
                    </div>
                  </>
                )}
                <form onSubmit={handleImportContinuation}>
                  <label
                    className="authoring-field"
                    htmlFor="continuation-json"
                  >
                    Raw Continuation JSON
                    <textarea
                      aria-label="Raw Continuation JSON"
                      id="continuation-json"
                      onChange={(event) =>
                        setRawContinuationJson(event.target.value)
                      }
                      placeholder={'{"chapters":[{"sequence":4,"title":"下一章","prose":"正文"}]}' }
                      value={rawContinuationJson}
                    />
                  </label>
                  <button type="submit">Import Continuation</button>
                </form>
                {continuationImportErrors.length > 0 && (
                  <div className="authoring-error" role="alert">
                    <p>
                      Continuation validation failed. The previous accepted Draft was preserved.
                    </p>
                    <ul>
                      {continuationImportErrors.map((error, index) => (
                        <li key={`${error.code}-${error.path ?? index}`}>
                          {error.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </section>

          <section aria-labelledby="hard-failures-heading">
            <h3 id="hard-failures-heading">HARD_VALIDATION_FAILURE</h3>
            <div id="draft-validation-feedback">
              {currentQuality.hardFailures.length === 0 ? (
                <p>沒有硬性驗證失敗。</p>
              ) : (
                <ul>
                  {currentQuality.hardFailures.map((issue) => (
                    <li key={`${issue.code}-${issue.chapterSequence ?? 'draft'}`}>
                      {issue.message}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <section aria-labelledby="quality-warnings-heading">
            <h3 id="quality-warnings-heading">QUALITY_WARNING</h3>
            {currentQuality.warnings.length === 0 ? (
              <p>沒有品質警告。</p>
            ) : (
              <ul>
                {currentQuality.warnings.map((issue) => (
                  <li key={`${issue.code}-${issue.chapterSequence ?? 'draft'}`}>
                    {issue.message}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="draft-chapters-heading">
            <div className="draft-section-heading">
              <h3 id="draft-chapters-heading">草稿章節</h3>
              <button
                onClick={() => updateCurrentDraft((draft) => addDraftChapter(draft))}
                type="button"
              >
                Add Chapter
              </button>
            </div>
            {result.draft.chapters.length === 0 ? (
              <p className="authoring-error" role="alert">
                目前沒有章節，草稿無法通過驗證。請新增章節。
              </p>
            ) : (
              <ol className="draft-chapter-list">
                {result.draft.chapters.map((chapter) => {
                  const chapterTitleError = currentQuality.hardFailures.some(
                    (issue) =>
                      issue.code === 'CHAPTER_TITLE_REQUIRED' &&
                      issue.chapterSequence === chapter.sequence,
                  )
                  const chapterProseError = currentQuality.hardFailures.some(
                    (issue) =>
                      issue.code === 'CHAPTER_PROSE_REQUIRED' &&
                      issue.chapterSequence === chapter.sequence,
                  )

                  return (
                    <li className="draft-chapter-editor" key={chapter.sequence}>
                      <div className="draft-chapter-editor-header">
                        <h4>
                          第 {chapter.sequence} 章：{chapter.title}
                        </h4>
                        <div className="actions draft-chapter-actions">
                          <button
                            aria-label={`上移第 ${chapter.sequence} 章`}
                            disabled={chapter.sequence === 1}
                            onClick={() =>
                              updateCurrentDraft((draft) =>
                                moveDraftChapter(draft, chapter.sequence, 'up'),
                              )
                            }
                            type="button"
                          >
                            Move Up
                          </button>
                          <button
                            aria-label={`下移第 ${chapter.sequence} 章`}
                            disabled={chapter.sequence === result.draft.chapters.length}
                            onClick={() =>
                              updateCurrentDraft((draft) =>
                                moveDraftChapter(draft, chapter.sequence, 'down'),
                              )
                            }
                            type="button"
                          >
                            Move Down
                          </button>
                          <button
                            aria-label={`移除第 ${chapter.sequence} 章`}
                            onClick={() =>
                              updateCurrentDraft((draft) =>
                                removeDraftChapter(draft, chapter.sequence),
                              )
                            }
                            type="button"
                          >
                            Remove Chapter
                          </button>
                        </div>
                      </div>
                      <label
                        className="authoring-field"
                        htmlFor={`chapter-${chapter.sequence}-title`}
                      >
                        章節標題
                        <input
                          aria-describedby="draft-validation-feedback"
                          aria-invalid={chapterTitleError}
                          id={`chapter-${chapter.sequence}-title`}
                          onChange={(event) =>
                            updateCurrentDraft((draft) =>
                              updateDraftChapter(draft, chapter.sequence, {
                                title: event.target.value,
                              }),
                            )
                          }
                          value={chapter.title}
                        />
                      </label>
                      <label
                        className="authoring-field"
                        htmlFor={`chapter-${chapter.sequence}-prose`}
                      >
                        章節正文
                        <textarea
                          aria-describedby="draft-validation-feedback"
                          aria-invalid={chapterProseError}
                          id={`chapter-${chapter.sequence}-prose`}
                          onChange={(event) =>
                            updateCurrentDraft((draft) =>
                              updateDraftChapter(draft, chapter.sequence, {
                                prose: [event.target.value],
                              }),
                            )
                          }
                          value={chapter.prose.join('\n\n')}
                        />
                      </label>
                    </li>
                  )
                })}
              </ol>
            )}
          </section>

          <section aria-labelledby="draft-export-heading" className="draft-export-panel">
            <section
              aria-labelledby="published-append-candidate-heading"
              className="draft-export-panel"
            >
              <h3 id="published-append-candidate-heading">
                Prepare Chapter Append
              </h3>
              <p>
                先選擇已發佈的書，再把 Reviewed Extended Draft 的新章節整理成留在本地的 append candidate。
                這個動作不會修改 production。
              </p>
              <label className="authoring-field" htmlFor="target-published-book">
                Published target book
                <select
                  id="target-published-book"
                  onChange={(event) => {
                    setTargetPublishedBookId(event.target.value || undefined)
                    setPublishedAppendCandidate(undefined)
                    setAppendBuildResult(undefined)
                  }}
                  value={targetPublishedBookId ?? ''}
                >
                  <option value="">Select a published book</option>
                  {productionBooks.map(({ book }) => (
                    <option key={book.id as string} value={book.id as string}>
                      {book.title} ({book.id as string})
                    </option>
                  ))}
                </select>
              </label>
              <p className="authoring-quality-status">
                Published target：
                {selectedPublishedBook
                  ? `${selectedPublishedBook.book.title} (${selectedPublishedBook.book.id as string})`
                  : 'NOT SELECTED'}
              </p>
              <p className="authoring-quality-status">
                Published chapter count：{selectedPublishedBook?.chapters.length ?? 0}
              </p>
              <p className="authoring-quality-status">
                Quality：{qualityIsStale ? 'STALE' : currentQuality.status}
              </p>
              <div className="actions">
                <button
                  disabled={!targetPublishedBookId || isPreparingAppend}
                  onClick={() => void handlePrepareAppend()}
                  type="button"
                >
                  {isPreparingAppend ? 'Preparing Chapter Append…' : 'Prepare Chapter Append'}
                </button>
              </div>
              {displayedAppendResult && (
                <>
                  <p className="authoring-quality-status" role="status">
                    Base snapshot：
                    {displayedAppendResult.baseFixtureFingerprint ?? 'NOT AVAILABLE'}
                  </p>
                  <p className="authoring-quality-status">
                    Proposed appended chapter count：{displayedAppendResult.proposedAppendedChapterCount}
                  </p>
                  <p className="authoring-quality-status">
                    Production validation：{displayedAppendResult.validation.status}
                  </p>
                  <p className="authoring-quality-status" role="status">
                    Append candidate readiness：{displayedAppendResult.readiness}
                  </p>
                  {displayedAppendResult.issues.length > 0 && (
                    <ul className="authoring-error" role="alert">
                      {displayedAppendResult.issues.map((appendIssue, index) => (
                        <li key={`${appendIssue.code}-${index}`}>
                          {appendIssue.message}
                        </li>
                      ))}
                    </ul>
                  )}
                  {displayedAppendResult.warnings.length > 0 && (
                    <ul className="quality-warning-list">
                      {displayedAppendResult.warnings.map((warning, index) => (
                        <li key={`${warning.code}-${warning.chapterSequence ?? 'draft'}-${index}`}>
                          {warning.message}
                        </li>
                      ))}
                    </ul>
                  )}
                  {displayedAppendResult.validation.message && (
                    <p className="authoring-error" role="alert">
                      {displayedAppendResult.validation.message}
                    </p>
                  )}
                </>
              )}
              {publishedAppendCandidate && (
                <>
                  <p className="authoring-draft-status">
                    NOT APPLIED TO PRODUCTION
                  </p>
                  <label
                    className="authoring-field"
                    htmlFor="published-append-candidate-json"
                  >
                    Append Candidate JSON
                    <textarea
                      aria-label="Append Candidate JSON"
                      id="published-append-candidate-json"
                      readOnly
                      value={exportPublishedAppendCandidate(publishedAppendCandidate)}
                    />
                  </label>
                  <div className="actions">
                    <button
                      disabled={clipboardStatus === 'copying'}
                      onClick={() =>
                        void handleCopy(
                          exportPublishedAppendCandidate(publishedAppendCandidate),
                          'append-candidate',
                        )
                      }
                      type="button"
                    >
                      Copy Append Candidate JSON
                    </button>
                    {clipboardStatus === 'copied' && clipboardTarget === 'append-candidate' && (
                      <p className="authoring-copy-status" role="status">
                        Append candidate copied.
                      </p>
                    )}
                    {clipboardStatus === 'failed' && clipboardTarget === 'append-candidate' && (
                      <p className="authoring-error" role="alert">
                        無法自動複製，請選取下方 append candidate JSON 手動複製。
                      </p>
                    )}
                  </div>
                </>
              )}
            </section>

            <section
              aria-labelledby="publication-candidate-heading"
              className="draft-export-panel"
            >
              <h3 id="publication-candidate-heading">
                Publication Candidate Preparation
              </h3>
              <p>
                填寫發佈準備 metadata，產生留在本地、尚未加入 production catalog 的候選內容。
              </p>
              <div className="authoring-draft-fields">
                <label className="authoring-field" htmlFor="publication-slug">
                  Publication slug
                  <input
                    id="publication-slug"
                    onChange={(event) =>
                      setPublicationPreparation((current) => ({
                        ...current,
                        publicationSlug: event.target.value,
                      }))
                    }
                    value={publicationPreparation.publicationSlug}
                  />
                </label>
                <label className="authoring-field" htmlFor="publication-author-name">
                  Publication author name
                  <input
                    id="publication-author-name"
                    onChange={(event) =>
                      setPublicationPreparation((current) => ({
                        ...current,
                        authorName: event.target.value,
                      }))
                    }
                    value={publicationPreparation.authorName}
                  />
                </label>
                <label className="authoring-field" htmlFor="publication-catalog-sequence">
                  Catalog sequence
                  <input
                    id="publication-catalog-sequence"
                    min={1}
                    onChange={(event) =>
                      setPublicationPreparation((current) => ({
                        ...current,
                        catalogSequence:
                          event.target.value.length > 0
                            ? Number(event.target.value)
                            : undefined,
                      }))
                    }
                    type="number"
                    value={publicationPreparation.catalogSequence ?? ''}
                  />
                </label>
              </div>
              <label className="authoring-field" htmlFor="publication-description">
                Publication description
                <textarea
                  id="publication-description"
                  onChange={(event) =>
                    setPublicationPreparation((current) => ({
                      ...current,
                      description: event.target.value,
                    }))
                  }
                  value={publicationPreparation.description}
                />
              </label>
              {hasPublicationPreparationInput && publicationCandidate && (
                <>
                  <p className="authoring-quality-status" role="status">
                    Candidate readiness：{publicationCandidate.readiness}
                  </p>
                  {publicationCandidate.issues.length > 0 && (
                    <ul className="authoring-error" role="alert">
                      {publicationCandidate.issues.map((candidateIssue) => (
                        <li key={candidateIssue.code}>
                          {candidateIssue.message}
                        </li>
                      ))}
                    </ul>
                  )}
                  {publicationCandidate.warnings.length > 0 && (
                    <ul className="quality-warning-list">
                      {publicationCandidate.warnings.map((warning) => (
                        <li
                          key={`${warning.code}-${warning.chapterSequence ?? 'draft'}`}
                        >
                          {warning.message}
                        </li>
                      ))}
                    </ul>
                  )}
                  {publicationCandidate.candidate && (
                    <label
                      className="authoring-field"
                      htmlFor="publication-candidate-json"
                    >
                      Publication Candidate JSON
                      <textarea
                        aria-label="Publication Candidate JSON"
                        id="publication-candidate-json"
                        readOnly
                        value={JSON.stringify(
                          publicationCandidate.candidate,
                          null,
                          2,
                        )}
                      />
                    </label>
                  )}
                </>
              )}
            </section>
            <h3 id="draft-export-heading">Draft JSON Export</h3>
            <p>只包含目前編輯中的 title、genre 與 chapters，不含 session 或發佈資訊。</p>
            <label className="authoring-field" htmlFor="draft-json-export">
              Current Draft JSON
              <textarea
                aria-label="Draft JSON Export"
                id="draft-json-export"
                readOnly
                value={exportDraftJson(result.draft)}
              />
            </label>
            <div className="actions authoring-file-export-actions">
              <div aria-label="草稿檔案匯出" className="authoring-file-export" role="group">
                {visibleFileExportFeedback?.target === 'draft' && exportFeedback}
                <button
                  aria-describedby={visibleFileExportFeedback?.target === 'draft' ? 'authoring-draft-export-feedback' : undefined}
                  disabled={isExportBlocked || isFileExporting || isPortableProjectBusy}
                  onClick={() => void handleExportDraft()}
                  type="button"
                >
                  匯出草稿 JSON
                </button>
              </div>
              <button
                disabled={isExportBlocked || clipboardStatus === 'copying'}
                onClick={() =>
                  void handleCopy(exportDraftJson(result.draft), 'draft')
                }
                type="button"
              >
                Copy JSON
              </button>
              {isExportBlocked && (
                <p className="authoring-error" role="alert">
                  Draft JSON 目前不是有效可匯出草稿，請先修正硬性驗證失敗。
                </p>
              )}
              {clipboardStatus === 'copied' && clipboardTarget === 'draft' && (
                <p className="authoring-copy-status" role="status">
                  Draft JSON copied.
                </p>
              )}
              {clipboardStatus === 'failed' && clipboardTarget === 'draft' && (
                <p className="authoring-error" role="alert">
                  無法自動複製，請選取下方 JSON 文字手動複製。
                </p>
              )}
            </div>
          </section>
        </section>
      )}
    </section>
  )
}
