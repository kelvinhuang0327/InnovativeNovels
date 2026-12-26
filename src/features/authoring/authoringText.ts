/**
 * Every word the authoring screen shows of its own. Prompt text for external
 * AIs stays with the prompt builders, and validation messages with the rules
 * that produce them.
 */
import type {
  ContinuityReviewBatchStatus,
  ContinuityReviewProposalDecision,
  ContinuityReviewProposalType,
  ContinuityReviewProposalValidity,
} from '../../domain/authoring/continuityReview'
import type { PublicationCandidateReadiness } from '../../domain/authoring/publicationCandidate'
import type { PublishedAppendCandidateBuildResult } from '../../domain/authoring/publishedAppendCandidate'
import type { DraftQualityStatus } from '../../domain/authoring/qualityEvaluator'


// 共用
export const back = '返回閱讀目錄'
export const clearDraft = '清除草稿並重新開始'
export const clipboardUnavailable = '這個環境無法使用剪貼簿。'

// 專案庫
export const projectsHeading = '創作專案'
export const defaultProjectName = '未命名專案'
export const projectNotFound = '選擇的專案不存在，現有專案未變更。'
export const projectSwitchFailed = '專案切換保存失敗，現有內容未變更。'
export const projectNameRequired = '專案名稱不可為空。'
export const projectRenameFailed = '專案重新命名保存失敗。'
export const projectClearFailed = '目前專案無法清除，原有內容未變更。'
export const projectTooLarge = '這個專案超過專案檔的大小上限，無法安全匯出。'
export const projectExportStarted = '已開始匯出專案。'
export const projectLibraryLoadFailed = '無法安全載入創作專案庫。'
export const currentProject = '目前專案'
export const projectName = '專案名稱'
export const renameProject = '重新命名專案'
export const newProjectName = '新專案名稱'
export const createProject = '新增專案'
export const projectFileExport = '專案檔案匯出'
export const exportProject = '匯出目前專案'
export const importProject = '匯入專案或草稿 JSON'
export const importProjectFile = '匯入專案檔案'
export const importProjectHint = '可選擇完整專案或匯出的草稿 JSON。草稿先預覽，確認後另存新專案；原有作品保留。'
export const importBusy = '目前有其他檔案處理或草稿產生進行中；未讀取所選檔案，原有作品保留，請稍後再選擇。'
export const importOneFileOnly = '請選擇一份專案或草稿 JSON 檔案。'
export const importFileTooLarge = 'JSON 檔案超過 15 MB，未匯入；原有作品保留。'
export const importedProjectMissing = '保存後找不到匯入的專案。'
export const importProjectFailed = '無法安全載入匯入的專案，原有專案未變更。'

// 隔離草稿備份
export const quarantinedBackup = '隔離草稿備份'
export const exportQuarantined = '匯出隔離草稿備份 JSON'
export const importQuarantined = '匯入隔離草稿備份 JSON'
export const importQuarantinedFile = '匯入隔離草稿備份檔案'
export const quarantinedPreview = '隔離草稿再匯入預覽'
export const confirmQuarantinedImport = '確認再匯入隔離草稿'
export const cancelQuarantinedImport = '取消再匯入'
export const quarantinedNothingToExport = '目前沒有可匯出的隔離草稿；本機資料未被刪除。'
export const quarantinedSelectionBusy =
  '目前有其他檔案處理或草稿產生進行中；未讀取所選備份，原有專案未變更，未刪除任何資料，請稍後再選擇。'
export const quarantinedPreviewPending =
  '已有待確認的再匯入預覽；請先重試確認或取消目前預覽，再選擇其他備份檔案。原有專案未變更，未刪除任何資料。'
export const quarantinedOneFileOnly = '請選擇一份隔離草稿備份 JSON 檔案；原有專案未變更。'
export const quarantinedFileTooLarge = 'JSON 檔案超過 15 MB，未匯入；原有專案未變更。'
export const quarantinedUnreadable = '無法再匯入隔離草稿備份，原有專案未變更。'
export const quarantinedReadFailed = '無法安全再匯入隔離草稿備份；原有專案未變更，請重試。'
export const quarantinedCancelled = '已取消再匯入隔離草稿備份；原有專案未變更，未刪除任何資料。'
export const quarantinedConfirmBusy =
  '目前有其他檔案處理或草稿產生進行中，未再匯入；預覽已保留，可稍後重試確認或取消。原有專案未變更，未刪除任何資料。'
