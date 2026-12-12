import type {
  AuthoringProjectV1,
  AuthoringProjectLoadResult,
  AuthoringProjectImportResult,
  AuthoringProjectRepository,
  AuthoringQuarantinedEntryReason,
  AuthoringQuarantinedImportPreviewResult,
  AuthoringQuarantinedImportResult,
  AuthoringProjectStoreV1,
} from '../../application/authoring/authoringProjectRepository'
import type { AuthoringSession } from '../../application/authoring/authoringSessionRepository'
import { createEmptyAuthoringSession } from '../../application/authoring/authoringSessionDefaults'
import {
  AUTHORING_SESSION_STORAGE_KEY,
  parseAuthoringSession,
  serializeAuthoringSession,
} from './localStorageAuthoringSessionRepository'
import {
  parsePortableAuthoringProject,
  serializePortableAuthoringProject,
} from './portableAuthoringProject'

export const AUTHORING_PROJECTS_STORAGE_KEY =
  'innovative-novels:authoring-projects:v1'

interface StoredProject {
  readonly projectId: string
  readonly name: string
  readonly session: unknown
}

interface AuthoringStorage extends Storage {
  setItemPersistently?(key: string, value: string): void
}

interface StoredProjectStore {
  readonly schemaVersion: 1
  readonly activeProjectId: string
  readonly projects: readonly unknown[]
}

interface ParsedProjectStore {
  readonly store: AuthoringProjectStoreV1
  // Raw entries that could not be restored. They stay in storage verbatim
  // (never deleted) so one malformed project cannot block, or be erased
  // by, recovery of every valid draft.
  readonly quarantinedProjects: readonly unknown[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeName(name: string): string | undefined {
  const normalized = name.trim()
  return normalized.length > 0 ? normalized : undefined
}

function createProjectId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
}

function parseProjectStoreDetailed(
  serialized: string,
): ParsedProjectStore | undefined {
  try {
    const candidate: unknown = JSON.parse(serialized)
    if (
      !isRecord(candidate) ||
      candidate.schemaVersion !== 1 ||
      typeof candidate.activeProjectId !== 'string' ||
      !Array.isArray(candidate.projects) ||
      candidate.projects.length === 0
    ) {
      return undefined
    }

    const projects: AuthoringProjectV1[] = []
    const quarantinedProjects: unknown[] = []
    const ids = new Set<string>()

    for (const project of candidate.projects) {
      const name =
        isRecord(project) && typeof project.name === 'string'
          ? normalizeName(project.name)
          : undefined
      const session =
        isRecord(project) && 'session' in project
          ? parseAuthoringSession(JSON.stringify(project.session))
          : undefined
      if (
        !isRecord(project) ||
        typeof project.projectId !== 'string' ||
        project.projectId.trim().length === 0 ||
        ids.has(project.projectId) ||
        !name ||
        !session
      ) {
        // Quarantine only this entry: a malformed or duplicate project
        // must not make every other valid draft unrecoverable.
        quarantinedProjects.push(project)
        continue
      }
      ids.add(project.projectId)
      projects.push({ projectId: project.projectId, name, session })
    }

    if (projects.length === 0) {
      return undefined
    }

    return {
      store: {
        schemaVersion: 1,
        activeProjectId: ids.has(candidate.activeProjectId)
          ? candidate.activeProjectId
          : projects[0].projectId,
        projects,
      },
      quarantinedProjects,
    }
  } catch {
    return undefined
  }
}

function parseProjectStore(serialized: string): AuthoringProjectStoreV1 | undefined {
  return parseProjectStoreDetailed(serialized)?.store
}

function serializeProjectStore(
  store: AuthoringProjectStoreV1,
  quarantinedProjects: readonly unknown[] = [],
): string {
  const stored: StoredProjectStore = {
    schemaVersion: 1,
    activeProjectId: store.activeProjectId,
    projects: [
      ...store.projects.map((project): StoredProject => ({
        projectId: project.projectId,
        name: project.name,
        session: JSON.parse(serializeAuthoringSession(project.session)) as unknown,
      })),
      ...quarantinedProjects,
    ],
  }
  return JSON.stringify(stored)
}

function defaultProjectName(session: AuthoringSession): string {
  return (
    session.draft?.title?.trim() ||
    session.spec.titleHint?.trim() ||
    'Untitled Project'
  )
}

function allocateProjectId(
  projects: AuthoringProjectStoreV1['projects'],
  idGenerator: () => string,
  forbiddenProjectId?: string,
): string | undefined {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const candidate = idGenerator()
    if (
      candidate.trim().length > 0 &&
      candidate !== forbiddenProjectId &&
      !projects.some((project) => project.projectId === candidate)
    ) {
      return candidate
    }
  }
  return undefined
}

