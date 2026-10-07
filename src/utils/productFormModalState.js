const clearListRef = valueRef => {
  valueRef.value = []
}

export const resetProductFormModalRefs = ({
  showOrderTimingModal,
  tempOrderTimings,
  showWhoOrdersModal,
  tempWhoOrders,
  showCategoriesModal,
  tempCategories,
  showMaxQtyModal,
  tempMaxQtyByOrderTiming
}) => {
  showOrderTimingModal.value = false
  clearListRef(tempOrderTimings)
  showWhoOrdersModal.value = false
  clearListRef(tempWhoOrders)
  showCategoriesModal.value = false
  clearListRef(tempCategories)
  showMaxQtyModal.value = false
  tempMaxQtyByOrderTiming.value = {}
}
