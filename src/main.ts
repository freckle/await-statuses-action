import * as core from '@actions/core'
import * as github from '@actions/github'

import {getInputs} from './inputs.js'
import type {Statuses} from './status.js'
import {checkRunsToStatuses} from './status.js'
import {listCheckRunsForRef} from './check-run.js'
import {withRetry} from './retry.js'

async function run() {
  try {
    const {ref, statusNames, pollSeconds, pollLimit, format, githubToken} = getInputs()

    const prRef = github.context.payload.pull_request?.head.ref
    const shaRef = github.context.sha
    const statusRef = ref !== null && ref.trim() !== '' ? ref : (prRef ?? shaRef)

    if (!statusRef) {
      throw new Error(
        `Unable to determine ref. Input: ${ref}, PullRequest: ${prRef}, SHA: ${shaRef}`
      )
    }

    core.info(`Awaiting ${statusNames.length} statuse(s) on ${statusRef}`)
    core.debug(`Polling up to ${pollLimit} times every ${pollSeconds}s`)

    const client = github.getOctokit(githubToken)

    for (let i = 1; ; i++) {
      const checkRuns = await withRetry(() => listCheckRunsForRef(client, statusRef), {
        attempts: 4,
        baseDelayMs: 1000,
        onRetry: (error, attempt, delayMs) => {
          const message = error instanceof Error ? error.message : String(error)
          core.warning(
            `Transient error listing check runs (attempt ${attempt}): ${message}. Retrying in ${delayMs}ms`
          )
        }
      })
      const statuses = checkRunsToStatuses(checkRuns, statusNames)

      if (requirementsMet(statuses)) {
        switch (format) {
          case 'rich':
            logStatuses(statuses)
            break
          case 'brief':
            process.stdout.write('\n')
            break
        }

        core.info('All requirements met')
        return
      }

      if (i > pollLimit) {
        logStatuses(statuses)
        setStatusOutputs(statuses)
        throw new Error('Poll limit reached')
      }

      switch (format) {
        case 'rich':
          logStatuses(statuses)
          core.info('Some statuses are still pending')
          core.info(`Polling again in ${pollSeconds} second(s)`)
          break
        case 'brief':
          process.stdout.write('.')
          break
      }

      await sleep(pollSeconds)
    }
  } catch (error) {
    process.stdout.write('\n')

    if (error instanceof Error) {
      core.setFailed(error.message)
    } else if (typeof error === 'string') {
      core.setFailed(error)
    } else {
      core.setFailed('Non-Error exception')
    }
  }
}

function setStatusOutputs({pending, succeeded, failed}: Statuses): void {
  core.setOutput('pending-statuses', pending.join(', '))
  core.setOutput('succeeded-statuses', succeeded.join(', '))
  core.setOutput('failed-statuses', failed.join(', '))
}

function logStatuses({pending, succeeded, failed}: Statuses): void {
  succeeded.sort().forEach(s => {
    core.info(`\u001b[32m✓\u001b[0m ${s} has \u001b[32msucceeded\u001b[0m`)
  })

  failed.sort().forEach(s => {
    core.info(`\u001b[31mx\u001b[0m ${s} has \u001b[31mfailed\u001b[0m`)
  })

  pending.sort().forEach(s => {
    core.info(`  ${s} is \u001b[33mpending\u001b[0m`)
  })
}

function requirementsMet(statuses: Statuses): boolean {
  const {pending, failed} = statuses

  if (failed.length > 0) {
    logStatuses({pending: [], succeeded: [], failed})
    setStatusOutputs(statuses)
    throw new Error('Some required statuses have failed')
  }

  return pending.length === 0
}

function sleep(seconds: number) {
  const ms = seconds * 1000
  return new Promise(resolve => setTimeout(resolve, ms))
}

run()
