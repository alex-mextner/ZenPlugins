// Keep private TBC annotations behind the consuming adapter's explicit capability.
import { scrape } from '../index'
import { fetchAccountsV2, fetchCardsV2, fetchDepositsV2, fetchLoansV2, fetchTransactionsV2, loginV2 } from '../api'
import { CardProductV2, FetchHistoryV2Data, TransactionRecordV2 } from '../models'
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

const originalZenMoney = (global as { ZenMoney?: unknown }).ZenMoney
const bookingDate = Date.parse('2026-06-04T20:00:00.000Z')

// Synthetic source records retain the observed TBC discriminants and graph shape.
const product: CardProductV2 = {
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

let withPurchase: boolean
let historyComplete: boolean

function records (data: FetchHistoryV2Data): TransactionRecordV2[] {
  const debit = data.account.id === '101'
  const fx: TransactionRecordV2 = {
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
  ;(loginV2 as jest.Mock).mockResolvedValue({ cookies: [], auth: {} })
  ;(fetchCardsV2 as jest.Mock).mockResolvedValue([product])
  ;(fetchAccountsV2 as jest.Mock).mockResolvedValue(null)
  ;(fetchLoansV2 as jest.Mock).mockResolvedValue([])
  ;(fetchDepositsV2 as jest.Mock).mockResolvedValue([])
  ;(fetchTransactionsV2 as jest.Mock).mockImplementation(async (_session, _fromDate, data: FetchHistoryV2Data) => ({
    transactionsByDate: [{ date: bookingDate, transactions: records(data) }],
    complete: historyComplete
  }))
})

afterEach(() => {
  ;(global as { ZenMoney?: unknown }).ZenMoney = originalZenMoney
})

async function runScrape (features?: Record<string, unknown>): Promise<Awaited<ReturnType<typeof scrape>>> {
  ;(global as { ZenMoney?: unknown }).ZenMoney = {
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
