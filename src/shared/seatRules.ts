export interface RowSeatOccupancy {
  colNumber: number
  occupied: boolean
}

export interface OrphanValidationResult {
  valid: boolean
  reason?: string
}

function getSingleSeatGapCols(seats: RowSeatOccupancy[]): Set<number> {
  const sorted = [...seats].sort((a, b) => a.colNumber - b.colNumber)
  const gaps = new Set<number>()

  let idx = 0
  while (idx < sorted.length) {
    if (sorted[idx].occupied) {
      idx += 1
      continue
    }
    const start = idx
    while (idx < sorted.length && !sorted[idx].occupied) {
      idx += 1
    }
    const runLength = idx - start
    if (runLength === 1) {
      gaps.add(sorted[start].colNumber)
    }
  }

  return gaps
}

/**
 * Enforces the cinema no-1-seat-gap (orphan-seat) rule on hold acquisition.
 * Rejects selecting a seat if doing so creates a NEW isolated single available
 * seat in the row when non-orphan alternatives exist.
 */
export function validateNoOrphanGap(
  rowSeats: RowSeatOccupancy[],
  candidateCol: number,
): OrphanValidationResult {
  const candidate = rowSeats.find((s) => s.colNumber === candidateCol)
  if (!candidate || candidate.occupied) {
    return { valid: false, reason: 'Seat is no longer available.' }
  }

  const gapsBefore = getSingleSeatGapCols(rowSeats)
  const afterSeats = rowSeats.map((s) =>
    s.colNumber === candidateCol ? { ...s, occupied: true } : s,
  )
  const gapsAfter = getSingleSeatGapCols(afterSeats)

  const newGaps: number[] = []
  for (const col of gapsAfter) {
    if (!gapsBefore.has(col)) {
      newGaps.push(col)
    }
  }

  if (newGaps.length === 0) {
    return { valid: true }
  }

  // Check if any OTHER open seat in the row can be chosen without creating a new 1-seat gap
  const hasNonOrphanAlternative = rowSeats.some((alt) => {
    if (alt.occupied || alt.colNumber === candidateCol) return false
    const altAfter = rowSeats.map((s) =>
      s.colNumber === alt.colNumber ? { ...s, occupied: true } : s,
    )
    const altGaps = getSingleSeatGapCols(altAfter)
    for (const col of altGaps) {
      if (!gapsBefore.has(col)) return false
    }
    return true
  })

  if (!hasNonOrphanAlternative) {
    return { valid: true }
  }

  return {
    valid: false,
    reason: 'Avoid leaving a single isolated seat gap — choose an adjacent seat instead.',
  }
}
