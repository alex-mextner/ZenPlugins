// Preserve card product names while keeping per-currency account identities intact.
import { convertCardsV2 } from '../../../converters'
import { CardProductV2 } from '../../../models'

// The first two product graphs retain the field structure captured from TBC's
// products endpoint on 2026-12-01. Customer data and identifiers are synthetic,
// balances are zeroed, and the third product checks the existing null fallback.
it('preserves product names and distinct currency accounts with a generic-name fallback', () => {
  const apiAccounts: unknown = [
    {
      iban: 'GE00TB0000000000000011',
      friendlyName: 'Virtual',
      totalBalance: 0,
      currency: 'GEL',
      primary: false,
      operations: [
        'fixture-2',
        'fixture-3',
        'fixture-4',
        'fixture-5',
        'fixture-6',
        'fixture-7',
        'fixture-8',
        'fixture-9',
        'fixture-10',
        'fixture-11',
        'fixture-12'
      ],
      actions: [
        'fixture-13',
        'fixture-14',
        'fixture-15',
        'fixture-16',
        'fixture-17',
        'fixture-18',
        'fixture-19',
        'fixture-20',
        'fixture-21'
      ],
      canBePrimary: true,
      isChildCard: false,
      isCreditCard: false,
      cardUsageType: 0,
      type: 'fixture-22',
      typeText: 'Card',
      subType: 'fixture-23',
      subTypeText: 'fixture-24',
      hasPrefix: true,
      supportsPalmPayment: true,
      cards: [
        {
          id: 'fixture-25',
          productId: 5000,
          blockedAmount: 0,
          numberSuffix: '0001',
          isCardActivated: true,
          expirationDate: 1893456000000,
          holderName: 'TEST MEMBER',
          userIsCardHolder: true,
          backgroundImage: 'fixture-26',
          designId: 5001,
          designUrl: 'https://example.invalid/fixture',
          harmAccessAllowedOnCard: true,
          harmAccessOptionOnProduct: true,
          isCardExpired: false,
          isCardBlocked: false,
          canRenew: true,
          canBeClosed: true,
          cardProvider: 'fixture-27',
          isPrinted: false,
          isPayroll: false,
          bnpl: {
            isAllowed: true,
            limit: null,
            hasBnplAgreement: false
          }
        }
      ],
      accounts: [
        {
          id: 5002,
          coreAccountId: 5003,
          balance: 0,
          currency: 'GEL',
          overdraftCheckDate: null,
          overdraftAmount: null
        },
        {
          id: 5004,
          coreAccountId: 5003,
          balance: 0,
          currency: 'USD',
          overdraftCheckDate: null,
          overdraftAmount: null
        },
        {
          id: 5005,
          coreAccountId: 5003,
          balance: 0,
          currency: 'EUR',
          overdraftCheckDate: null,
          overdraftAmount: null
        },
        {
          id: 5006,
          coreAccountId: 5003,
          balance: 0,
          currency: 'GBP',
          overdraftCheckDate: null,
          overdraftAmount: null
        }
      ]
    },
    {
      iban: 'GE00TB0000000000000022',
      friendlyName: 'Household',
      totalBalance: 0,
      currency: 'GEL',
      primary: true,
      operations: [
        'fixture-2',
        'fixture-3',
        'fixture-4',
        'fixture-5',
        'fixture-6',
        'fixture-7',
        'fixture-8',
        'fixture-9',
        'fixture-10',
        'fixture-11',
        'fixture-12'
      ],
      actions: [
        'fixture-13',
        'fixture-14',
        'fixture-15',
        'fixture-16',
        'fixture-17',
        'fixture-18',
        'fixture-19',
        'fixture-20',
        'fixture-21'
      ],
      canBePrimary: true,
      isChildCard: false,
      isCreditCard: false,
      cardUsageType: 0,
      type: 'fixture-22',
      typeText: 'Card',
      subType: 'fixture-23',
      subTypeText: 'fixture-24',
      hasPrefix: true,
      supportsPalmPayment: true,
      cards: [
        {
          id: 'fixture-29',
          productId: 5000,
          blockedAmount: 0,
          numberSuffix: '0001',
          isCardActivated: true,
          expirationDate: 1893456000000,
          holderName: 'TEST MEMBER',
          userIsCardHolder: true,
          backgroundImage: 'fixture-26',
          designId: 5001,
          designUrl: 'https://example.invalid/fixture',
          harmAccessAllowedOnCard: false,
          harmAccessOptionOnProduct: true,
          isCardExpired: false,
          isCardBlocked: false,
          canRenew: true,
          canBeClosed: true,
          cardProvider: 'fixture-27',
          isPrinted: true,
          isPayroll: false,
          bnpl: {
            isAllowed: true,
            limit: null,
            hasBnplAgreement: false
          }
        },
        {
          id: 'fixture-30',
          productId: 5007,
          blockedAmount: 0,
          numberSuffix: '0001',
          isCardActivated: true,
          expirationDate: 1893456000000,
          holderName: 'TEST MEMBER',
          userIsCardHolder: true,
          backgroundImage: 'fixture-31',
          designId: 5008,
          designUrl: 'https://example.invalid/fixture',
          harmAccessAllowedOnCard: false,
          harmAccessOptionOnProduct: true,
          isCardExpired: false,
          isCardBlocked: false,
          canRenew: true,
          canBeClosed: true,
          cardProvider: 'fixture-32',
          isPrinted: true,
          isPayroll: false,
          bnpl: {
            isAllowed: true,
            limit: null,
            hasBnplAgreement: false
          }
        },
        {
          id: 'fixture-33',
          productId: 5000,
          blockedAmount: 0,
          numberSuffix: '0001',
          isCardActivated: true,
          expirationDate: 1893456000000,
          holderName: 'TEST MEMBER',
          userIsCardHolder: true,
          backgroundImage: 'fixture-26',
          designId: 5001,
          designUrl: 'https://example.invalid/fixture',
          harmAccessAllowedOnCard: false,
          harmAccessOptionOnProduct: true,
          isCardExpired: false,
          isCardBlocked: false,
          canRenew: true,
          canBeClosed: true,
          cardProvider: 'fixture-27',
          isPrinted: true,
          isPayroll: false,
          bnpl: {
            isAllowed: true,
            limit: null,
            hasBnplAgreement: false
          }
        }
      ],
      accounts: [
        {
          id: 5009,
          coreAccountId: 5003,
          balance: 0,
          currency: 'GEL',
          overdraftCheckDate: null,
          overdraftAmount: null
        },
        {
          id: 5010,
          coreAccountId: 5003,
          balance: 0,
          currency: 'USD',
          overdraftCheckDate: null,
          overdraftAmount: null
        },
        {
          id: 5011,
          coreAccountId: 5003,
          balance: 0,
          currency: 'EUR',
          overdraftCheckDate: null,
          overdraftAmount: null
        },
        {
          id: 5012,
          coreAccountId: 5003,
          balance: 0,
          currency: 'GBP',
          overdraftCheckDate: null,
          overdraftAmount: null
        }
      ]
    },
    {
      iban: 'GE00TB0000000000000033',
      friendlyName: null,
      totalBalance: 100,
      currency: 'EUR',
      primary: false,
      operations: [],
      canBePrimary: true,
      isChildCard: false,
      isCreditCard: false,
      cardUsageType: 0,
      type: 'Card',
      typeText: 'Card',
      subType: 'A_200_11',
      subTypeText: 'MC STANDARD',
      hasPrefix: false,
      cards: [
        {
          id: '100003001',
          blockedAmount: 0,
          numberSuffix: '5555',
          isCardActivated: true,
          expirationDate: 1956441600000,
          holderName: 'TEST CUSTOMER',
          userIsCardHolder: true,
          backgroundImage: null,
          designId: 301,
          designUrl: 'https://example.invalid/card.png',
          harmAccessAllowedOnCard: false,
          harmAccessOptionOnProduct: false,
          isCardExpired: false,
          isCardBlocked: false,
          productId: 92
        }
      ],
      accounts: [
        {
          id: 900003001,
          coreAccountId: 900004001,
          balance: 100,
          currency: 'EUR',
          overdraftCheckDate: null,
          overdraftAmount: null
        }
      ]
    }
  ]

  expect(convertCardsV2(apiAccounts as CardProductV2[])).toEqual([
    {
      account: {
        id: '5002',
        type: 'ccard',
        title: 'Virtual GEL',
        instrument: 'GEL',
        syncIds: [
          'GE00TB0000000000000011',
          '0001'
        ],
        balance: 0
      },
      code: '0001',
      id: 5002,
      iban: 'GE00TB0000000000000011'
    },
    {
      account: {
        id: '5004',
        type: 'ccard',
        title: 'Virtual USD',
        instrument: 'USD',
        syncIds: [
          'GE00TB0000000000000011',
          '0001'
        ],
        balance: 0
      },
      code: '0001',
      id: 5004,
      iban: 'GE00TB0000000000000011'
    },
    {
      account: {
        id: '5005',
        type: 'ccard',
        title: 'Virtual EUR',
        instrument: 'EUR',
        syncIds: [
          'GE00TB0000000000000011',
          '0001'
        ],
        balance: 0
      },
      code: '0001',
      id: 5005,
      iban: 'GE00TB0000000000000011'
    },
    {
      account: {
        id: '5006',
        type: 'ccard',
        title: 'Virtual GBP',
        instrument: 'GBP',
        syncIds: [
          'GE00TB0000000000000011',
          '0001'
        ],
        balance: 0
      },
      code: '0001',
      id: 5006,
      iban: 'GE00TB0000000000000011'
    },
    {
      account: {
        id: '5009',
        type: 'ccard',
        title: 'Household GEL',
        instrument: 'GEL',
        syncIds: [
          'GE00TB0000000000000022',
          '0001'
        ],
        balance: 0
      },
      code: '0001',
      id: 5009,
      iban: 'GE00TB0000000000000022'
    },
    {
      account: {
        id: '5010',
        type: 'ccard',
        title: 'Household USD',
        instrument: 'USD',
        syncIds: [
          'GE00TB0000000000000022',
          '0001'
        ],
        balance: 0
      },
      code: '0001',
      id: 5010,
      iban: 'GE00TB0000000000000022'
    },
    {
      account: {
        id: '5011',
        type: 'ccard',
        title: 'Household EUR',
        instrument: 'EUR',
        syncIds: [
          'GE00TB0000000000000022',
          '0001'
        ],
        balance: 0
      },
      code: '0001',
      id: 5011,
      iban: 'GE00TB0000000000000022'
    },
    {
      account: {
        id: '5012',
        type: 'ccard',
        title: 'Household GBP',
        instrument: 'GBP',
        syncIds: [
          'GE00TB0000000000000022',
          '0001'
        ],
        balance: 0
      },
      code: '0001',
      id: 5012,
      iban: 'GE00TB0000000000000022'
    },
    {
      account: {
        id: '900003001',
        type: 'ccard',
        title: 'Card EUR',
        instrument: 'EUR',
        syncIds: [
          'GE00TB0000000000000033',
          '5555'
        ],
        balance: 100
      },
      code: '5555',
      id: 900003001,
      iban: 'GE00TB0000000000000033'
    }
  ])
})
