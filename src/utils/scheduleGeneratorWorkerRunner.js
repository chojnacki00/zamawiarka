export const SCHEDULE_GENERATOR_CANCELLED = 'schedule-generator/cancelled'

const cancelledError = () => {
  const error = new Error('Obliczenie generatora zostało anulowane.')
  error.code = SCHEDULE_GENERATOR_CANCELLED
  return error
}

const defaultWorkerFactory = () => new Worker(
  new URL('../workers/scheduleGenerator.worker.js', import.meta.url),
  { type: 'module' }
)

export const createScheduleGeneratorWorkerRunner = ({
  workerFactory = defaultWorkerFactory
} = {}) => {
  let revision = 0
  let active = null

  const cancel = () => {
    revision += 1
    if (!active) return
    active.worker.terminate()
    active.reject(cancelledError())
    active = null
  }

  const run = input => {
    cancel()
    const runRevision = revision
    const worker = workerFactory()

    return new Promise((resolve, reject) => {
      active = { worker, reject, runRevision }

      const finish = callback => value => {
        if (!active || active.runRevision !== runRevision || revision !== runRevision) return
        worker.terminate()
        active = null
        callback(value)
      }

      worker.onmessage = event => {
        const message = event?.data || {}
        if (message.type === 'result') {
          finish(resolve)(message.result)
        } else if (message.type === 'error') {
          const error = new Error(message.message || 'Generator nie ukończył obliczeń.')
          error.code = message.code || 'schedule-generator/worker-error'
          finish(reject)(error)
        }
      }
      worker.onerror = event => {
        event?.preventDefault?.()
        finish(reject)(
          new Error('Nie udało się uruchomić generatora grafiku.')
        )
      }
      try {
        worker.postMessage({ type: 'generate', input })
      } catch (error) {
        finish(reject)(error)
      }
    })
  }

  return { run, cancel }
}