export const quarantinedImportFailed = '無法再匯入隔離草稿備份，原有專案未變更；預覽已保留，可直接重試或取消。'
export const quarantinedConfirmFailed = '無法安全再匯入隔離草稿備份；原有專案未變更，預覽已保留，可直接重試或取消。'
export const quarantinedNotice = (count: number) =>
  `有 ${count} 個損壞的草稿專案無法開啟，已隔離保留於本機儲存中，未被刪除；其他專案可正常使用。`
export const quarantinedPreviewSummary = (
  fileName: string,
  entries: readonly { readonly name: string; readonly recoverable: boolean }[],
) => {
  const recoverable = entries.filter((entry) => entry.recoverable).length
  const names = entries
    .map(({ name, recoverable }) => `${name}（${recoverable ? '預判可回復' : '預判仍損壞'}）`)
    .join('、')
  return `預覽：${fileName} 共 ${entries.length} 個隔離草稿（${names}）；預判 ${recoverable} 個可回復、${entries.length - recoverable} 個仍損壞。尚未寫入；確認後可回復者加入專案庫，仍損壞者保留隔離，未被刪除。`
}
export const quarantinedPreviewKept = (reason: string) =>
  `${reason} 預覽已保留，可直接重試或取消。`
export const quarantinedImported = (recovered: number, stillQuarantined: number) => {
  if (recovered === 0) {
    return `備份中沒有可回復的草稿；${stillQuarantined} 個仍損壞，已保留隔離，未被刪除。`
  }
  return `已再匯入 ${recovered} 個隔離草稿並加入專案庫${
    stillQuarantined > 0
      ? `；另有 ${stillQuarantined} 個仍損壞，已保留隔離，未被刪除。`
      : '。'
  }`
}

// 草稿檔案還原
export const draftFilePreview = '草稿 JSON 還原預覽'
export const confirmDraftFile = '確認另存新專案'
export const cancelDraftFile = '取消匯入'
export const draftFileConfirmBusy = '目前有其他檔案處理或草稿產生進行中，未匯入；草稿預覽已保留，可稍後重試確認或取消。原有作品保留。'
export const draftFileSaveFailed = '無法安全保存匯入專案；原有作品保留，草稿預覽已保留，可直接重試或取消。'
export const draftFileSummary = (category: string, chapterCount: number) =>
  `${category} · 共 ${chapterCount} 章。確認後會完整另存；以下顯示前 6 章的正文摘要。`
export const draftFilePreviewKept = (reason: string) =>
  `${reason} 草稿預覽已保留，可直接重試或取消。`
export const draftFileNotSaved = (reason: string) =>
  `無法另存匯入專案：${reason} 原有作品保留；草稿預覽已保留，可直接重試或取消。`

// 創作規格
export const eyebrow = '創作工具'
export const heading = 'AI 創作預覽'
export const intro = '輸入一份創作規格，產生可交給外部 AI 的提示，匯入結構化 JSON，並在本機編輯、檢查與匯出尚未發布的草稿。'
export const providerNotConnected = '尚未連接產生草稿的 AI 服務'
export const backendUnavailable = '尚未接通本機 AI 服務，目前無法直接產生草稿預覽。請匯入草稿，再使用本機編輯、檢查與匯出功能。'
export const previewFailed = '創作預覽暫時無法處理。'
export const premise = '故事前提'
export const premisePlaceholder = '例如：一名守夜人發現城市的鐘每天少響一聲。'
export const genre = '故事分類'
export const titleHint = '工作標題提示（選填）'
export const instructions = '額外創作指示（選填）'
export const chapterCount = '預覽章節數（1–6）'
export const generateAgentPrompt = '產生 AI 提示'
export const generatingDraft = '產生中…'
export const generateDraft = '產生草稿預覽'
export const providerConfigured = (name: string) =>
  `已設定本機模型 ${name}；服務可用性將於生成時確認。`

// 續寫已發布的書
export const continuePublishedBook = '續寫已發布的書'
export const continuePublishedHint = '用已發布的完整章節建立本機草稿；不會修改已發布的書，也不會發布任何內容。'
export const publishedBook = '已發布的書'
export const choosePublishedBook = '選擇要續寫的書'
export const publishedBookRequired = '請先選擇要續寫的已發布書籍。'
export const publishedBookMalformed = '這本已發布的書缺少有效的目錄資料，無法開始續寫。'
export const confirmReplaceSession = '目前已有草稿或創作內容。開始續寫這本書會取代它，是否繼續？'
export const publishedFingerprintFailed = '無法建立已發布書籍的內容指紋。'
export const publishedBookOption = (title: string, chapterCount: number) =>
  `${title}（已發布 ${chapterCount} 章）`