function remapProjectLocalIdentity(
  session: AuthoringSession,
  sourceProjectId: string,
  importedProjectId: string,
): AuthoringSession | undefined {
  const batch = session.continuityReviewBatch
  if (!batch) return session
  if (batch.projectId === undefined) return session
  if (batch.projectId !== sourceProjectId) return undefined
  return {
    ...session,
    continuityReviewBatch: { ...batch, projectId: importedProjectId },
  }
}

function parseQuarantinedBackup(
  serialized: string,
): readonly unknown[] | undefined {
  try {
    const candidate: unknown = JSON.parse(serialized)
    if (
      !isRecord(candidate) ||
      candidate.schemaVersion !== 1 ||
      candidate.kind !== 'innovative-novels-quarantined-authoring-projects' ||
      !Array.isArray(candidate.projects) ||
      candidate.projects.length === 0
    ) {
      return undefined
    }
    return candidate.projects
  } catch {
    return undefined
  }
}

interface ClassifiedQuarantinedEntry {
  readonly displayName: string
  readonly name: string | undefined
  readonly session: AuthoringSession | undefined
  readonly sourceProjectId: string | undefined
  // The one decision both preview and confirmed import use, so the preview
  // cannot promise an outcome the import then contradicts. Only fresh-ID
  // allocation (a storage-time fact) can still keep a recoverable entry back.
  readonly reason: AuthoringQuarantinedEntryReason
}

function classifyQuarantinedEntry(entry: unknown): ClassifiedQuarantinedEntry {
  const record = isRecord(entry) ? entry : undefined
  const name =
    typeof record?.name === 'string' ? normalizeName(record.name) : undefined
  const session =
    record && 'session' in record
      ? parseAuthoringSession(JSON.stringify(record.session))
      : undefined
  const sourceProjectId =
    typeof record?.projectId === 'string' && record.projectId.trim()
      ? record.projectId
      : undefined
  const batchProjectId = session?.continuityReviewBatch?.projectId

  // First failing rule wins; order matches what a user can fix first.
  const rules: ReadonlyArray<[boolean, AuthoringQuarantinedEntryReason]> = [
    [!record, 'not_an_object'],
    [!name, 'missing_name'],
    [!session, 'invalid_session'],
    [!sourceProjectId, 'missing_project_id'],
    [batchProjectId !== undefined && batchProjectId !== sourceProjectId, 'batch_belongs_to_other_project'],
  ]
  const reason = rules.find(([fails]) => fails)?.[1] ?? 'recoverable'
  return {
    displayName: name ?? '未命名草稿',
    name,
    session,
    sourceProjectId,
    reason,
  }
}

