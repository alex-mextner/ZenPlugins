// Keep private TBC annotations behind the consuming adapter's explicit capability.
import { fetchHistoryV2 } from '../fetchApi'
import { TransactionRecordV2Class } from '../common-tests/classes'
import { patchTransactions } from '../../../common/adapters'

jest.mock('../api', () => ({
  loginV2: jest.fn(),
  fetchAccountsV2: jest.fn(),
  fetchCardsV2: jest.fn(),
  fetchDepositsV2: jest.fn(),
  fetchLoansV2: jest.fn(),
  fetchTransactionsV2: jest.fn(),
  fetchDepositStatementsV2: jest.fn()
}))

// The configured esbuild transformer does not hoist mocks above static imports.
const { fetchAccountsV2, fetchCardsV2, fetchDepositsV2, fetchLoansV2, fetchTransactionsV2, loginV2 } = require('../api')
const { scrape } = require('../index')

const { Response } = global
const originalZenMoney = global.ZenMoney
const originalFetch = global.fetch
const bookingDate = Date.parse('2026-06-04T20:00:00.000Z')

// Synthetic source records retain the observed TBC discriminants and graph shape.
const product = {
  iban: 'GE00TB0000000000000011',
  friendlyName: 'Shared',
  totalBalance: 0,
  currency: 'GEL',
  primary: true,
  operations: [],
  canBePrimary: true,
  isChildCard: false,
  isCreditCard: false,
  cardUsageType: 0,
  type: 'Card',
  typeText: 'Card',
  subType: 'Debit',
  subTypeText: 'Debit',
  hasPrefix: true,
  cards: [{
    id: 'test-card',
    blockedAmount: 0,
    numberSuffix: '0001',
    isCardActivated: true,
    expirationDate: 1893456000000,
    holderName: 'TEST MEMBER',
    userIsCardHolder: true,
    backgroundImage: null,
    designId: 1,
    designUrl: 'https://example.invalid/card',
    harmAccessAllowedOnCard: true,
    harmAccessOptionOnProduct: true,
    isCardExpired: false,
    isCardBlocked: false,
    productId: 1
  }],
  accounts: [
    { id: 101, coreAccountId: 1, balance: 0, currency: 'EUR', overdraftCheckDate: null, overdraftAmount: null },
    { id: 202, coreAccountId: 1, balance: 0, currency: 'USD', overdraftCheckDate: null, overdraftAmount: null }
  ]
}

const expectedExchange = {
  hold: false,
  date: new Date(bookingDate),
  movements: [
    { id: 'd_1001', account: { id: '101' }, invoice: null, sum: -10, fee: 0 },
    { id: 'c_1001', account: { id: '202' }, invoice: null, sum: 11, fee: 0 }
  ],
  merchant: null,
  comment: 'კონვერტაცია'
}

let withPurchase
let historyComplete
let overlapPages
let duplicateFx
let historyRequests
let errorHistoryPage
let errorHistoryStatus

function records (data) {
  const debit = data.account.id === '101'
  const fx = {
    ...TransactionRecordV2Class.standard('კონვერტაცია', 'internal transfer', debit ? -10 : 11,
      data.currency, 1001, Number(data.account.id), debit ? 'd_1001' : 'c_1001', 'PAYMENTS', 'PAYMENTS', 5),
    typeCode: 'Fx',
    foreignId: null,
    secondaryId: 'BM.Core:1001'
  }
  if (debit || !withPurchase) {
    return [fx]
  }
  return [fx, {
    ...TransactionRecordV2Class.standard(
      'POS - TEST SHOP, 1100.00 RSD, Jun 1 2026 10:00AM, MCC:5411, 0001',
      'Card payment', -11, 'USD', 2001, 202, 'd_2001', 'SHOPPING', 'SHOPPING', 30),
    typeCode: 'XFerFcyIntraBank',
    foreignId: null,
    secondaryId: '2001'
  }]
}