export const publishedBookWillLoad = (title: string, chapterCount: number) =>
  `將載入「${title}」的 ${chapterCount} 章；既有章節正文與順序會完整保留。`
export const publishedFingerprint = (bookId: string, fingerprint: string) =>
  `已記錄 ${bookId} 的內容指紋：${fingerprint}`

// AI 提示與草稿匯入
export const agentPromptHeading = 'AI 提示'
export const agentPromptHint = '請將下方提示貼給任一外部 AI，並要求對方只回傳純 JSON。'
export const agentPromptOutput = '產生的 AI 提示'
export const copyAgentPrompt = '複製 AI 提示'
export const agentPromptCopied = '已複製提示。'
export const agentPromptCopyFailed = '無法自動複製，請選取下方提示文字手動複製。'
export const draftImportHeading = '匯入結構化草稿'
export const draftImportHint = '將外部 AI 的完整回應貼上。只接受純 JSON 物件；不要貼上說明文字或 Markdown 程式碼框。'
export const draftImportRestoreHint =
  '此處會替換目前草稿與故事設定。還原備份請使用上方「匯入專案或草稿 JSON」，先預覽再另存新專案。'
export const agentJson = 'AI 回傳的 JSON'
export const agentJsonPlaceholder = '{"title":"小說名稱","genre":"類型","chapters":[]}'
export const importDraft = '匯入草稿'
export const draftImportFailed = '匯入檢查未通過，已保留原本的草稿。'

// 草稿狀態
export const draftBadge = '草稿／尚未發布'
export const sourceAgentImport = '來源：外部 AI 的 JSON（本機匯入）'
export const sourceContinuationImport = '來源：外部 AI 的續寫 JSON（本機附加）'
export const sourcePublishedBook = '來源：已發布的書（本機續寫草稿）'
export const sourceRestoredSession = '來源：本機保存的創作內容'
export const qualityStaleNotice = '草稿已變更，品質結果需要重新檢查。'
export const draftTitle = '草稿標題'
export const draftGenre = '草稿分類'
export const recheckQuality = '重新檢查品質'
const QUALITY_LABELS: Record<DraftQualityStatus | 'STALE', string> = {
  PASS: '通過',
  WARNING: '有提醒',
  FAIL: '未通過',
  STALE: '需要重新檢查',
}
export const sourceProvider = (name: string) => `來源：${name}`
export const qualityCheck = (status: DraftQualityStatus | 'STALE') =>
  `品質檢查：${QUALITY_LABELS[status]}`
export const validationState = (status: 'PASS' | 'FAIL') =>
  `驗證狀態：${QUALITY_LABELS[status]}`
export const draftCategory = (category: string) => `分類：${category}`

// 續寫
export const continuationHeading = '用 AI 續寫'
export const continuationHint = '只為目前有效的草稿產生後續章節的提示；這個流程不會呼叫外部模型，也不會改寫既有章節。'
export const continuationBlocked = '目前草稿有必須修正的問題，請先修正後再使用續寫。'
export const continuationCount = '要續寫的章數（1–5）'
export const generateContinuationPrompt = '產生續寫提示'
export const continuationPromptOutput = '產生的續寫提示'
export const copyContinuationPrompt = '複製續寫提示'
export const continuationPromptCopied = '已複製續寫提示。'
export const continuationPromptCopyFailed = '無法自動複製，請選取下方續寫提示文字手動複製。'
export const continuationJson = '續寫結果的 JSON'
export const continuationJsonPlaceholder =
  '{"chapters":[{"sequence":4,"title":"下一章","prose":"正文"}]}'
export const importContinuationButton = '匯入續寫章節'
export const continuationImportFailed = '續寫檢查未通過，已保留原本的草稿。'

// 重寫一章
export const rewriteHeading = '重寫一章'
export const rewriteHint =
  '選一章，把提示交給外部 AI，再貼回結果。確認前不會變更草稿，其他章節一個字都不會動。'
