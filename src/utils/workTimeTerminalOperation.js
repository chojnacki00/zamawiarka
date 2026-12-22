export const createExclusiveTerminalOperationRunner = ({ onChange = () => {} } = {}) => {
  let activeKey = ''

  const setActiveKey = value => {
    activeKey = value
    onChange(value)
  }

  return {
    get activeKey () {
      return activeKey
    },
    async run (key, action) {
      if (activeKey) return { started: false, value: undefined }

      setActiveKey(String(key || 'operation'))
      try {
        return { started: true, value: await action() }
      } finally {
        setActiveKey('')
      }
    }
  }
}
