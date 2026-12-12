import type { AuthoringSession } from './authoringSessionRepository'

export interface AuthoringProjectV1 {
  readonly projectId: string
  readonly name: string
  readonly session: AuthoringSession
}
export interface AuthoringProjectStoreV1 {
  readonly schemaVersion: 1
  readonly activeProjectId: string
  readonly projects: readonly AuthoringProjectV1[]
}

export type AuthoringProjectLoadResult =
  | {
      readonly ok: true
      readonly store: AuthoringProjectStoreV1
      // Malformed entries quarantined in storage (preserved, not loaded),
      // so the UI can tell the user they exist instead of hiding them.
      readonly quarantinedProjectCount?: number
    }
  | { readonly ok: false; readonly message: string }

export type AuthoringProjectOperationResult = AuthoringProjectLoadResult

export type AuthoringProjectImportResult =
  | {
      readonly ok: true
      readonly store: AuthoringProjectStoreV1
      readonly importedProjectId: string
    }
  | {
      readonly ok: false
      readonly code: string
      readonly message: string
    }

export type AuthoringQuarantinedImportResult =
  | {
      readonly ok: true
      readonly store: AuthoringProjectStoreV1
      // Entries that validate again (e.g. repaired outside the app, or a
      // duplicate ID) are recovered under fresh local identities.
      readonly importedProjectIds: readonly string[]
      // Entries that are still malformed stay quarantined, never dropped.
      readonly stillQuarantinedCount: number
    }
  | {
      readonly ok: false
      readonly code: string
      readonly message: string
    }

export interface AuthoringQuarantinedImportPreviewEntry {
  readonly name: string
  // Read-only prediction from the same decision the confirmed import uses;
  // only fresh-ID allocation or persistence at confirm time can still differ.
  readonly recoverable: boolean
  // Why an entry stays quarantined; 'recoverable' when it can be re-imported.
  readonly reason: AuthoringQuarantinedEntryReason
}

export type AuthoringQuarantinedEntryReason =
  | 'recoverable'
  | 'not_an_object'
  | 'missing_name'
  | 'invalid_session'
  | 'missing_project_id'
  | 'batch_belongs_to_other_project'

export type AuthoringQuarantinedImportPreviewResult =
  | {
      readonly ok: true
      readonly entries: readonly AuthoringQuarantinedImportPreviewEntry[]
    }
  | {
      readonly ok: false
      readonly code: string
      readonly message: string
    }

export interface AuthoringProjectRepository {
  load(): AuthoringProjectLoadResult
  save(store: AuthoringProjectStoreV1): boolean
  createProject(
    store: AuthoringProjectStoreV1,
    name: string,
    session: AuthoringSession,
    options?: { readonly requirePersistence: boolean },
  ): AuthoringProjectOperationResult
  exportPortableProject(project: AuthoringProjectV1): string
  // Raw JSON backup of quarantined (malformed, preserved) entries only,
  // so they can be inspected/recovered outside the app. Undefined when
  // there is nothing quarantined. Never deletes or rewrites storage.
  exportQuarantinedProjects(): string | undefined
  // Read-only preview of a quarantined-projects backup: predicts per entry
  // whether it is recoverable or still malformed, without writing storage.
  previewQuarantinedImport(
    serialized: string,
  ): AuthoringQuarantinedImportPreviewResult
  // Re-import a quarantined-projects backup produced by
  // exportQuarantinedProjects(). Recoverable entries join the library
  // under fresh IDs; still-malformed entries return to quarantine.
  importQuarantinedProjects(
    store: AuthoringProjectStoreV1,
    serialized: string,
  ): AuthoringQuarantinedImportResult
  importPortableProject(
    store: AuthoringProjectStoreV1,
    serialized: string,
  ): AuthoringProjectImportResult
}

export function getActiveProject(
  store: AuthoringProjectStoreV1,
): AuthoringProjectV1 {
  return (
    store.projects.find((project) => project.projectId === store.activeProjectId) ??
    store.projects[0]
  )
}

export function replaceProjectSession(
  store: AuthoringProjectStoreV1,
  projectId: string,
  session: AuthoringSession,
): AuthoringProjectStoreV1 {
  return {
    ...store,
    projects: store.projects.map((project) =>
      project.projectId === projectId ? { ...project, session } : project,
    ),
  }
}

export function withActiveProject(
  store: AuthoringProjectStoreV1,
  activeProjectId: string,
): AuthoringProjectStoreV1 {
  return { ...store, activeProjectId }
}
