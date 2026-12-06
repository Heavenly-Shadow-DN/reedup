export type SchulteContent = 'numbers' | 'letters'
export type SchulteOrder = 'asc' | 'desc' | 'random'
export type SchulteSize = 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10

export type SchulteConfig = {
  size: SchulteSize
  content: SchulteContent
  order: SchulteOrder
  centerDot: boolean
  shuffleOnClick: boolean
}

export type SchulteCell = {
  id: string
  value: string
  index: number
}

export type SchulteAttempt = {
  id: string
  at: number
  size: SchulteSize
  content: SchulteContent
  order: SchulteOrder
  durationMs: number
  mistakes: number
}
