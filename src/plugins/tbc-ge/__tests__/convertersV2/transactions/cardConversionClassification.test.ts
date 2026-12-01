// Exercise TBC settlement inference without changing financial transactions.
import { annotateTbcOperations } from '../../../cardConversions'
import { convertTransactionsV2 } from '../../../converters'
import { TransactionRecordV2Class } from '../../../common-tests/classes'
import { TbcHistoryV2, TransactionRecordV2 } from '../../../models'
import { AccountType, Movement, Transaction } from '../../../../../types/zenmoney'
import { adjustTransactions } from '../../../../../common/transactionGroupHandler'

const bookingDate = Date.parse('2026-06-04T20:00:00.000Z')
const cardIban = 'GE00TB0000000000000011'

// Policy cases keep the observed source discriminants and use synthetic customer
// values. The private read-only probe separately validates the real bank records.
function rawFx (id: number, accountId: number, amount: number, currency: string): TransactionRecordV2 {
  return {
    ...TransactionRecordV2Class.standard('კონვერტაცია', 'internal transfer', amount, currency,
      id, accountId, `${amount < 0 ? 'd' : 'c'}_${id}`, amount < 0 ? 'PAYMENTS' : 'INCOME', 'PAYMENTS', 5),
    typeCode: 'Fx',
    foreignId: null,
    secondaryId: `BM.Core:${id}`
  }
}

function rawPurchase (id = 2001, accountId = 202): TransactionRecordV2 {
  return {
    ...TransactionRecordV2Class.standard(
      'POS - TEST SHOP, 1100.00 RSD, Jun 1 2026 10:00AM, MCC:5411, 0001',
      'Card payment', -11, 'USD', id, accountId, `d_${id}`, 'SHOPPING', 'SHOPPING', 30),
    typeCode: 'XFerFcyIntraBank',
    foreignId: null,
    secondaryId: String(id)
  }
}

function history (accountId: number, currency: string, records: TransactionRecordV2[], iban = cardIban): TbcHistoryV2 {
  return {
    data: {
      account: { id: String(accountId), type: AccountType.ccard, title: 'Shared card', instrument: currency, syncIds: [iban], balance: 0 },
      currency,
      iban,
      id: String(accountId)
    },
    transactionsByDate: [{ date: bookingDate, transactions: records }],
    complete: true
  }
}

function histories (): TbcHistoryV2[] {
  return [
    history(101, 'EUR', [rawFx(1001, 101, -10, 'EUR')]),
    history(202, 'USD', [rawFx(1001, 202, 11, 'USD'), rawPurchase()])
  ]
}

function exchange (id = 1001): Transaction & { movements: [Movement, Movement] } {
  return {
    hold: false,
    date: new Date(bookingDate),
    movements: [
      { id: `d_${id}`, account: { id: '101' }, invoice: null, sum: -10, fee: 0 },
      { id: `c_${id}`, account: { id: '202' }, invoice: null, sum: 11, fee: 0 }
    ],
    merchant: null,
    comment: 'კონვერტაცია'
  }
}

it('matches the bank booking bucket even when the older purchase is filtered from normalized output', () => {
  const source = histories()
  const converted = source.flatMap(({ data, transactionsByDate }) =>
    convertTransactionsV2(transactionsByDate, new Date('2026-06-03T00:00:00.000Z'), data))
  const adjusted = adjustTransactions({ transactions: converted })

  expect(annotateTbcOperations(adjusted, source)).toEqual([{
    hold: false,
    date: new Date('2026-06-04T20:00:00.000Z'),
    movements: [
      { id: 'd_1001', account: { id: '101' }, invoice: null, sum: -10, fee: 0 },
      { id: 'c_1001', account: { id: '202' }, invoice: null, sum: 11, fee: 0 }
    ],
    merchant: null,
    comment: 'კონვერტაცია',
    tbcOperation: { kind: 'card_conversion', purchaseMovementId: 'd_2001' }
  }])
})

