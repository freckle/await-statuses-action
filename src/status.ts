import type {CheckRun} from './check-run.js'

const SUCCESS_CONCLUSIONS = ['neutral', 'skipped', 'success']
const FAILURE_CONCLUSIONS = [
  'action_required',
  'cancelled',
  'failure',
  'stale',
  'startup_failure',
  'timed_out'
]

export type Statuses = {
  pending: string[]
  succeeded: string[]
  failed: string[]
}

export function checkRunsToStatuses(checkRuns: CheckRun[], statusNames: string[]): Statuses {
  const go = (acc: StatusMap, run: CheckRun) => {
    return acc.track(run.name, run.conclusion)
  }

  const statuses = checkRuns.reduce(go, new StatusMap(statusNames))

  return {
    pending: statuses.get('pending'),
    failed: statuses.get('failed'),
    succeeded: statuses.get('succeeded')
  }
}

type Status = 'pending' | 'succeeded' | 'failed'

class StatusMap {
  private seen: Record<string, Status>
  private awaiting: string[] = []

  constructor(names: string[]) {
    this.seen = {}

    for (const name of names) {
      if (name.endsWith('?')) {
        const trimmed = name.slice(0, -1).trim()
        this.awaiting.push(trimmed)
      } else {
        this.awaiting.push(name)
        this.track(name, null)
      }
    }
  }

  public track(name: string, conclusion: string | null): StatusMap {
    if (!includes(this.awaiting, name)) {
      return this
    }

    if (conclusion === 'cancelled' && this.seen[name]) {
      // Never let a cancelled clobber something else
      // See https://github.com/freckle/await-statuses-action/issues/544
      return this
    }

    if (conclusion === null) {
      return this.set(name, 'pending')
    }

    if (includes(SUCCESS_CONCLUSIONS, conclusion)) {
      return this.set(name, 'succeeded')
    }

    if (includes(FAILURE_CONCLUSIONS, conclusion)) {
      return this.set(name, 'failed')
    }

    throw new Error(
      `Unexpected CheckRun conclusion: ${
        conclusion
      }. Must be one of ${SUCCESS_CONCLUSIONS.concat(FAILURE_CONCLUSIONS).join(', ')}`
    )
  }

  public get(desired: Status): string[] {
    const names: string[] = []

    for (const [name, status] of Object.entries(this.seen)) {
      if (status === desired) {
        names.push(name)
      }
    }

    return names
  }

  private set(name: string, status: Status): StatusMap {
    this.seen[name] = status

    return this
  }
}

function includes<T>(xs: Array<T>, x: T): boolean {
  return xs.indexOf(x) !== -1
}
