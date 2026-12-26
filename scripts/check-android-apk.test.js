// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  parseBadging,
  readExpectedIdentity,
  readSourceBooks,
} from './check-android-apk.mjs'

const COMMIT = '0123456789abcdef0123456789abcdef01234567'
const expected = readExpectedIdentity(process.cwd())
const sourceBooks = readSourceBooks(process.cwd())
const bookNames = Object.keys(sourceBooks)

const badgingFor = (identity, minSdkKey = 'minSdkVersion') =>
  `package: name='${identity.applicationId}' versionCode='${identity.versionCode}'` +
  ` versionName='${identity.versionName}' platformBuildVersionName='16'` +
  ` platformBuildVersionCode='36' compileSdkVersion='36'` +
  ` compileSdkVersionCodename='16'\n` +
  `${minSdkKey}:'${identity.minSdk}'\ntargetSdkVersion:'36'\n`

describe('the expectations read from the repository', () => {
  it('cover the app identity and all 13 books', () => {
    expect(expected).toEqual({
      applicationId: 'com.innovativenovels.app',
      versionCode: expect.stringMatching(/^\d+$/),
      versionName: expect.stringMatching(/^\d+\.\d+/),
      minSdk: '24',
    })
    expect(bookNames).toHaveLength(13)
  })
})

describe('parseBadging', () => {
  it.each(['minSdkVersion', 'sdkVersion'])('reads minSdk from %s', (key) => {
    expect(parseBadging(badgingFor(expected, key))).toEqual(expected)
  })
})

describe('check-android-apk command', () => {
  let workDir
  let apkPath

  beforeEach(() => {
    workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-android-apk-'))
    apkPath = path.join(workDir, 'app-debug.apk')
  })

  afterEach(() => {
    fs.rmSync(workDir, { recursive: true, force: true })
  })

  const writeFile = (file, content, mode) => {
    const target = path.join(workDir, file)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, content, { mode })
  }

  /** A zip laid out like the APK, holding the given books. */
  const writeApk = (books) => {
    writeFile('apk/assets/public/index.html', '<!doctype html>')
    for (const [name, content] of Object.entries(books)) {
      writeFile(`apk/assets/public/assets/${name}-Ab_9-xYz.json`, content)
    }
    execFileSync('zip', ['-qr', apkPath, 'assets'], {
      cwd: path.join(workDir, 'apk'),
    })
  }

  /** Runs the real command against an SDK whose aapt2 reports `identity`. */
  const run = (identity = expected) => {
    writeFile('sdk/badging.txt', badgingFor(identity))
    writeFile('sdk/build-tools/9.0.0/aapt2', '#!/bin/sh\nexit 1\n', 0o755)
    writeFile(
      'sdk/build-tools/36.0.0/aapt2',
      `#!/bin/sh\ncat "${path.join(workDir, 'sdk/badging.txt')}"\n`,
      0o755,
    )
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      ['scripts/check-android-apk.mjs', apkPath, COMMIT],
      {
        encoding: 'utf8',
        env: { ...process.env, ANDROID_HOME: path.join(workDir, 'sdk') },
      },
    )
    return { status, stdout, stderr }
  }

  const publishedFiles = () =>
    fs.readdirSync(workDir).filter((file) => file.startsWith('innovative-'))

  it('names a complete APK after its version and commit', () => {
    writeApk(sourceBooks)

    const { status, stdout, stderr } = run()

    expect(stderr).toBe('')
    expect(status).toBe(0)
    const name = `innovative-novels-${expected.versionName}-0123456-debug.apk`
    expect(publishedFiles()).toEqual([name])
    const apk = fs.readFileSync(path.join(workDir, name))
    expect(stdout).toContain('minSdk 24, 13 books')
    expect(stdout).toContain(`Size: ${apk.length} bytes`)
    expect(stdout).toContain(createHash('sha256').update(apk).digest('hex'))
  })

  it.each(bookNames)('rejects an APK without %s', (missing) => {
    writeApk(
      Object.fromEntries(
        Object.entries(sourceBooks).filter(([name]) => name !== missing),
      ),
    )

    const { status, stderr } = run()

    expect(status).toBe(1)
    expect(stderr).toBe(
      `Android APK check failed: ${missing} has 0 files in the APK, expected 1\n`,
    )
    expect(publishedFiles()).toEqual([])
  })

  it('rejects a truncated book', () => {
    const content = sourceBooks['book-tide-city']
    writeApk({
      ...sourceBooks,
      'book-tide-city': content.subarray(0, content.length - 1),
    })

    const { status, stderr } = run()

    expect(status).toBe(1)
    expect(stderr).toContain('book-tide-city in the APK differs from')
    expect(publishedFiles()).toEqual([])
  })

  it.each([
    ['applicationId', 'com.example.other'],
    ['versionCode', '999'],
    ['versionName', '9.9'],
    ['minSdk', '26'],
  ])('rejects a wrong %s', (key, value) => {
    writeApk(sourceBooks)

    const { status, stderr } = run({ ...expected, [key]: value })

    expect(status).toBe(1)
    expect(stderr).toBe(
      `Android APK check failed: ${key} is ${value}, expected ${expected[key]}\n`,
    )
    expect(publishedFiles()).toEqual([])
  })
})