export const rewriteChapter = '要重寫的章節'
export const rewriteChapterOption = (
  sequence: number,
  title: string,
  hasPreviousVersion: boolean,
) => `第 ${sequence} 章 ${title}${hasPreviousVersion ? '（有上一版）' : ''}`
export const rewritePublishedChapter =
  '這一章已發布。重寫只會改這份草稿，不會改已發布的書；但改過之後就不能把草稿的新章節附加到那本書，除非還原這一章。'
export const rewriteRequest = '這次想怎麼改（選填）'
export const rewriteRequestPlaceholder = '例如：節奏加快，讓主角更早發現線索。'
export const generateRewritePrompt = '產生重寫提示'
export const rewritePromptOutput = '產生的重寫提示'
export const copyRewritePrompt = '複製重寫提示'
export const rewritePromptCopied = '已複製重寫提示。'
export const rewritePromptCopyFailed = '無法自動複製，請選取上方重寫提示手動複製。'
export const rewriteJson = '重寫結果的 JSON'
export const rewriteJsonPlaceholder = (sequence: number, title: string) =>
  JSON.stringify({ chapters: [{ sequence, title, prose: '正文' }] })
export const compareRewrite = '檢查並對照'
export const rewriteRejected = (sequence: number) =>
  `這份內容不能取代第 ${sequence} 章，草稿沒有變更。`
export const comparisonHeading = (sequence: number) => `第 ${sequence} 章新舊對照`
export const comparisonHint = '左側有線的段落是兩版不同的地方。確認後才會取代。'
export const currentVersion = '目前版本'
export const newVersion = '重寫版本'
export const versionHeading = (label: string, length: number) => `${label}（${length} 字）`
export const confirmRewrite = (sequence: number) => `確認取代第 ${sequence} 章`
export const cancelRewrite = '取消，不取代'
export const chapterReplaced = (sequence: number) =>
  `已取代第 ${sequence} 章，其他章節沒有變更。上一版已保留，可以還原。`
export const restoreChapter = (sequence: number) => `還原第 ${sequence} 章的上一版`
export const restoreHint = (length: number) =>
  `上一版有 ${length} 字。還原後，目前版本會留作上一版，可以再換回來。`
export const chapterRestored = (sequence: number) => `已還原第 ${sequence} 章的上一版。`

// 檢查結果與章節編輯
export const hardFailuresHeading = '必須修正的問題'
export const noHardFailures = '沒有必須修正的問題。'
export const qualityWarningsHeading = '品質提醒'
export const noQualityWarnings = '沒有品質提醒。'
export const chaptersHeading = '草稿章節'
export const addChapter = '新增章節'
export const noChapters = '目前沒有章節，草稿無法通過驗證。請新增章節。'
export const moveUp = '上移'
export const moveDown = '下移'
export const removeChapterButton = '移除章節'
export const chapterTitle = '章節標題'
export const chapterProse = '章節正文'
export const chapterHeading = (sequence: number, title: string) =>
  `第 ${sequence} 章：${title}`
export const moveChapterUp = (sequence: number) => `上移第 ${sequence} 章`
export const moveChapterDown = (sequence: number) => `下移第 ${sequence} 章`
export const removeChapter = (sequence: number) => `移除第 ${sequence} 章`

// 附加新章節到已發布的書
export const prepareAppend = '準備附加新章節'
export const preparingAppend = '正在準備附加新章節…'
export const appendHint = '先選擇已發布的書，再把審閱過的草稿新章節整理成留在本機的附加候選。這個動作不會修改已發布的書。'
export const appendTarget = '要附加的已發布書籍'
export const appendTargetPlaceholder = '選擇已發布的書'
export const notSelected = '尚未選擇'
export const notAvailable = '無法取得'
export const notApplied = '尚未套用到已發布的書'
export const appendCandidateJson = '附加候選 JSON'
export const copyAppendCandidate = '複製附加候選 JSON'
export const appendCandidateCopied = '已複製附加候選。'
export const appendCandidateCopyFailed = '無法自動複製，請選取下方附加候選 JSON 手動複製。'
const READINESS_LABELS: Record<PublicationCandidateReadiness, string> = {
  BLOCKED: '還不能使用',
  READY: '可以使用',
  READY_WITH_WARNINGS: '可以使用，但有提醒',
}
const APPEND_VALIDATION_LABELS: Record<
  PublishedAppendCandidateBuildResult['validation']['status'],
  string
