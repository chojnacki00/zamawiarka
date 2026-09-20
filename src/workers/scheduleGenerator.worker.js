import { generateScheduleProposal } from '../domain/scheduleGenerator/index.js'

self.onmessage = event => {
  if (event?.data?.type !== 'generate') return

  try {
    self.postMessage({
      type: 'result',
      result: generateScheduleProposal(event.data.input)
    })
  } catch (error) {
    self.postMessage({
      type: 'error',
      code: error?.code || 'schedule-generator/failed',
      message: error?.message || 'Nie udało się przygotować propozycji grafiku.'
    })
  }
}
