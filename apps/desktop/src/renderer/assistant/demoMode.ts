const DEMO_ACCOUNT_NAME = 'Alex Kim'

export function demoAccountName(search: string): string | null {
  return new URLSearchParams(search).get('fake') === 'demo' ? DEMO_ACCOUNT_NAME : null
}

export function isFake(value: string | null): boolean {
  return value === '1' || value === 'demo'
}

export function isDemo(value: string | null): boolean {
  return value === 'demo'
}
