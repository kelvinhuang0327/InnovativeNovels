import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AuthoringSession } from '../../application/authoring/authoringSessionRepository'
import { createEmptyAuthoringSession } from '../../application/authoring/authoringSessionDefaults'
import {
  AUTHORING_SESSION_STORAGE_KEY,
  serializeAuthoringSession,
} from './localStorageAuthoringSessionRepository'
import {
  AUTHORING_PROJECTS_STORAGE_KEY,
  LocalStorageAuthoringProjectRepository,
} from './localStorageAuthoringProjectRepository'

function createSession(overrides: Partial<AuthoringSession> = {}): AuthoringSession {
  const generatedDraft = {
    title: '潮汐檔案',
    categoryLabel: '科幻懸疑',
    chapters: [
      { sequence: 1, title: '沉入海底的鐘', prose: ['第一段', '第二段'] },
    ],
  }
  return {
    ...createEmptyAuthoringSession(),
    spec: {
      premise: '潮水每天提早一分鐘退去。',
      genre: '科幻懸疑',
      titleHint: '潮汐檔案',
      instructions: '保留線索。',
      requestedChapterCount: 3,
    },
    storyBible: {
      characters: [{ name: '林澄', notes: '追查潮汐裝置。' }],
      worldRules: ['潮汐裝置會記錄沒有被選中的未來。'],
      openThreads: ['下一次低潮前找到第一座鐘。'],
      styleNotes: ['維持克制的科幻懸疑氛圍。'],
    },
    draft: {
      ...generatedDraft,
      status: 'DRAFT',
      quality: {
        status: 'WARNING',
        hardFailures: [],
        warnings: [],
      },
    },
    publicationPreparation: {
      publicationSlug: 'tide-archive',
      authorName: '林澄',
      description: '潮汐帶回遺失的記憶。',
      catalogSequence: 13,
    },
    targetPublishedBookId: 'book-tide-archive',
    basePublishedBookFingerprint: 'base-fingerprint-v1',
    ...overrides,
  }
}