> = { PASS: '通過', FAIL: '未通過', NOT_RUN: '尚未檢查' }
export const bookWithId = (title: string, bookId: string) => `${title}（${bookId}）`
export const appendTargetSelected = (book: string) => `附加對象：${book}`
export const publishedChapterCount = (count: number) => `已發布章數：${count}`
export const appendQuality = (status: DraftQualityStatus | 'STALE') =>
  `草稿品質：${QUALITY_LABELS[status]}`
export const appendBaseFingerprint = (fingerprint: string) =>
  `已發布內容指紋：${fingerprint}`
export const appendedChapterCount = (count: number) => `預計附加章數：${count}`
export const appendValidation = (
  status: PublishedAppendCandidateBuildResult['validation']['status'],
) => `正式內容檢查：${APPEND_VALIDATION_LABELS[status]}`
export const appendReadiness = (readiness: PublicationCandidateReadiness) =>
  `附加候選：${READINESS_LABELS[readiness]}`

// 新書發布準備
export const publicationHeading = '準備新書發布候選'
export const publicationHint = '填寫發布資料，產生留在本機、尚未加入正式書目的候選內容。'
export const publicationSlug = '發布代稱（小寫英文、數字與連字號）'
export const publicationAuthor = '作者名稱'
export const publicationSequence = '書目順序'
export const publicationDescription = '書籍簡介'
export const publicationCandidateJson = '新書發布候選 JSON'
export const publicationReadiness = (readiness: PublicationCandidateReadiness) =>
  `新書發布候選：${READINESS_LABELS[readiness]}`

// 草稿匯出
export const epubHeading = '電子書匯出'
export const epubHint = (authorName: string) =>
  `把目前草稿存成 EPUB，用電子書閱讀 App 查看。作者會寫成「${authorName}」，可在「準備新書發布候選」的「作者名稱」修改。`
export const epubFileExport = '電子書檔案匯出'
export const exportEpub = '匯出 EPUB 電子書'
export const draftJsonHeading = '草稿 JSON 匯出'
export const draftJsonHint = '只包含目前編輯中的書名、分類與章節，不含其他創作設定或發布資料。'
export const draftJson = '目前草稿 JSON'
export const draftFileExport = '草稿檔案匯出'
export const exportDraft = '匯出草稿 JSON'
export const copyDraftJson = '複製 JSON'
export const draftExportBlocked = '目前草稿還不能匯出，請先處理上方「必須修正的問題」。'
export const draftJsonCopied = '已複製草稿 JSON。'
export const draftJsonCopyFailed = '無法自動複製，請選取下方 JSON 文字手動複製。'

// 故事設定集
export const storyBibleHeading = '故事設定集'
export const storyBibleHint = '只保存這個創作專案的人工設定筆記；不會寫進草稿正文，也不會成為發布資料。'
export const characters = '角色'
export const characterName = '角色名稱'
export const characterNotes = '角色備註'
export const newCharacterName = '新角色名稱'
export const newCharacterNotes = '新角色備註'
export const addCharacter = '新增角色'
export const removeCharacter = '移除角色'
export const charactersFull = '角色已達上限，請先移除既有項目。'
export const worldRules = '世界規則'
export const worldRuleText = '世界規則內容'
export const openThreads = '待解決線索'
export const openThreadText = '待解決線索內容'
export const styleNotes = '風格筆記'
export const styleNoteText = '風格筆記內容'
export const removeCharacterAt = (position: number) => `移除第 ${position} 個角色`
export const newItem = (label: string) => `新的${label}`
export const addItem = (section: string) => `新增${section}`
export const removeItem = (section: string) => `移除${section}`
export const removeItemAt = (section: string, position: number) =>
  `移除第 ${position} 項${section}`
export const sectionFull = (section: string) => `${section}已達上限，請先移除既有項目。`

// 連貫性審閱
export const reviewHeading = '連貫性審閱'
export const reviewHint = '連貫性審閱只會提出故事設定集的變更；不會連線到外部 AI，任何變更都必須由你決定。'
export const reviewNothingLeft = '目前沒有尚未審閱的章節。'
export const batchHeading = '跨章因果／伏筆提示'
export const batchHint =
  '只比對章節觀察與字面訊號，不證明故事正確。未找到相同文字可能是改寫或延後回收；不會自動更改故事設定集。編輯正文後，舊的章節觀察會失效，需重新提供。'
