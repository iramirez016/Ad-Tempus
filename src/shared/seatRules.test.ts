import test from 'node:test'
import assert from 'node:assert/strict'
import { validateNoOrphanGap, type RowSeatOccupancy } from './seatRules.ts'

function makeRow(occupiedCols: number[]): RowSeatOccupancy[] {
  return Array.from({ length: 8 }, (_, idx) => ({
    colNumber: idx + 1,
    occupied: occupiedCols.includes(idx + 1),
  }))
}

test('allows picking edge or center seats when no 1-seat gap is created', () => {
  const row = makeRow([])
  assert.equal(validateNoOrphanGap(row, 1).valid, true)
  assert.equal(validateNoOrphanGap(row, 4).valid, true)
  assert.equal(validateNoOrphanGap(row, 8).valid, true)
})

test('rejects picking col 2 in an empty row because col 1 becomes a 1-seat gap', () => {
  const row = makeRow([])
  const res = validateNoOrphanGap(row, 2)
  assert.equal(res.valid, false)
  assert.match(res.reason ?? '', /isolated seat gap/i)
})

test('rejects leaving a 1-seat gap between user seat and already booked seat', () => {
  const row = makeRow([4, 5])
  // Picking col 2 leaves col 1 and col 3 isolated
  assert.equal(validateNoOrphanGap(row, 2).valid, false)
  // Picking col 3 next to booked col 4 leaves [1, 2] open -> valid!
  assert.equal(validateNoOrphanGap(row, 3).valid, true)
})

test('allows filling an existing 1-seat gap', () => {
  const row = makeRow([1, 3])
  assert.equal(validateNoOrphanGap(row, 2).valid, true)
})
