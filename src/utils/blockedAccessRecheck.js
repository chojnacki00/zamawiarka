export const createBlockedAccessRecheckController = ({
  isApplicable,
  recheck,
  getVisibilityState = () => document.visibilityState
}) => {
  let pending = null

  const check = () => {
    if (!isApplicable()) return Promise.resolve(false)
    if (pending) return pending

    pending = Promise.resolve()
      .then(recheck)
      .finally(() => {
        pending = null
      })
    return pending
  }

  const handleVisibilityChange = () => (
    getVisibilityState() === 'visible'
      ? check()
      : Promise.resolve(false)
  )

  return {
    check,
    handlePageShow: check,
    handleVisibilityChange,
    isPending: () => Boolean(pending)
  }
}