it('matches the observed local-currency POS type while retaining the same settlement guards', () => {
  const source = histories()
  source[1].data.currency = 'GEL'
  source[1].data.account.instrument = 'GEL'
  source[1].transactionsByDate[0].transactions = [
    rawFx(1001, 202, 30, 'GEL'),
    { ...rawPurchase(), amount: -30, currency: 'GEL', typeCode: 'XFerLcyIntraBank' }
  ]
  const transaction = exchange()
  transaction.movements[1].sum = 30

  expect(annotateTbcOperations([transaction], source)).toEqual([{
    ...transaction,
    tbcOperation: { kind: 'card_conversion', purchaseMovementId: 'd_2001' }
  }])
})

it.each([42, 0, -1, 'opaque-reference'])('keeps an exchange with the present source reference %p', reference => {
  const source = histories()
  source[0].transactionsByDate[0].transactions[0].foreignId = reference
  const transaction = exchange()

  expect(annotateTbcOperations([transaction], source)).toEqual([{
    ...transaction,
    tbcOperation: { kind: 'currency_exchange', reason: 'external_reference' }
  }])
})

it.each([
  { foreignId: undefined },
  { secondaryId: undefined },
  { secondaryId: '1001' },
  { typeCode: undefined },
  { transactionSubtype: 30 },
  { dispute: true },
  { entryType: 'BlockedTransaction' as const }
])('keeps an exchange with incomplete or non-settled FX evidence %p', change => {
  const source = histories()
  Object.assign(source[0].transactionsByDate[0].transactions[0], change)
  const transaction = exchange()

  expect(annotateTbcOperations([transaction], source)).toEqual([{
    ...transaction,
    tbcOperation: { kind: 'currency_exchange', reason: 'unmatched' }
  }])
})

it('keeps an unmatched exchange without claiming an external reference', () => {
  const source = histories()
  source[1].transactionsByDate[0].transactions.pop()
  const transaction = exchange()

  expect(annotateTbcOperations([transaction], source)).toEqual([{
    ...transaction,
    tbcOperation: { kind: 'currency_exchange', reason: 'unmatched' }
  }])
})

it('does not match a purchase from another booking bucket', () => {
  const source = histories()
  source[1].transactionsByDate[0].transactions.pop()
  source[1].transactionsByDate.push({ date: bookingDate - 86400000, transactions: [rawPurchase()] })
  const transaction = exchange()

  expect(annotateTbcOperations([transaction], source)).toEqual([{
    ...transaction,
    tbcOperation: { kind: 'currency_exchange', reason: 'unmatched' }
  }])
})

it('does not match a same-amount purchase on another account in the same card family', () => {
  const source = histories()
  source[1].transactionsByDate[0].transactions.pop()
  source.push(history(303, 'USD', [rawPurchase(2001, 303)]))
  const transaction = exchange()

  expect(annotateTbcOperations([transaction], source)).toEqual([{
    ...transaction,
    tbcOperation: { kind: 'currency_exchange', reason: 'unmatched' }
  }])
})

it('does not classify cross-product FX from equal account names and amounts', () => {
  const source = histories()
  source[1].data.iban = 'GE00TB0000000000000022'
  const transaction = exchange()

  expect(annotateTbcOperations([transaction], source)).toEqual([{
    ...transaction,
    tbcOperation: { kind: 'currency_exchange', reason: 'unmatched' }
  }])
})

it.each([
  { amount: -10.99 },
  { currency: 'EUR' },
  { accountId: 303 },
  { transactionSubtype: 5 },
  { entryType: 'BlockedTransaction' as const },
  { dispute: true },
  { title: 'ATM cash withdrawal' }
])('does not infer a purchase association from a mismatched or unbooked record %p', change => {
  const source = histories()
  Object.assign(source[1].transactionsByDate[0].transactions[1], change)
  const transaction = exchange()

  expect(annotateTbcOperations([transaction], source)).toEqual([{
    ...transaction,
    tbcOperation: { kind: 'currency_exchange', reason: 'unmatched' }
  }])
})

it('marks two matching purchases as new ambiguous evidence', () => {
  const source = histories()
  source[1].transactionsByDate[0].transactions.push(rawPurchase(2002))
  const transaction = exchange()

  expect(annotateTbcOperations([transaction], source)).toEqual([{
    ...transaction,
    tbcOperation: { kind: 'currency_exchange', reason: 'ambiguous' }
  }])
})