beforeEach(() => {
  withPurchase = true
  historyComplete = true
  overlapPages = false
  duplicateFx = false
  historyRequests = []
  errorHistoryPage = undefined
  errorHistoryStatus = 503
  loginV2.mockResolvedValue({ cookies: [], auth: {} })
  fetchCardsV2.mockResolvedValue([product])
  fetchAccountsV2.mockResolvedValue(null)
  fetchLoansV2.mockResolvedValue([])
  fetchDepositsV2.mockResolvedValue([])
  fetchTransactionsV2.mockImplementation(async (session, fromDate, data) => {
    if (overlapPages) {
      return await fetchHistoryV2(session, fromDate, data)
    }
    return {
      transactionsByDate: [{ date: bookingDate, transactions: records(data) }],
      complete: historyComplete
    }
  })
  global.fetch = async (_url, init) => {
    const { coreAccountIds, lastSortColKey } = JSON.parse(init.body)
    const currency = coreAccountIds[0].currency
    const data = { account: { id: currency === 'EUR' ? '101' : '202' }, currency }
    historyRequests.push({ currency, lastSortColKey })
    if (historyRequests.length === errorHistoryPage) {
      return new Response(JSON.stringify({ error: 'Synthetic history failure' }), {
        status: errorHistoryStatus,
        headers: { 'content-type': 'application/json' }
      })
    }
    let page = []
    if (lastSortColKey === undefined) {
      page = [{ date: bookingDate, transactions: records(data) }]
    } else if (lastSortColKey !== 900 && (currency === 'USD' || duplicateFx)) {
      const repeated = duplicateFx ? records(data) : records(data).slice(1)
      const otherCurrency = { ...records(data)[0], transactionId: 900, movementId: 'd_900', currency: 'GEL' }
      page = [{ date: bookingDate, transactions: [...repeated, otherCurrency] }]
    }
    return new Response(JSON.stringify(page), { status: 200, headers: { 'content-type': 'application/json' } })
  }
})

afterEach(() => {
  global.fetch = originalFetch
  global.ZenMoney = originalZenMoney
})

async function runScrape (features) {
  global.ZenMoney = {
    features,
    getData: () => undefined,
    setData: () => {},
    saveData: () => {},
    isAccountSkipped: () => false
  }
  return await scrape({
    fromDate: new Date('2026-06-03T00:00:00.000Z'),
    preferences: { login: 'test', password: 'test' },
    isFirstRun: false,
    isInBackground: false
  })
}

it.each([false, true])('keeps standard legacy DTO serialization clean, purchase present=%p', async purchasePresent => {
  withPurchase = purchasePresent
  const result = await runScrape({ dateProcessing: true })
  expect(patchTransactions(result.transactions, result.accounts)).toEqual([{
    date: bookingDate,
    hold: false,
    comment: 'კონვერტაცია',
    outcome: 10,
    outcomeAccount: '101',
    outcomeBankID: 'd_1001',
    income: 11,
    incomeAccount: '202',
    incomeBankID: 'c_1001'
  }])
  expect(result.transactions).toEqual([expectedExchange])
})

it.each([undefined, {}, { tbcOperationMetadata: false }, { tbcOperationMetadata: 'true' }])(
  'requires an explicit boolean opt-in for private metadata (%p)', async features => {
    expect((await runScrape(features)).transactions).toEqual([expectedExchange])
  })

it('keeps standard DTO V2 serialization clean without the private capability', async () => {
  const result = await runScrape({ transactionDtoV2: true })
  expect(patchTransactions(result.transactions, result.accounts)).toEqual([expectedExchange])
})

it.each([false, true])('emits private metadata through the real scrape only for an opted-in adapter, purchase present=%p',
  async purchasePresent => {
    withPurchase = purchasePresent
    expect((await runScrape({ tbcOperationMetadata: true })).transactions).toEqual([{
      ...expectedExchange,
      tbcOperation: purchasePresent
        ? { kind: 'card_conversion', purchaseMovementId: 'd_2001' }
        : { kind: 'currency_exchange', reason: 'unmatched' }
    }])
  })

it('preserves an opted-in exchange when actual scrape receives incomplete history', async () => {
  historyComplete = false
  expect((await runScrape({ tbcOperationMetadata: true })).transactions).toEqual([{
    ...expectedExchange,
    tbcOperation: { kind: 'currency_exchange', reason: 'unmatched' }
  }])
})

it.each([false, true])('handles overlapping cursor pages through scrape without duplicating transfer legs, repeated FX=%p',
  async repeatedFx => {
    overlapPages = true
    duplicateFx = repeatedFx
    expect((await runScrape({ tbcOperationMetadata: true })).transactions).toEqual([{
      ...expectedExchange,
      tbcOperation: { kind: 'card_conversion', purchaseMovementId: 'd_2001' }
    }])
    expect(historyRequests).toHaveLength(repeatedFx ? 6 : 5)
  })

it.each([[401, 1], [401, 2], [503, 1], [503, 2]])(
  'preserves scrape errors for HTTP %p error objects on history page %p', async (status, page) => {
    overlapPages = true
    errorHistoryPage = page
    errorHistoryStatus = status

    await expect(runScrape()).rejects.toThrow('unexpected response')
    expect(historyRequests).toHaveLength(page)
  })