describe('LocalStorageAuthoringProjectRepository', () => {
  afterEach(() => {
    window.localStorage.clear()
  })

  it('bootstraps a complete legacy session without deleting or rewriting legacy storage', () => {
    const session = createSession()
    const legacyRaw = serializeAuthoringSession(session)
    window.localStorage.setItem(AUTHORING_SESSION_STORAGE_KEY, legacyRaw)
    const repository = new LocalStorageAuthoringProjectRepository(
      window.localStorage,
      () => 'project-legacy',
    )

    const loaded = repository.load()

    expect(loaded.ok).toBe(true)
    if (!loaded.ok) return
    expect(loaded.store.projects).toHaveLength(1)
    expect(loaded.store.activeProjectId).toBe('project-legacy')
    expect(loaded.store.projects[0]).toEqual(
      expect.objectContaining({ name: '潮汐檔案' }),
    )
    expect(loaded.store.projects[0]?.session).toMatchObject({
      spec: session.spec,
      storyBible: session.storyBible,
      publicationPreparation: session.publicationPreparation,
      targetPublishedBookId: session.targetPublishedBookId,
      basePublishedBookFingerprint: session.basePublishedBookFingerprint,
      draft: expect.objectContaining({
        title: session.draft?.title,
        chapters: session.draft?.chapters,
      }),
    })
    expect(window.localStorage.getItem(AUTHORING_SESSION_STORAGE_KEY)).toBe(legacyRaw)
  })

  it('does not create a duplicate project on a second initialization', () => {
    const idGenerator = vi.fn(() => 'project-1')
    const repository = new LocalStorageAuthoringProjectRepository(
      window.localStorage,
      idGenerator,
    )

    const first = repository.load()
    const second = repository.load()

    expect(first.ok).toBe(true)
    expect(second.ok).toBe(true)
    if (first.ok && second.ok) {
      expect(second.store).toEqual(first.store)
      expect(second.store.projects).toHaveLength(1)
    }
    expect(idGenerator).toHaveBeenCalledTimes(1)
  })

  it('falls back to the first project when activeProjectId is invalid', () => {
    const sessionA = createSession({ targetPublishedBookId: 'book-a' })
    const sessionB = createSession({ targetPublishedBookId: undefined })
    window.localStorage.setItem(
      AUTHORING_PROJECTS_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 1,
        activeProjectId: 'missing-project',
        projects: [
          { projectId: 'project-a', name: 'A', session: JSON.parse(serializeAuthoringSession(sessionA)) },
          { projectId: 'project-b', name: 'B', session: JSON.parse(serializeAuthoringSession(sessionB)) },
        ],
      }),
    )

    const loaded = new LocalStorageAuthoringProjectRepository(window.localStorage).load()

    expect(loaded.ok).toBe(true)
    if (loaded.ok) {
      expect(loaded.store.activeProjectId).toBe('project-a')
      expect(loaded.store.projects).toHaveLength(2)
    }
  })

  it.each([
    ['malformed JSON', '{broken'],
    ['malformed nested session', JSON.stringify({
      schemaVersion: 1,
      activeProjectId: 'project-a',
      projects: [{ projectId: 'project-a', name: 'A', session: { schemaVersion: 99 } }],
    })],
  ])('fails safely for %s and leaves stored data unchanged', (_label, raw) => {
    window.localStorage.setItem(AUTHORING_PROJECTS_STORAGE_KEY, raw)

    const loaded = new LocalStorageAuthoringProjectRepository(window.localStorage).load()

    expect(loaded).toEqual({
      ok: false,
      message: 'Authoring project library data is malformed and was not changed.',
    })
    expect(window.localStorage.getItem(AUTHORING_PROJECTS_STORAGE_KEY)).toBe(raw)
  })

  it('recovers a valid draft beside a malformed project and preserves the malformed entry through save and reload', () => {
    const malformedProject = {
      projectId: 'project-broken',
      name: 'Broken',
      session: { schemaVersion: 99, draft: { title: '不可遺失的草稿' } },
    }
    window.localStorage.setItem(
      AUTHORING_PROJECTS_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 1,
        activeProjectId: 'project-broken',
        projects: [
          malformedProject,
          {
            projectId: 'project-a',
            name: 'A',
            session: JSON.parse(serializeAuthoringSession(createSession())),
          },
        ],
      }),
    )
    const repository = new LocalStorageAuthoringProjectRepository(window.localStorage)

    const loaded = repository.load()

    expect(loaded.ok).toBe(true)
    if (!loaded.ok) return
    expect(loaded.quarantinedProjectCount).toBe(1)
    expect(loaded.store.activeProjectId).toBe('project-a')
    expect(loaded.store.projects).toHaveLength(1)
    expect(loaded.store.projects[0]?.session.draft?.title).toBe('潮汐檔案')
    expect(
      JSON.parse(window.localStorage.getItem(AUTHORING_PROJECTS_STORAGE_KEY) ?? '{}')
        .projects,
    ).toContainEqual(malformedProject)

    const editedStore = {
      ...loaded.store,
      projects: loaded.store.projects.map((project) => ({
        ...project,
        session: {
          ...project.session,
          draft: project.session.draft
            ? { ...project.session.draft, title: '潮汐檔案（修訂）' }
            : project.session.draft,
        },
      })),
    }
    expect(repository.save(editedStore)).toBe(true)

    const reloaded = new LocalStorageAuthoringProjectRepository(
      window.localStorage,
    ).load()
    expect(reloaded.ok).toBe(true)
    if (reloaded.ok) {
      expect(reloaded.store.projects[0]?.session.draft?.title).toBe('潮汐檔案（修訂）')
    }
    expect(
      JSON.parse(window.localStorage.getItem(AUTHORING_PROJECTS_STORAGE_KEY) ?? '{}')
        .projects,
    ).toContainEqual(malformedProject)
  })

  it('keeps the first project and quarantines a later duplicate ID instead of failing the library', () => {
    const duplicateProject = {
      projectId: 'project-a',
      name: 'B',
      session: JSON.parse(serializeAuthoringSession(createSession())),
    }
    window.localStorage.setItem(
      AUTHORING_PROJECTS_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 1,
        activeProjectId: 'project-a',
        projects: [
          {
            projectId: 'project-a',
            name: 'A',
            session: JSON.parse(serializeAuthoringSession(createSession())),
          },
          duplicateProject,
        ],
      }),
    )

    const loaded = new LocalStorageAuthoringProjectRepository(window.localStorage).load()

    expect(loaded.ok).toBe(true)
    if (loaded.ok) {
      expect(loaded.store.projects.map((project) => project.name)).toEqual(['A'])
    }
    expect(
      JSON.parse(window.localStorage.getItem(AUTHORING_PROJECTS_STORAGE_KEY) ?? '{}')
        .projects,
    ).toContainEqual(duplicateProject)
  })

  it('exports only quarantined entries verbatim without changing storage', () => {
    const malformedProject = {
      projectId: 'project-broken',
      name: 'Broken',
      session: { schemaVersion: 99, draft: { title: '不可遺失的草稿' } },
    }
    const raw = JSON.stringify({
      schemaVersion: 1,
      activeProjectId: 'project-a',
      projects: [
        {
          projectId: 'project-a',
          name: 'A',
          session: JSON.parse(serializeAuthoringSession(createSession())),
        },
        malformedProject,
        'not-a-project',
      ],
    })
    window.localStorage.setItem(AUTHORING_PROJECTS_STORAGE_KEY, raw)
    const repository = new LocalStorageAuthoringProjectRepository(window.localStorage)

    const exported = repository.exportQuarantinedProjects()

    expect(exported).toBeDefined()
    expect(JSON.parse(exported ?? '{}')).toEqual({
      schemaVersion: 1,
      kind: 'innovative-novels-quarantined-authoring-projects',
      projects: [malformedProject, 'not-a-project'],
    })
    expect(exported).not.toContain('潮汐檔案')
    expect(window.localStorage.getItem(AUTHORING_PROJECTS_STORAGE_KEY)).toBe(raw)
  })

  it('returns undefined when there is nothing quarantined to export', () => {
    const repository = new LocalStorageAuthoringProjectRepository(window.localStorage)
    expect(repository.exportQuarantinedProjects()).toBeUndefined()

    expect(repository.load().ok).toBe(true)
    expect(repository.exportQuarantinedProjects()).toBeUndefined()

    window.localStorage.setItem(AUTHORING_PROJECTS_STORAGE_KEY, '{broken')
    expect(repository.exportQuarantinedProjects()).toBeUndefined()
    expect(window.localStorage.getItem(AUTHORING_PROJECTS_STORAGE_KEY)).toBe('{broken')
  })

  it('re-imports a quarantined backup: recoverable entries get fresh IDs, malformed stay quarantined', () => {
    const duplicateProject = {
      projectId: 'project-a',
      name: 'B',
      session: JSON.parse(serializeAuthoringSession(createSession())),
    }
    const malformedProject = {
      projectId: 'project-broken',
      name: 'Broken',
      session: { schemaVersion: 99 },
    }
    window.localStorage.setItem(
      AUTHORING_PROJECTS_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 1,
        activeProjectId: 'project-a',
        projects: [
          {
            projectId: 'project-a',
            name: 'A',
            session: JSON.parse(serializeAuthoringSession(createSession())),
          },
          duplicateProject,
          malformedProject,
        ],
      }),
    )
    const repository = new LocalStorageAuthoringProjectRepository(
      window.localStorage,
      () => 'project-recovered',
    )
    const loaded = repository.load()
    expect(loaded.ok).toBe(true)
    if (!loaded.ok) return
    const backup = repository.exportQuarantinedProjects()
    expect(backup).toBeDefined()

    const imported = repository.importQuarantinedProjects(loaded.store, backup ?? '')

    expect(imported.ok).toBe(true)
    if (!imported.ok) return
    expect(imported.importedProjectIds).toEqual(['project-recovered'])
    expect(imported.stillQuarantinedCount).toBe(1)
    expect(imported.store.projects.map((project) => project.name)).toEqual(['A', 'B'])
    expect(imported.store.activeProjectId).toBe('project-recovered')

    const reloaded = new LocalStorageAuthoringProjectRepository(
      window.localStorage,
    ).load()
    expect(reloaded.ok).toBe(true)
    if (reloaded.ok) {
      expect(reloaded.store.projects.map((project) => project.name)).toEqual(['A', 'B'])
      // The still-malformed entry is preserved exactly once, not duplicated
      // by carrying the original quarantine plus the re-imported copy.
      expect(reloaded.quarantinedProjectCount).toBe(1)
    }
    expect(
      JSON.parse(window.localStorage.getItem(AUTHORING_PROJECTS_STORAGE_KEY) ?? '{}')
        .projects,
    ).toContainEqual(malformedProject)
  })

  it('rejects an unrecognized quarantined backup without changing storage', () => {
    const repository = new LocalStorageAuthoringProjectRepository(window.localStorage)
    const loaded = repository.load()
    expect(loaded.ok).toBe(true)
    if (!loaded.ok) return
    const raw = window.localStorage.getItem(AUTHORING_PROJECTS_STORAGE_KEY)

    for (const invalid of ['{broken', '{"schemaVersion":1,"kind":"other","projects":[{}]}']) {
      const result = repository.importQuarantinedProjects(loaded.store, invalid)
      expect(result.ok).toBe(false)
      if (!result.ok) expect(result.code).toBe('QUARANTINED_IMPORT_INVALID')
    }
    expect(window.localStorage.getItem(AUTHORING_PROJECTS_STORAGE_KEY)).toBe(raw)
  })

  it('previews quarantined re-import recoverability read-only without consuming IDs', () => {
    const validSession = JSON.parse(serializeAuthoringSession(createSession()))
    const backup = JSON.stringify({
      schemaVersion: 1,
      kind: 'innovative-novels-quarantined-authoring-projects',
      projects: [
        { projectId: 'project-a', name: ' B ', session: validSession },
        { projectId: 'project-broken', name: 'Broken', session: { schemaVersion: 99 } },
        { projectId: '  ', name: 'NoId', session: validSession },
        'not-a-project',
      ],
    })
    const raw = '{"sentinel":true}'
    window.localStorage.setItem(AUTHORING_PROJECTS_STORAGE_KEY, raw)
    let idCalls = 0
    const repository = new LocalStorageAuthoringProjectRepository(
      window.localStorage,
      () => {
        idCalls += 1
        return 'unused-id'
      },
    )

    expect(repository.previewQuarantinedImport(backup)).toEqual({
      ok: true,
      entries: [
        { name: 'B', recoverable: true, reason: 'recoverable' },
        { name: 'Broken', recoverable: false, reason: 'invalid_session' },
        { name: 'NoId', recoverable: false, reason: 'missing_project_id' },
        { name: '未命名草稿', recoverable: false, reason: 'not_an_object' },
      ],
    })
    expect(repository.previewQuarantinedImport('{broken')).toEqual({
      ok: false,
      code: 'QUARANTINED_IMPORT_INVALID',
      message:
        'The quarantined drafts backup is not recognized. Existing projects were not changed.',
    })
    // Read-only: storage untouched and no fresh IDs allocated.
    expect(window.localStorage.getItem(AUTHORING_PROJECTS_STORAGE_KEY)).toBe(raw)
    expect(idCalls).toBe(0)
  })

  describe('quarantined re-import: preview and import make the same decision', () => {
    const valid = () => JSON.parse(serializeAuthoringSession(createSession()))
    const withBatch = (projectId: string | undefined) =>
      JSON.parse(
        serializeAuthoringSession(
          createSession({
            continuityReviewBatch: {
              schemaVersion: 1,
              ...(projectId === undefined ? {} : { projectId }),
              reviewedFromSequence: 1,
              reviewedToSequence: 1,
              sourceDraftFingerprint: 'draft-range-fingerprint',
              sourceBibleFingerprint: 'bible-fingerprint',
              generatedPrompt: 'Role: Novel Story Bible Continuity Review Agent',
              proposals: [],
              status: 'DRAFT',
            },
          }),
        ),
      )
    const cases: ReadonlyArray<[string, unknown, string]> = [
      ['valid entry', { projectId: 'p-1', name: 'A', session: valid() }, 'recoverable'],
      ['name with spaces', { projectId: 'p-1', name: '  A  ', session: valid() }, 'recoverable'],
      ['string entry', 'not-a-project', 'not_an_object'],
      ['null entry', null, 'not_an_object'],
      ['array entry', [1, 2], 'not_an_object'],
      ['blank name', { projectId: 'p-1', name: '   ', session: valid() }, 'missing_name'],
      ['numeric name', { projectId: 'p-1', name: 7, session: valid() }, 'missing_name'],
      ['no session', { projectId: 'p-1', name: 'A' }, 'invalid_session'],
      ['future schema', { projectId: 'p-1', name: 'A', session: { schemaVersion: 99 } }, 'invalid_session'],
      ['no project id', { name: 'A', session: valid() }, 'missing_project_id'],
      ['blank project id', { projectId: '  ', name: 'A', session: valid() }, 'missing_project_id'],
      ['numeric project id', { projectId: 42, name: 'A', session: valid() }, 'missing_project_id'],
      ['batch for another project', { projectId: 'p-1', name: 'A', session: withBatch('p-2') }, 'batch_belongs_to_other_project'],
      ['batch for this project', { projectId: 'p-1', name: 'A', session: withBatch('p-1') }, 'recoverable'],
      ['batch with no project', { projectId: 'p-1', name: 'A', session: withBatch(undefined) }, 'recoverable'],
    ]

    it.each(cases)('%s', (_label, entry, reason) => {
      const backup = JSON.stringify({
        schemaVersion: 1,
        kind: 'innovative-novels-quarantined-authoring-projects',
        projects: [entry],
      })
      let nextId = 0
      const repository = new LocalStorageAuthoringProjectRepository(
        window.localStorage,
        () => `fresh-${(nextId += 1)}`,
      )
      const loaded = repository.load()
      expect(loaded.ok).toBe(true)
      if (!loaded.ok) return

      const preview = repository.previewQuarantinedImport(backup)
      expect(preview.ok).toBe(true)
      if (!preview.ok) return
      expect(preview.entries[0].reason).toBe(reason)

      const imported = repository.importQuarantinedProjects(loaded.store, backup)
      expect(imported.ok).toBe(true)
      if (!imported.ok) return
      expect(imported.importedProjectIds.length === 1).toBe(preview.entries[0].recoverable)
      expect(imported.stillQuarantinedCount).toBe(preview.entries[0].recoverable ? 0 : 1)
    })
  })

  it('creates independent projects, normalizes names, and rejects empty names', () => {
    const ids = ['project-a', 'project-b']
    const repository = new LocalStorageAuthoringProjectRepository(
      window.localStorage,
      () => ids.shift() ?? 'unexpected',
    )
    const initial = repository.load()
    expect(initial.ok).toBe(true)
    if (!initial.ok) return

    expect(repository.createProject(initial.store, '   ', createSession())).toEqual({
      ok: false,
      message: 'Project name cannot be empty.',
    })
    const created = repository.createProject(
      initial.store,
      '  新故事測試  ',
      createSession({ targetPublishedBookId: undefined }),
    )

    expect(created.ok).toBe(true)
    if (created.ok) {
      expect(created.store.activeProjectId).toBe('project-b')
      expect(created.store.projects.map((project) => project.name)).toEqual([
        'Untitled Project',
        '新故事測試',
      ])
      expect(created.store.projects[0]?.session.targetPublishedBookId).toBeUndefined()
      expect(created.store.projects[1]?.session.targetPublishedBookId).toBeUndefined()
    }
  })

  it('preserves legacy data when project-store bootstrap cannot write', () => {
    const session = createSession()
    const legacyRaw = serializeAuthoringSession(session)
    const storage = {
      ...window.localStorage,
      getItem: window.localStorage.getItem.bind(window.localStorage),
      setItem: vi.fn(() => {
        throw new Error('quota')
      }),
    } as unknown as Storage
    window.localStorage.setItem(AUTHORING_SESSION_STORAGE_KEY, legacyRaw)

    const loaded = new LocalStorageAuthoringProjectRepository(storage).load()

    expect(loaded.ok).toBe(false)
    expect(window.localStorage.getItem(AUTHORING_SESSION_STORAGE_KEY)).toBe(legacyRaw)
  })
})
