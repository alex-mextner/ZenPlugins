// Verify cursor pagination and completeness without contacting a bank.
import { fetchHistoryV2 } from '../../fetchApi'
import { TransactionRecordV2Class } from '../../common-tests/classes'
import { FetchHistoryV2Data, SessionV2, TransactionsByDateV2 } from '../../models'
import { AccountType } from '../../../../types/zenmoney'

const originalFetch = global.fetch
const originalZenMoney = (global as { ZenMoney?: unknown }).ZenMoney
const bookingDate = Date.parse('2026-06-04T20:00:00.000Z')
const fromDate = new Date('2026-06-03T00:00:00.000Z')
const session: SessionV2 = {
  cookies: [],
  auth: { username: 'test', passcode: '12345', deviceId: 'test-device', registrationId: 'test-registration' }
}
const data: FetchHistoryV2Data = {
  account: { id: '202', type: AccountType.ccard, title: 'Shared USD', instrument: 'USD', balance: 0, syncIds: ['0001'] },
  currency: 'USD',
  iban: 'GE00TB0000000000000011',
  id: '202'
}

function bucket (firstId: number, count = 1, date = bookingDate): TransactionsByDateV2 {
  return {
    date,
    transactions: Array.from({ length: count }, (_, index) =>
      TransactionRecordV2Class.standard('TEST MOVEMENT', 'Synthetic history', -1, 'USD',
        firstId - index, 202, 'd_' + String(firstId - index), 'PAYMENTS', 'PAYMENTS', 30))
  }
}

let requestCursors: Array<number | undefined>

function respondWith (pages: TransactionsByDateV2[][], statuses: number[] = []): void {
  requestCursors = []
  global.fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as { lastSortColKey?: number }
    requestCursors.push(body.lastSortColKey)
    const page = pages[requestCursors.length - 1]
    if (page === undefined) {
      throw new Error('Unexpected extra history request')
    }
    return new Response(JSON.stringify(page), { status: statuses[requestCursors.length - 1] ?? 200, headers: { 'content-type': 'application/json' } })
  }
}

beforeEach(() => {
  ;(global as { ZenMoney?: unknown }).ZenMoney = { features: {} }
})

afterEach(() => {
  global.fetch = originalFetch
  ;(global as { ZenMoney?: unknown }).ZenMoney = originalZenMoney
})

it('exhausts three advancing full pages within one bank booking bucket', async () => {
  const pages = [[bucket(1000, 100)], [bucket(900, 100)], [bucket(800, 100)], []]
  respondWith(pages)

  const result = await fetchHistoryV2(session, fromDate, data)

  expect(requestCursors).toEqual([undefined, 901, 801, 701])
  expect(result).toEqual({ transactionsByDate: pages.flat(), complete: true })
})

it('finishes a bucket exactly on the requested date before stopping at an older bucket', async () => {
  const pages = [[bucket(300)], [bucket(200)], [bucket(100, 1, bookingDate - 86400000)]]
  respondWith(pages)

  expect(await fetchHistoryV2(session, new Date(bookingDate), data)).toEqual({
    transactionsByDate: pages.flat(),
    complete: true
  })
  expect(requestCursors).toEqual([undefined, 300, 200])
})

it('marks a repeated provider cursor incomplete while preserving received movements', async () => {
  const page = [bucket(300)]
  respondWith([page, page])

  expect(await fetchHistoryV2(session, fromDate, data)).toEqual({
    transactionsByDate: [...page, ...page],
    complete: false
  })
  expect(requestCursors).toEqual([undefined, 300])
})

it('marks a cursor cycle incomplete instead of looping', async () => {
  const pages = [[bucket(300)], [bucket(200)], [bucket(300)]]
  respondWith(pages)

  expect(await fetchHistoryV2(session, fromDate, data)).toEqual({
    transactionsByDate: pages.flat(),
    complete: false
  })
  expect(requestCursors).toEqual([undefined, 300, 200])
})

it('does not claim completeness after a failed request following a valid page', async () => {
  const page = [bucket(300)]
  respondWith([page])
  const error = jest.spyOn(console, 'error').mockImplementation(() => {})
  try {
    expect(await fetchHistoryV2(session, fromDate, data)).toEqual({
      transactionsByDate: page,
      complete: false
    })
    expect(requestCursors).toEqual([undefined, 300])
  } finally {
    error.mockRestore()
  }
})

it('recognizes an empty terminal response as complete', async () => {
  respondWith([[]])

  expect(await fetchHistoryV2(session, fromDate, data)).toEqual({ transactionsByDate: [], complete: true })
  expect(requestCursors).toEqual([undefined])
})

it.each([401, 503])('does not treat an HTTP %p empty body as a complete terminal history page', async status => {
  const page = [bucket(300)]
  respondWith([page, []], [200, status])

  await expect(fetchHistoryV2(session, fromDate, data)).resolves.toEqual({
    transactionsByDate: page,
    complete: false
  })
})
