// Annotate inferred card settlement conversions without changing their movements.
import { isEqual } from 'lodash'
import { AccountType, Movement, Transaction } from '../../types/zenmoney'
import { FetchHistoryV2Data, TbcHistoryV2, TbcOperation, TbcTransaction, TransactionRecordV2 } from './models'

interface SourceMovement {
  data: FetchHistoryV2Data
  bookingDate: number
  complete: boolean
  ambiguous: boolean
  record: TransactionRecordV2
}

function sourceKey (source: SourceMovement): string {
  return `${source.data.account.id}:${source.record.movementId ?? ''}`
}

function movementKey (movement: Movement): string | null {
  if (!('id' in movement.account) || movement.id == null) {
    return null
  }
  return `${movement.account.id}:${movement.id}`
}

function collectSource (histories: TbcHistoryV2[]): SourceMovement[] {
  return histories.flatMap(({ data, transactionsByDate, complete }) =>
    transactionsByDate.flatMap(bucket => bucket.transactions
      .filter(record => String(record.accountId) === data.account.id)
      .map(record => ({ data, bookingDate: bucket.date, complete, ambiguous: false, record }))))
}

function sameSourceEvidence (left: SourceMovement, right: SourceMovement): boolean {
  return left.bookingDate === right.bookingDate && left.complete === right.complete &&
    left.data.iban === right.data.iban && left.data.account.type === right.data.account.type &&
    left.data.currency === right.data.currency && isEqual(left.record, right.record)
}

function deduplicateSource (source: SourceMovement[]): SourceMovement[] {
  const byIdentity = new Map<string, SourceMovement[]>()
  for (const movement of source) {
    const key = sourceKey(movement)
    const variants = byIdentity.get(key) ?? []
    if (variants.some(previous => sameSourceEvidence(previous, movement))) {
      continue
    }
    // Retain conflicting versions of the same identity as negative evidence.
    for (const previous of variants) {
      previous.ambiguous = true
      movement.ambiguous = true
    }
    variants.push(movement)
    byIdentity.set(key, variants)
  }
  return Array.from(byIdentity.values()).flat()
}

function groupFx (source: SourceMovement[]): Map<number, SourceMovement[]> {
  const groups = new Map<number, SourceMovement[]>()
  for (const movement of source) {
    const record = movement.record
    if ((record.typeCode !== 'Fx' && record.transactionSubtype !== 5) ||
      !Number.isSafeInteger(record.transactionId) || record.transactionId <= 0) {
      continue
    }
    const group = groups.get(record.transactionId) ?? []
    group.push(movement)
    groups.set(record.transactionId, group)
  }
  return groups
}

function isSettled (source: SourceMovement): boolean {
  const record = source.record
  return record.entryType === 'StandardMovement' &&
    (record.dispute === null || (typeof record.dispute === 'boolean' && !record.dispute)) &&
    typeof record.movementId === 'string' && record.movementId.length > 0 &&
    Number.isFinite(record.amount) && Number.isFinite(source.bookingDate)
}

function isPurchase (source: SourceMovement): boolean {
  const record = source.record
  return isSettled(source) && source.data.account.type === AccountType.ccard &&
    (record.typeCode === 'XFerFcyIntraBank' || record.typeCode === 'XFerLcyIntraBank') && record.transactionSubtype === 30 &&
    record.foreignId === null && typeof record.secondaryId === 'string' && /^\d+$/.test(record.secondaryId) &&
    typeof record.title === 'string' && record.title.startsWith('POS - ') && record.amount < 0
}

function pairedCredit (group: SourceMovement[]): SourceMovement | null {
  if (group.length !== 2 || !group.every(isSettled)) {
    return null
  }
  const debit = group.find(source => source.record.amount < 0)
  const credit = group.find(source => source.record.amount > 0)
  if (debit == null || credit == null || debit.record.currency === credit.record.currency ||
    debit.data.account.id === credit.data.account.id || debit.bookingDate !== credit.bookingDate) {
    return null
  }
  if (debit.data.account.type !== AccountType.ccard || credit.data.account.type !== AccountType.ccard ||
    debit.data.iban.length === 0 || debit.data.iban !== credit.data.iban) {
    return null
  }
  return credit
}

function matchesPurchase (credit: SourceMovement, purchase: SourceMovement): boolean {
  return purchase.bookingDate === credit.bookingDate &&
    purchase.data.iban === credit.data.iban && purchase.data.account.id === credit.data.account.id &&
    purchase.record.currency === credit.record.currency && -purchase.record.amount === credit.record.amount
}