export class LocalStorageAuthoringProjectRepository
  implements AuthoringProjectRepository
{
  private readonly storage: AuthoringStorage
  private readonly idGenerator: () => string

  constructor(storage: Storage, idGenerator: () => string = createProjectId) {
    this.storage = storage
    this.idGenerator = idGenerator
  }

  load(): AuthoringProjectLoadResult {
    try {
      const rawStore = this.storage.getItem(AUTHORING_PROJECTS_STORAGE_KEY)
      if (rawStore !== null) {
        const parsed = parseProjectStoreDetailed(rawStore)
        if (!parsed) {
          return {
            ok: false,
            message: 'Authoring project library data is malformed and was not changed.',
          }
        }
        const { store } = parsed
        if (
          serializeProjectStore(store, parsed.quarantinedProjects) !== rawStore &&
          !this.save(store)
        ) {
          return {
            ok: false,
            message: 'Authoring project library fallback could not be saved safely.',
          }
        }
        return {
          ok: true,
          store,
          quarantinedProjectCount: parsed.quarantinedProjects.length,
        }
      }

      const legacySession = parseAuthoringSession(
        this.storage.getItem(AUTHORING_SESSION_STORAGE_KEY),
      )
      const session = legacySession ?? createEmptyAuthoringSession()
      const projectId = this.idGenerator()
      const store: AuthoringProjectStoreV1 = {
        schemaVersion: 1,
        activeProjectId: projectId,
        projects: [
          {
            projectId,
            name: defaultProjectName(session),
            session,
          },
        ],
      }
      if (!this.save(store)) {
        return {
          ok: false,
          message: 'Authoring project library could not be saved. Existing authoring data was preserved.',
        }
      }
      const readBack = this.storage.getItem(AUTHORING_PROJECTS_STORAGE_KEY)
      const restored = readBack ? parseProjectStore(readBack) : undefined
      return restored
        ? { ok: true, store: restored }
        : {
            ok: false,
            message: 'Authoring project library could not be verified after saving.',
          }
    } catch {
      return {
        ok: false,
        message: 'Authoring project library could not be loaded safely.',
      }
    }
  }

  save(store: AuthoringProjectStoreV1, requirePersistence = false): boolean {
    return this.saveWithQuarantine(store, requirePersistence, [], [])
  }

  private saveWithQuarantine(
    store: AuthoringProjectStoreV1,
    requirePersistence: boolean,
    extraQuarantinedProjects: readonly unknown[],
    consumedQuarantinedProjects: readonly unknown[],
  ): boolean {
    let previous: string | null | undefined
    try {
      previous = this.storage.getItem(AUTHORING_PROJECTS_STORAGE_KEY)
      // Carry quarantined raw entries forward so saving a recovered draft
      // never erases a sibling project that could not be restored.
      const carried =
        previous === null
          ? []
          : (parseProjectStoreDetailed(previous)?.quarantinedProjects ?? [])
      // Entries recovered by a re-import are consumed from quarantine so
      // the same draft does not live both in the library and in quarantine.
      const consumed = consumedQuarantinedProjects.map((entry) =>
        JSON.stringify(entry),
      )
      const remainingCarried = carried.filter((entry) => {
        const index = consumed.indexOf(JSON.stringify(entry))
        if (index === -1) return true
        consumed.splice(index, 1)
        return false
      })
      const seen = new Set(remainingCarried.map((entry) => JSON.stringify(entry)))
      const quarantinedProjects = [
        ...remainingCarried,
        ...extraQuarantinedProjects.filter((entry) => {
          const key = JSON.stringify(entry)
          if (seen.has(key)) return false
          seen.add(key)
          return true
        }),
      ]
      const serialized = serializeProjectStore(store, quarantinedProjects)
      if (!parseProjectStore(serialized)) {
        return false
      }
      if (requirePersistence && this.storage.setItemPersistently) {
        this.storage.setItemPersistently(AUTHORING_PROJECTS_STORAGE_KEY, serialized)
      } else {
        this.storage.setItem(AUTHORING_PROJECTS_STORAGE_KEY, serialized)
      }
      const readBack = this.storage.getItem(AUTHORING_PROJECTS_STORAGE_KEY)
      const verified = readBack !== null && parseProjectStore(readBack) !== undefined &&
        (!requirePersistence || readBack === serialized)
      if (verified) return true
      if (previous === null) {
        this.storage.removeItem(AUTHORING_PROJECTS_STORAGE_KEY)
      } else {
        this.storage.setItem(AUTHORING_PROJECTS_STORAGE_KEY, previous)
      }
      return false
    } catch {
      if (previous !== undefined) {
        try {
          if (previous === null) {
            this.storage.removeItem(AUTHORING_PROJECTS_STORAGE_KEY)
          } else {
            this.storage.setItem(AUTHORING_PROJECTS_STORAGE_KEY, previous)
          }
        } catch {
          // The storage implementation did not allow a rollback.
        }
      }
      return false
    }
  }

  createProject(
    store: AuthoringProjectStoreV1,
    name: string,
    session: AuthoringSession,
    options?: { readonly requirePersistence: boolean },
  ): AuthoringProjectLoadResult {
    const normalizedName = normalizeName(name)
    if (!normalizedName) {
      return { ok: false, message: 'Project name cannot be empty.' }
    }

    const projectId = allocateProjectId(store.projects, this.idGenerator)
    if (!projectId) {
      return { ok: false, message: 'A unique local project identity could not be allocated.' }
    }

    const nextStore: AuthoringProjectStoreV1 = {
      schemaVersion: 1,
      activeProjectId: projectId,
      projects: [
        ...store.projects,
        { projectId, name: normalizedName, session },
      ],
    }
    return this.save(nextStore, options?.requirePersistence)
      ? { ok: true, store: nextStore }
      : { ok: false, message: 'The new project could not be saved.' }
  }

  exportPortableProject(project: AuthoringProjectV1): string {
    return serializePortableAuthoringProject(project)
  }

  exportQuarantinedProjects(): string | undefined {
    try {
      const rawStore = this.storage.getItem(AUTHORING_PROJECTS_STORAGE_KEY)
      if (rawStore === null) return undefined
      const parsed = parseProjectStoreDetailed(rawStore)
      if (!parsed || parsed.quarantinedProjects.length === 0) {
        return undefined
      }
      // Verbatim raw entries only: valid projects are not included, and
      // storage is left untouched so export can never lose the originals.
      return JSON.stringify(
        {
          schemaVersion: 1,
          kind: 'innovative-novels-quarantined-authoring-projects',
          projects: parsed.quarantinedProjects,
        },
        null,
        2,
      )
    } catch {
      return undefined
    }
  }

  previewQuarantinedImport(
    serialized: string,
  ): AuthoringQuarantinedImportPreviewResult {
    const entries = parseQuarantinedBackup(serialized)
    if (!entries) {
      return {
        ok: false,
        code: 'QUARANTINED_IMPORT_INVALID',
        message: 'The quarantined drafts backup is not recognized. Existing projects were not changed.',
      }
    }
    // Read-only: no storage access, no ID allocation.
    return {
      ok: true,
      entries: entries.map((entry) => {
        const classified = classifyQuarantinedEntry(entry)
        return {
          name: classified.displayName,
          recoverable: classified.reason === 'recoverable',
          reason: classified.reason,
        }
      }),
    }
  }

  importQuarantinedProjects(
    store: AuthoringProjectStoreV1,
    serialized: string,
  ): AuthoringQuarantinedImportResult {
    const entries = parseQuarantinedBackup(serialized)
    if (!entries) {
      return {
        ok: false,
        code: 'QUARANTINED_IMPORT_INVALID',
        message: 'The quarantined drafts backup is not recognized. Existing projects were not changed.',
      }
    }

    const projects = [...store.projects]
    const importedProjectIds: string[] = []
    const recoveredEntries: unknown[] = []
    const stillQuarantined: unknown[] = []
    for (const entry of entries) {
      const { name, session, sourceProjectId, reason } = classifyQuarantinedEntry(entry)
      if (reason !== 'recoverable' || !name || !session || !sourceProjectId) {
        stillQuarantined.push(entry)
        continue
      }
      // Fresh identity: the original ID may be the reason it was
      // quarantined (duplicate) or may collide with a live project.
      const importedProjectId = allocateProjectId(
        projects,
        this.idGenerator,
        sourceProjectId,
      )
      const importedSession = importedProjectId
        ? remapProjectLocalIdentity(session, sourceProjectId, importedProjectId)
        : undefined
      if (!importedProjectId || !importedSession) {
        stillQuarantined.push(entry)
        continue
      }
      projects.push({ projectId: importedProjectId, name, session: importedSession })
      importedProjectIds.push(importedProjectId)
      recoveredEntries.push(entry)
    }

    const nextStore: AuthoringProjectStoreV1 = {
      schemaVersion: 1,
      activeProjectId: importedProjectIds[0] ?? store.activeProjectId,
      projects,
    }
    if (!this.saveWithQuarantine(nextStore, false, stillQuarantined, recoveredEntries)) {
      return {
        ok: false,
        code: 'PERSISTENCE_FAILED',
        message: 'The quarantined drafts could not be saved. Existing projects were not changed.',
      }
    }
    return {
      ok: true,
      store: nextStore,
      importedProjectIds,
      stillQuarantinedCount: stillQuarantined.length,
    }
  }

  importPortableProject(
    store: AuthoringProjectStoreV1,
    serialized: string,
  ): AuthoringProjectImportResult {
    const parsed = parsePortableAuthoringProject(serialized)
    if (!parsed.ok) return parsed

    const sourceProjectId = parsed.project.project.projectId
    const importedProjectId = allocateProjectId(
      store.projects,
      this.idGenerator,
      sourceProjectId,
    )
    if (!importedProjectId) {
      return {
        ok: false,
        code: 'PROJECT_ID_ALLOCATION_FAILED',
        message: 'A fresh local project identity could not be allocated.',
      }
    }

    const importedSession = remapProjectLocalIdentity(
      parsed.project.project.session,
      sourceProjectId,
      importedProjectId,
    )
    if (!importedSession) {
      return {
        ok: false,
        code: 'PROJECT_LOCAL_IDENTITY_INVALID',
        message: 'The saved Continuity Review batch belongs to a different project.',
      }
    }

    const importedProject: AuthoringProjectV1 = {
      projectId: importedProjectId,
      name: parsed.project.project.name,
      session: importedSession,
    }
    const nextStore: AuthoringProjectStoreV1 = {
      schemaVersion: 1,
      activeProjectId: importedProjectId,
      projects: [...store.projects, importedProject],
    }

    if (!this.save(nextStore)) {
      return {
        ok: false,
        code: 'PERSISTENCE_FAILED',
        message: 'The imported project could not be saved. Existing projects were not changed.',
      }
    }
    return { ok: true, store: nextStore, importedProjectId }
  }
}
