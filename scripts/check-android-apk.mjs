import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Checks a built debug APK, then copies it next to itself under the name CI
 * publishes: innovative-novels-<version>-<commit>-debug.apk.
 *
 *   node scripts/check-android-apk.mjs <apk> <commit>
 *
 * What the APK must contain comes from the sources it was built from: the
 * Gradle files for its identity, src/infrastructure/content/books for the
 * books. The identity inside the APK is read with the Android SDK's aapt2
 * (needs ANDROID_HOME), the book files with unzip.
 */
const BOOKS_DIR = 'src/infrastructure/content/books'
const APK_ASSETS_DIR = 'assets/public/assets'

const matchOf = (text, pattern) => pattern.exec(text)?.[1]

export function readExpectedIdentity(rootDir) {
  const read = (file) => fs.readFileSync(path.join(rootDir, file), 'utf8')
  const app = read('android/app/build.gradle')
  return {
    applicationId: matchOf(app, /^\s*applicationId "([^"]+)"/m),
    versionCode: matchOf(app, /^\s*versionCode (\d+)/m),
    versionName: matchOf(app, /^\s*versionName "([^"]+)"/m),
    minSdk: matchOf(
      read('android/variables.gradle'),
      /^\s*minSdkVersion = (\d+)/m,
    ),
  }
}

/** `{ 'book-tide-city': Buffer }` for every published book. */
export function readSourceBooks(rootDir) {
  const booksDir = path.join(rootDir, BOOKS_DIR)
  return Object.fromEntries(
    fs
      .readdirSync(booksDir)
      .filter((file) => file.endsWith('.json'))
      .sort()
      .map((file) => [
        path.basename(file, '.json'),
        fs.readFileSync(path.join(booksDir, file)),
      ]),
  )
}

/** Parses `aapt2 dump badging`; older aapt2 prints minSdk as sdkVersion. */
export function parseBadging(badging) {
  const packageLine = matchOf(badging, /^package: (.*)$/m) ?? ''
  return {
    applicationId: matchOf(packageLine, /\bname='([^']*)'/),
    versionCode: matchOf(packageLine, /\bversionCode='([^']*)'/),
    versionName: matchOf(packageLine, /\bversionName='([^']*)'/),
    minSdk: matchOf(badging, /^(?:minSdkVersion|sdkVersion):'([^']*)'/m),
  }
}

export function findIdentityViolations(actual, expected) {
  return Object.keys(expected).flatMap((key) => {
    if (expected[key] === undefined) {
      return [`${key} was not found in the Gradle files`]
    }
    return actual[key] === expected[key]
      ? []
      : [`${key} is ${actual[key] ?? 'missing'}, expected ${expected[key]}`]
  })
}

/** Every source book must be in the APK exactly once, byte for byte. */
export function findBookViolations(apkPath, sourceBooks) {
  const unzip = (...args) =>
    execFileSync('unzip', args, { maxBuffer: 64 * 1024 * 1024 })
  const names = Object.keys(sourceBooks)
  if (names.length === 0) {
    return [`no books found in ${BOOKS_DIR}`]
  }

  const apkFiles = unzip('-Z1', apkPath).toString('utf8').split('\n')
  return names.flatMap((name) => {
    // Vite adds an 8-character content hash to each file name.
    const pattern = new RegExp(`^${APK_ASSETS_DIR}/${name}-[\\w-]{8}\\.json$`)
    const found = apkFiles.filter((file) => pattern.test(file))
    if (found.length !== 1) {
      return [`${name} has ${found.length} files in the APK, expected 1`]
    }
    return unzip('-p', apkPath, found[0]).equals(sourceBooks[name])
      ? []
      : [`${name} in the APK differs from ${BOOKS_DIR}/${name}.json`]
  })
}

export function publishedApkName({ versionName }, commit) {
  return `innovative-novels-${versionName}-${commit.slice(0, 7)}-debug.apk`
}

/** aapt2 of the newest installed build-tools. */
function findAapt2() {
  const sdkDir = process.env.ANDROID_HOME
  if (!sdkDir) {
    throw new Error('ANDROID_HOME is not set')
  }
  const buildToolsDir = path.join(sdkDir, 'build-tools')
  const newest = fs
    .readdirSync(buildToolsDir)
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .at(-1)
  return path.join(buildToolsDir, newest, 'aapt2')
}

function main([apkPath, commit]) {
  if (!apkPath || !/^[0-9a-f]{7,40}$/.test(commit ?? '')) {
    console.error('Usage: node scripts/check-android-apk.mjs <apk> <commit>')
    process.exit(1)
  }

  const rootDir = process.cwd()
  const badging = execFileSync(findAapt2(), ['dump', 'badging', apkPath], {
    encoding: 'utf8',
  })
  const actual = parseBadging(badging)
  const sourceBooks = readSourceBooks(rootDir)
  const violations = [
    ...findIdentityViolations(actual, readExpectedIdentity(rootDir)),
    ...findBookViolations(apkPath, sourceBooks),
  ]
  if (violations.length > 0) {
    for (const violation of violations) {
      console.error(`Android APK check failed: ${violation}`)
    }
    process.exit(1)
  }

  const apk = fs.readFileSync(apkPath)
  const name = publishedApkName(actual, commit)
  fs.copyFileSync(apkPath, path.join(path.dirname(apkPath), name))
  console.log(
    `Android APK: ${actual.applicationId} ${actual.versionName}` +
      ` (${actual.versionCode}), minSdk ${actual.minSdk},` +
      ` ${Object.keys(sourceBooks).length} books\n` +
      `File: ${name}\n` +
      `Size: ${apk.length} bytes\n` +
      `SHA-256: ${createHash('sha256').update(apk).digest('hex')}`,
  )
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2))
}