export const batchInsufficient = '資料不足：至少兩章，而且前章有章節觀察，才能檢查跨章承接。可請外部 AI 在 JSON 章節附上觀察資料。'
export const threadReferences = '待解決線索的字面參照（不代表已回收）'
export const reviewUpToDate = '連貫性審閱已是最新。'
export const reviewBatchSize = '每次審閱的章數（1–5）'
export const reviewRegenerate = '重新產生審閱提示'
export const reviewNext = '審閱接下來的章節'
export const reviewStale = '草稿章節、故事設定集或專案已變更，這批審閱已過期。請重新產生後再套用或完成。'
export const reviewPrompt = '產生的審閱提示'
export const copyReviewPrompt = '複製審閱提示'
export const reviewPromptCopied = '已複製審閱提示。'
export const reviewPromptCopyFailed = '無法自動複製，請選取上方審閱提示手動複製。'
export const proposalJson = '提案 JSON（只接受純 JSON）'
export const proposalJsonPlaceholder = '{"proposals":[]}'
export const parseProposals = '讀取提案'
export const proposalsInvalid = '無法讀取提案，故事設定集未變更。'
export const proposalsHeading = '審閱提案'
export const applyAccepted = '套用已接受的提案'
export const completeReview = '完成審閱'
const OBSERVATION_LABELS: Record<string, string> = {
  summary: '摘要',
  keyEvents: '關鍵事件',
  worldStateChanges: '世界狀態變化',
  setups: '伏筆',
  endingHook: '章末懸念',
}
const REVIEW_STATUS_LABELS: Record<ContinuityReviewBatchStatus, string> = {
  DRAFT: '等待貼上提案',
  PROPOSALS_IMPORTED: '提案已讀取，等待決定',
  READY_TO_APPLY: '可以套用',
  APPLIED: '已套用',
  COMPLETED: '已完成',
  STALE: '已過期',
}
export const PROPOSAL_TYPE_LABELS: Record<ContinuityReviewProposalType, string> = {
  ADD_CHARACTER: '新增角色',
  UPDATE_CHARACTER: '更新角色',
  ADD_WORLD_RULE: '新增世界規則',
  ADD_OPEN_THREAD: '新增待解決線索',
  RESOLVE_OPEN_THREAD: '線索已解決',
  ADD_STYLE_NOTE: '新增風格筆記',
}
const VALIDITY_LABELS: Record<ContinuityReviewProposalValidity, string> = {
  VALID: '可接受',
  CONFLICT: '有衝突',
}
const DECISION_LABELS: Record<ContinuityReviewProposalDecision, string> = {
  PENDING: '尚未決定',
  ACCEPT: '已接受',
  REJECT: '已拒絕',
}
export const batchChecked = (transitions: number, warnings: number) =>
  `已檢查 ${transitions} 個章節承接；${warnings} 項需人工複核。`
export const batchWarningChapters = (sources: readonly number[], chapter: number) =>
  `來源章節：${sources.join('、')}；檢視章節：${chapter}`
export const batchEvidence = (field: string, text: string) => {
  const [, name = field, ...character] = field.split('.')
  const label =
    name === 'characterStates'
      ? `角色狀態（${character.join('.')}）`
      : (OBSERVATION_LABELS[name] ?? name)
  return `${label}：${text}`
}
export const threadReference = (thread: string, chapters: readonly number[]) =>
  `${thread}：${
    chapters.length
      ? `第 ${chapters.join('、')} 章出現相同文字`
      : '未找到相同文字；需人工核對'
  }`
export const reviewProgress = (reviewed: number, unreviewed: number) =>
  `已審閱到第 ${reviewed} 章 · 尚未審閱 ${unreviewed} 章`
export const reviewNextRange = (from: number, to: number) =>
  `接下來可審閱：第 ${from}–${to} 章`
export const reviewBatchState = (
  from: number,
  to: number,
  status: ContinuityReviewBatchStatus,
) => `這批審閱：第 ${from}–${to} 章 · ${REVIEW_STATUS_LABELS[status]}`
export const proposalState = (
  validity: ContinuityReviewProposalValidity,
  decision: ContinuityReviewProposalDecision,
) => ` · ${VALIDITY_LABELS[validity]} · ${DECISION_LABELS[decision]}`
export const characterProposal = (name: string, notes: string) => `${name}：${notes}`
export const proposalReason = (reason: string) => `理由：${reason}`
export const proposalConflict = (reason: string) => `衝突：${reason}`
export const acceptProposal = (position: number) => `接受第 ${position} 項提案`
export const rejectProposal = (position: number) => `拒絕第 ${position} 項提案`
