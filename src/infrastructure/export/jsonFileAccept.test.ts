import { expect, it } from 'vitest'
import { jsonFileAccept } from './jsonFileAccept'

it.each([
  ['web', '.json,application/json'],
  ['ios', '.json,application/json'],
  ['android', '.json,application/json,application/octet-stream,text/plain'],
])('lets the %s file picker select .json files', (platform, accept) => {
  expect(jsonFileAccept(platform)).toBe(accept)
})
