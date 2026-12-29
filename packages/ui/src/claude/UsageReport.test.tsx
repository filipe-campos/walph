import { afterEach, describe, expect, it } from 'vitest'
import type { ClaudeUsageReport } from '@shared/types'
import { unmountAll } from '../test/dom'
import { mountWithHosts } from '../test/hosts'
import { UsageReport } from './UsageReport'

afterEach(unmountAll)

const report = (extra: Partial<ClaudeUsageReport> = {}): ClaudeUsageReport => ({
  session: {
    costUsd: 1.5,
    apiDurationMs: 4_000,
    durationMs: 60_000,
    linesAdded: 12,
    linesRemoved: 3,
    models: [
      {
        model: 'claude-sonnet-4-5',
        inputTokens: 1_200,
        outputTokens: 300,
        cacheReadTokens: 500,
        cacheCreationTokens: 100,
        costUsd: 1.5
      }
    ]
  },
  subscriptionType: 'max',
  rateLimitsAvailable: true,
  limits: [
    { key: 'unreported', label: 'Opus', utilization: null, resetsAt: null },
    { key: 'five_hour', label: '5 horas', utilization: 20, resetsAt: null },
    { key: 'seven_day', label: 'Semana', utilization: 91, resetsAt: null }
  ],
  extraUsage: null,
  account: null,
  ...extra
})

const mountReport = (value: ClaudeUsageReport): HTMLElement => mountWithHosts(<UsageReport report={value} />)

describe('UsageReport', () => {
  it('shows the plan limits as bars, the ones with a figure first, and the cost of the session', () => {
    const host = mountReport(report())
    const rows = [...host.querySelectorAll<HTMLElement>('[data-usage-limit]')]
    expect(rows.map((row) => row.dataset.usageLimit)).toEqual(['five_hour', 'seven_day', 'unreported'])
    const bars = [...host.querySelectorAll<HTMLElement>('[role="progressbar"]')]
    expect(bars.map((bar) => bar.getAttribute('aria-valuenow'))).toEqual(['20', '91'])
    expect(bars[1]?.classList.contains('warning')).toBe(true)
    expect(host.querySelector('[data-testid="usage-session"]')?.textContent).toContain('+12')
    expect(host.querySelector('[data-testid="usage-session"]')?.textContent).toContain('-3')
  })

  it('lists the models of the session in a table that scrolls on a narrow screen', () => {
    const host = mountReport(report())
    const table = host.querySelector('.usage-scroll > table[data-testid="usage-models"]')!
    expect([...table.querySelectorAll('thead th')].map((th) => th.textContent)).toEqual([
      'Modelo',
      'Entrada',
      'Saída',
      'Cache',
      'Custo'
    ])
    expect(table.querySelectorAll('tbody tr')).toHaveLength(1)
  })

  it('says why there are no limits when the plan has none', () => {
    const host = mountReport(report({ rateLimitsAvailable: false, limits: [] }))
    expect(host.querySelectorAll('[data-usage-limit]')).toHaveLength(0)
    expect(host.querySelector('.usage-note')?.textContent).toContain('não se aplicam')
  })

  it('shows the extra usage only when it is enabled', () => {
    expect(mountReport(report()).querySelector('[data-testid="usage-extra"]')).toBeNull()
    unmountAll()
    const host = mountReport(
      report({
        extraUsage: { enabled: true, usedCredits: 250, monthlyLimit: 1_000, utilization: 25, currency: 'USD' }
      })
    )
    expect(host.querySelector('[data-testid="usage-extra"]')).not.toBeNull()
    expect(host.querySelectorAll('[role="progressbar"]')).toHaveLength(3)
  })

  it('hides the account line without a plan or an account', () => {
    expect(mountReport(report({ subscriptionType: null })).querySelector('[data-testid="usage-account"]')).toBeNull()
  })
})