function purchaseCandidates (groups: Map<number, SourceMovement[]>, source: SourceMovement[]): Map<number, SourceMovement[]> {
  const purchases = source.filter(isPurchase)
  const candidates = new Map<number, SourceMovement[]>()
  for (const [id, group] of groups) {
    // Incomplete and multi-leg FX can still compete for the same purchase.
    // Strict pair validation is only required for positive classification.
    const credits = group.filter(source => isSettled(source) && source.record.amount > 0 &&
      source.data.account.type === AccountType.ccard && source.data.iban.length > 0)
    candidates.set(id, purchases.filter(purchase => credits.some(credit => matchesPurchase(credit, purchase))))
  }
  return candidates
}

function purchaseClaims (candidates: Map<number, SourceMovement[]>): Map<string, number> {
  const claims = new Map<string, number>()
  for (const purchases of candidates.values()) {
    for (const purchase of purchases) {
      const key = sourceKey(purchase)
      claims.set(key, (claims.get(key) ?? 0) + 1)
    }
  }
  return claims
}

function isAutomaticFxEvidence (source: SourceMovement): boolean {
  const record = source.record
  // Null is the observed absence of a reference; undefined or schema drift is insufficient.
  return source.complete && isSettled(source) && record.typeCode === 'Fx' && record.transactionSubtype === 5 &&
    record.foreignId === null && typeof record.secondaryId === 'string' && /^BM\.Core:\d+$/.test(record.secondaryId)
}

function inferOperation (group: SourceMovement[], purchases: SourceMovement[], claims: Map<string, number>): TbcOperation {
  if (group.some(source => source.record.foreignId != null)) {
    return { kind: 'currency_exchange', reason: 'external_reference' }
  }
  if (group.some(source => source.ambiguous) || purchases.some(source => source.ambiguous) ||
    group.length > 2 || purchases.length > 1 ||
    purchases.some(purchase => (claims.get(sourceKey(purchase)) ?? 0) > 1)) {
    return { kind: 'currency_exchange', reason: 'ambiguous' }
  }
  const purchaseId = purchases[0]?.record.movementId
  if (pairedCredit(group) == null || purchases.length !== 1 || purchaseId == null || !purchases[0].complete ||
    !group.every(isAutomaticFxEvidence)) {
    return { kind: 'currency_exchange', reason: 'unmatched' }
  }
  return { kind: 'card_conversion', purchaseMovementId: purchaseId }
}

function sourceGroup (transaction: Transaction, byMovement: Map<string, SourceMovement[]>, groups: Map<number, SourceMovement[]>): SourceMovement[] | null {
  if (transaction.movements.length !== 2) {
    return null
  }
  const source = transaction.movements.map(movement => {
    const key = movementKey(movement)
    return key == null ? [] : byMovement.get(key) ?? []
  })
  if (!source[0].some(left => source[1].some(right => left.record.transactionId === right.record.transactionId))) {
    return null
  }
  // Include every variant, even if a conflicting record changed its group ID.
  const ids = new Set(source.flat().map(movement => movement.record.transactionId))
  const related = Array.from(ids).flatMap(id => groups.get(id) ?? [])
  return related.length === 0 ? null : related
}

function matchesOutput (transaction: Transaction, group: SourceMovement[]): boolean {
  return transaction.hold === false && transaction.movements.every(movement =>
    movement.fee === 0 && group.some(source => sourceKey(source) === movementKey(movement) && source.record.amount === movement.sum))
}

export function annotateTbcOperations (transactions: Transaction[], histories: TbcHistoryV2[]): TbcTransaction[] {
  // The raw booking bucket survives even when POS parsing dates a purchase earlier
  // and the incremental fromDate filter omits it from the normalized transactions.
  const source = deduplicateSource(collectSource(histories))
    .filter(movement => movement.record.currency === movement.data.currency)
  const groups = groupFx(source)
  const byMovement = new Map<string, SourceMovement[]>()
  for (const movement of source) {
    const key = sourceKey(movement)
    const variants = byMovement.get(key) ?? []
    variants.push(movement)
    byMovement.set(key, variants)
  }
  const candidates = purchaseCandidates(groups, source)
  const claims = purchaseClaims(candidates)

  return transactions.map(transaction => {
    const group = sourceGroup(transaction, byMovement, groups)
    if (group == null) {
      return transaction
    }
    const purchases = candidates.get(group[0].record.transactionId) ?? []
    const operation = inferOperation(group, purchases, claims)
    const tbcOperation: TbcOperation = operation.kind === 'card_conversion' && !matchesOutput(transaction, group)
      ? { kind: 'currency_exchange', reason: 'unmatched' }
      : operation
    return { ...transaction, tbcOperation }
  })
}
