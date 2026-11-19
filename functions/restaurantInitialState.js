'use strict'

const buildInitialRestaurantAppState = () => ({
  initialized: true,
  suppliers: [],
  towary: [],
  warehouses: [],
  orderTimings: [],
  units: [],
  categories: [],
  whoOrders: [],
  fcSettings: {
    target: 30,
    tolerance: 5
  },
  dishCategories: []
})

module.exports = {
  buildInitialRestaurantAppState
}