it('does not reuse one purchase for two FX pairs', () => {
  const source = histories()
  source[0].transactionsByDate[0].transactions.push(rawFx(1002, 101, -10, 'EUR'))
  source[1].transactionsByDate[0].transactions.push(rawFx(1002, 202, 11, 'USD'))
  const first = exchange()
  const second = exchange(1002)

  expect(annotateTbcOperations([first, second], source)).toEqual([
    { ...first, tbcOperation: { kind: 'currency_exchange', reason: 'ambiguous' } },
    { ...second, tbcOperation: { kind: 'currency_exchange', reason: 'ambiguous' } }
  ])
})

it('counts a referenced exchange when checking whether a purchase has a unique FX association', () => {
  const source = histories()
  const debit = rawFx(1002, 101, -10, 'EUR')
  debit.foreignId = 42
  source[0].transactionsByDate[0].transactions.push(debit)
  source[1].transactionsByDate[0].transactions.push(rawFx(1002, 202, 11, 'USD'))
  const transaction = exchange()

  expect(annotateTbcOperations([transaction], source)).toEqual([{
    ...transaction,
    tbcOperation: { kind: 'currency_exchange', reason: 'ambiguous' }
  }])
})

it('does not alter existing transactions or expose raw bank evidence', () => {
  const source = histories()
  const transaction = exchange()
  const original = JSON.stringify(transaction)
  const result = annotateTbcOperations([transaction], source)

  expect(JSON.stringify(transaction)).toBe(original)
  expect(result).toEqual([{
    ...transaction,
    tbcOperation: { kind: 'card_conversion', purchaseMovementId: 'd_2001' }
  }])
})

it.each([false, true])('counts competing FX credits even when their group is incomplete or has extra legs (%p)', extraLegs => {
  const source = histories()
  source[1].transactionsByDate[0].transactions.push(rawFx(1002, 202, 11, 'USD'))
  if (extraLegs) {
    source[0].transactionsByDate[0].transactions.push(rawFx(1002, 101, -9, 'EUR'))
    source.push(history(303, 'GEL', [rawFx(1002, 303, -3, 'GEL')]))
  }
  const transaction = exchange()

  expect(annotateTbcOperations([transaction], source)).toEqual([{
    ...transaction,
    tbcOperation: { kind: 'currency_exchange', reason: 'ambiguous' }
  }])
})

it.each([0, 1])('keeps FX visible when source history %p is incomplete', historyIndex => {
  const source = histories()
  source[historyIndex].complete = false
  const transaction = exchange()

  expect(annotateTbcOperations([transaction], source)).toEqual([{
    ...transaction,
    tbcOperation: { kind: 'currency_exchange', reason: 'unmatched' }
  }])
})

it.each([
  { foreignId: 42 },
  { currency: 'EUR' },
  { amount: -12 },
  { entryType: 'BlockedTransaction' as const }
])('keeps conflicting same-ID purchase evidence ambiguous (%p)', change => {
  const source = histories()
  source[1].transactionsByDate[0].transactions.push({ ...rawPurchase(), ...change })
  const transaction = exchange()

  expect(annotateTbcOperations([transaction], source)).toEqual([{
    ...transaction,
    tbcOperation: { kind: 'currency_exchange', reason: 'ambiguous' }
  }])
})

it.each([
  { transactionId: 1001, first: false },
  { transactionId: 1001, first: true },
  { transactionId: 1002, first: false },
  { transactionId: 1002, first: true }
])('preserves a conflicting reference regardless of source order or changed transaction ID (%p)', conflict => {
  const source = histories()
  const records = source[0].transactionsByDate[0].transactions
  const variant = { ...rawFx(1001, 101, -10, 'EUR'), transactionId: conflict.transactionId, foreignId: 42 }
  if (conflict.first) {
    records.unshift(variant)
  } else {
    records.push(variant)
  }
  const transaction = exchange()

  expect(annotateTbcOperations([transaction], source)).toEqual([{
    ...transaction,
    tbcOperation: { kind: 'currency_exchange', reason: 'external_reference' }
  }])
})

it('keeps a same-ID purchase with conflicting booking dates ambiguous', () => {
  const source = histories()
  source[1].transactionsByDate.push({ date: bookingDate - 86400000, transactions: [rawPurchase()] })
  const transaction = exchange()

  expect(annotateTbcOperations([transaction], source)).toEqual([{
    ...transaction,
    tbcOperation: { kind: 'currency_exchange', reason: 'ambiguous' }
  }])
})
