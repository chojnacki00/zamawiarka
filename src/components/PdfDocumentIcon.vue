<template>
  <svg
    xmlns="http://www.w3.org/2000/svg"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
    focusable="false"
  >
    <path
      d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6z"
      fill="#f8fafc"
      stroke="#cbd5e1"
      stroke-width="1.5"
      stroke-linejoin="round"
    />
    <path
      d="M14 2v6h6"
      fill="#f1f5f9"
      stroke="#cbd5e1"
      stroke-width="1.5"
      stroke-linejoin="round"
    />
    <rect
      x="2.5"
      y="12.5"
      width="19"
      height="7.5"
      rx="1.5"
      fill="#dc2626"
      stroke="#b91c1c"
      stroke-width="0.5"
    />
    <text
      x="12"
      y="17.8"
      font-family="Arial, Helvetica, sans-serif"
      font-weight="900"
      font-size="5.5"
      fill="#ffffff"
      text-anchor="middle"
      letter-spacing="0.5"
    >PDF</text>
  </svg>
</template>

<script setup>
defineProps({
  size: {
    type: [Number, String],
    default: 24
  }
})
</script>
